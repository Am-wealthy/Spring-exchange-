import crypto from 'crypto';
import http from 'http';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import nodemailer from 'nodemailer';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { WebSocketServer, WebSocket } from 'ws';
import { GoogleGenAI } from '@google/genai';
import { OAuth2Client } from 'google-auth-library';
import firebaseConfig from './firebase-applet-config.json' with { type: 'json' };
import { apiRouter } from './src/routes/apiRouter.ts';
import { adminAuth } from './src/lib/firebase-admin.ts';
import { isUsableApiKey } from './src/services/studentNewsService.ts';
import {
  getChatRoomMessages,
  getParticipantChatThreads,
  parseSkillRoomParticipants,
  saveChatMessage,
  updateChatOfferStatus,
  userMatchesRoomParticipant,
} from './src/lib/chatStore.ts';
import { eq } from 'drizzle-orm';
import { verifyAccessToken, verifySquadWebhookSignature } from './src/security/crypto.ts';
import { getSuperAdminEmail } from './src/security/adminPolicy.ts';
import {
  getPreviewAdminUserById,
  revokedPreviewTokenJtis,
} from './src/security/previewAdminStore.ts';
import { db, isDatabaseConfigured } from './src/db/index.ts';
import { users } from './src/db/schema.ts';
import { sanitizePlainText } from './src/security/validation.ts';
import { financialRateLimiter, uploadRateLimiter } from './src/middleware/security.ts';
import { normalizeParticipantKey, sanitizeChatText } from './src/utils/skillChat.ts';
import {
  NIGERIAN_BANKS,
  escapeHtml,
  isValidNubanAccountNumber,
  resolveAllowedCallbackUrl,
  validateVendorWithdrawalInput,
} from './src/utils/nigerianBanks.ts';
import {
  CAMPUS_MEDIA_BUCKET,
  ensureCampusMediaBucket,
  ensureSupabaseUserAndSession,
  getSupabaseAdmin,
  getSupabaseAvatarOverrides,
  isSupabaseAdminConfigured,
} from './src/lib/supabaseAdmin.ts';
import {
  generateCampusBioFallback,
  nairaToKobo,
  koboToNaira,
  buildSquadTransactionRef,
  isSquadPaymentSuccessful,
  mapSquadStatusToPaymentStatus,
} from './src/utils/marketplace.js';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const isProduction = process.env.NODE_ENV === 'production';
const PORT = Number(process.env.PORT) || 3000;

function createGmailTransporter() {
  const user = process.env.GMAIL_USER;
  const pass = process.env.GMAIL_APP_PASSWORD;
  if (!user || !pass || user === 'MY_GMAIL_USER' || pass === 'MY_GMAIL_APP_PASSWORD') {
    return null;
  }
  return nodemailer.createTransport({
    service: 'gmail',
    auth: { user, pass },
    connectionTimeout: 6000,
    greetingTimeout: 6000,
    socketTimeout: 8000,
  });
}

async function sendCampusEmail(params: {
  to: string;
  subject: string;
  text: string;
  html: string;
}): Promise<{ sent: boolean; reason?: string }> {
  const transporter = createGmailTransporter();
  if (!transporter) {
    return { sent: false, reason: 'Gmail SMTP credentials not configured' };
  }

  try {
    const fromUser = process.env.GMAIL_USER;
    await transporter.sendMail({
      from: `"Spring Market" <${fromUser}>`,
      to: params.to,
      subject: params.subject,
      text: params.text,
      html: params.html,
    });
    return { sent: true };
  } catch (err: any) {
    console.warn('Email delivery notice:', err?.message || err);
    return { sent: false, reason: err?.message || 'SMTP send failed' };
  }
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(
    helmet({
      contentSecurityPolicy: false,
      frameguard: false,
      crossOriginOpenerPolicy: false,
      crossOriginResourcePolicy: false,
    })
  );
  app.use(cookieParser());
  const defaultJsonParser = express.json({
    limit: '1mb',
    verify: (req, _res, buf) => {
      (req as express.Request & { rawBody?: string }).rawBody = buf.toString('utf8');
    },
  });
  app.use((req, res, next) => {
    if (req.path === '/api/supabase/upload-media') {
      return next();
    }
    return defaultJsonParser(req, res, next);
  });

  // Mount secured PostgreSQL-backed API routes
  app.use('/api', apiRouter);

  const configuredGoogleAudiences = [
    process.env.GOOGLE_OAUTH_CLIENT_ID,
    firebaseConfig.oAuthClientId,
  ]
    .map((v) => (typeof v === 'string' ? v.trim() : ''))
    .filter((v) => Boolean(v) && v !== 'MY_GOOGLE_OAUTH_CLIENT_ID');

  const googleOAuthClient = new OAuth2Client(configuredGoogleAudiences[0] || undefined);

  async function verifyIncomingGoogleOrFirebaseToken(idToken: string): Promise<{
    email: string;
    emailVerified: boolean;
    fullName?: string;
    avatarUrl?: string;
    uid?: string;
  } | null> {
    // 1. Try Firebase Admin ID token verification
    try {
      const decoded = await adminAuth.verifyIdToken(idToken);
      if (decoded?.email) {
        return {
          uid: decoded.uid,
          email: decoded.email.toLowerCase(),
          emailVerified: Boolean(decoded.email_verified),
          fullName: typeof decoded.name === 'string' ? decoded.name : undefined,
          avatarUrl: typeof decoded.picture === 'string' ? decoded.picture : undefined,
        };
      }
    } catch {
      // Try Google OAuth ID token fallback
    }

    // 2. Try Google OAuth2 ID token verification strictly against configured audiences
    if (configuredGoogleAudiences.length > 0) {
      try {
        const ticket = await googleOAuthClient.verifyIdToken({
          idToken,
          audience: configuredGoogleAudiences,
        });
        const payload = ticket.getPayload();
        if (payload?.email) {
          return {
            uid: payload.sub,
            email: payload.email.toLowerCase(),
            emailVerified: Boolean(payload.email_verified),
            fullName: payload.name,
            avatarUrl: payload.picture,
          };
        }
      } catch {
        // Try Firebase Identity Toolkit lookup fallback using project API key
      }
    }

    // 3. Verify directly against Firebase Identity Toolkit lookup
    if (firebaseConfig.apiKey) {
      try {
        const res = await fetch(
          `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseConfig.apiKey)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ idToken }),
          }
        );
        const data: any = await res.json().catch(() => null);
        const user = Array.isArray(data?.users) ? data.users[0] : null;
        if (res.ok && user?.email) {
          return {
            uid: typeof user.localId === 'string' ? user.localId : undefined,
            email: String(user.email).toLowerCase(),
            emailVerified: Boolean(user.emailVerified),
            fullName: typeof user.displayName === 'string' ? user.displayName : undefined,
            avatarUrl: typeof user.photoUrl === 'string' ? user.photoUrl : undefined,
          };
        }
      } catch {
        // Ignore lookup error
      }
    }

    return null;
  }

  interface VerifiedRequestUser {
    id: string;
    email: string;
    fullName: string;
    avatarUrl?: string;
    source: 'supabase' | 'firebase' | 'backend';
  }

  async function resolveTokenIdentity(token: string): Promise<VerifiedRequestUser | null> {
    const cleanToken = token.trim();
    if (!cleanToken) return null;

    try {
      const payload = verifyAccessToken(cleanToken);
      if (!payload.is_guest && (!isDatabaseConfigured ? !revokedPreviewTokenJtis.has(payload.jti) : true)) {
        const preview = !isDatabaseConfigured ? getPreviewAdminUserById(payload.sub) : null;
        if (preview ? preview.isActive : isDatabaseConfigured) {
          return {
            id: preview?.uid || payload.uid || String(payload.sub),
            email: (preview?.email || payload.email || '').trim().toLowerCase(),
            fullName: preview?.fullName || payload.email?.split('@')[0] || 'Wordspring Member',
            avatarUrl: preview?.avatarUrl || undefined,
            source: 'backend',
          };
        }
      }
    } catch {
      // Fall through to Supabase / Firebase verification
    }

    const admin = getSupabaseAdmin();
    if (admin) {
      const { data, error } = await admin.auth.getUser(cleanToken);
      if (!error && data?.user) {
        return {
          id: data.user.id,
          email: (data.user.email || '').trim().toLowerCase(),
          fullName:
            (typeof data.user.user_metadata?.full_name === 'string' &&
              data.user.user_metadata.full_name.trim()) ||
            (typeof data.user.user_metadata?.name === 'string' &&
              data.user.user_metadata.name.trim()) ||
            data.user.email?.split('@')[0] ||
            'Wordspring Member',
          avatarUrl:
            typeof data.user.user_metadata?.avatar_url === 'string'
              ? data.user.user_metadata.avatar_url
              : undefined,
          source: 'supabase',
        };
      }
    }

    const fb = await verifyIncomingGoogleOrFirebaseToken(cleanToken);
    if (fb?.email) {
      return {
        id: fb.uid || fb.email,
        email: fb.email,
        fullName: fb.fullName || fb.email.split('@')[0] || 'Wordspring Member',
        avatarUrl: fb.avatarUrl,
        source: 'firebase',
      };
    }

    return null;
  }

  async function resolveSupabaseBearerUser(req: express.Request) {
    const admin = getSupabaseAdmin();
    if (!admin) return null;
    const authHeader = req.header('authorization') || '';
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    if (!match) return null;
    const token = match[1].trim();
    if (!token) return null;
    const { data, error } = await admin.auth.getUser(token);
    if (error || !data?.user) return null;
    return data.user;
  }

  async function resolveRequestUser(req: express.Request): Promise<VerifiedRequestUser | null> {
    const authHeader = req.header('authorization') || '';
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    const cookieToken = typeof req.cookies?.access_token === 'string' ? req.cookies.access_token : '';
    const token = match ? match[1] : cookieToken;
    if (!token) return null;
    return resolveTokenIdentity(token);
  }

  function buildAllowedRedirectOrigins(req: express.Request): string[] {
    const origins: string[] = [];
    if (process.env.APP_URL && process.env.APP_URL !== 'MY_APP_URL') {
      origins.push(process.env.APP_URL);
    }
    if (process.env.RENDER_EXTERNAL_URL) {
      origins.push(process.env.RENDER_EXTERNAL_URL);
    }
    const host = req.get('host');
    if (host) {
      origins.push(`${req.protocol}://${host}`);
    }
    return origins;
  }

  // Magic AI Bio Helper API endpoint
  app.post('/api/generate-bio', async (req, res) => {
    try {
      const { roughNote, title, category, department, level } = req.body;
      const studentNote = typeof roughNote === 'string' ? roughNote.trim() : '';

      const apiKey = process.env.GEMINI_API_KEY;
      if (isUsableApiKey(apiKey)) {
        try {
          const ai = new GoogleGenAI({
            apiKey,
            httpOptions: {
              headers: {
                'User-Agent': 'aistudio-build',
              },
            },
          });
          const prompt = `You are the community marketplace copywriter for Wordspring Church's official marketplace ("Spring Market").
A church member is posting a skill or product with the following details:
- Title: ${title || 'Spring Market Listing'}
- Category: ${category || 'General Service'}
- Ministry Unit & Group: ${department || 'Wordspring Member'} ${level || ''}
- Rough Note from Member: "${studentNote || 'Neat and reliable Wordspring member listing'}"

Task: Write a warm, trustworthy, engaging description tailored for Wordspring Church members and families.
Keep it punchy, authentic, and high-converting (under 120 words).
Include:
1. What makes it high quality or unique
2. Community convenience (e.g., church sanctuary pickup, home cell delivery, fast friendly response)
3. Call to action to order or book directly on the Spring Market website
Use tasteful emojis. Do not sound generic or robotic. Do not mention universities, polytechnics, or school hostels; only Wordspring Church, Spring Market, church meetup zones, or home cell delivery.`;

          let response;
          try {
            response = await ai.models.generateContent({
              model: 'gemini-4-hydrogen',
              contents: prompt,
            });
          } catch (primaryErr: any) {
            const msg = String(primaryErr?.message || '').toUpperCase();
            if (primaryErr?.status === 404 || msg.includes('NOT_FOUND')) {
              response = await ai.models.generateContent({
                model: 'gemini-3.1-flash-lite',
                contents: prompt,
              });
            } else {
              throw primaryErr;
            }
          }

          const generatedText = response.text?.trim();
          if (generatedText) {
            return res.json({
              success: true,
              bio: generatedText,
              source: 'gemini',
            });
          }
        } catch (genError: any) {
          console.info(
            'Gemini bio generation unavailable, using smart Spring Market template:',
            genError?.status || genError?.message || 'unavailable'
          );
        }
      }

      // High-fidelity fallback when API key is missing or offline
      const fallbackBio = generateCampusBioFallback(studentNote, title, category);
      return res.json({
        success: true,
        bio: fallbackBio,
        source: 'smart-template',
      });
    } catch (err: any) {
      console.error('Error generating bio:', err);
      return res.status(500).json({
        success: false,
        error: 'Failed to generate bio',
      });
    }
  });

  // Gmail selection notification endpoint
  app.post('/api/auth/gmail-select', async (req, res) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim() : '';
    if (!email || !email.includes('@')) {
      return res.status(400).json({ success: false, error: 'Valid Gmail address is required.' });
    }
    return res.json({
      success: true,
      email,
      message: 'Please complete your Wordspring member registration.',
    });
  });

  // Complete registration & send welcome email via Gmail SMTP (Authenticated + HTML-escaped)
  app.post('/api/auth/complete-registration', async (req, res) => {
    try {
      const authUser = await resolveRequestUser(req);
      if (!authUser || !authUser.email) {
        return res.status(401).json({ success: false, error: 'Authentication required.' });
      }

      const {
        name,
        gender,
        level,
        registrationNumber,
        matricNumber,
        department,
        hostelZone,
        roomNumber,
      } = req.body || {};

      const email = authUser.email;
      const cleanName = typeof name === 'string' ? name.trim().slice(0, 120) : authUser.fullName;
      const cleanGender = typeof gender === 'string' ? gender.trim().slice(0, 40) : '';
      const cleanLevel = typeof level === 'string' ? level.trim().slice(0, 40) : '';
      const regNo = (registrationNumber || matricNumber || '').toString().trim().slice(0, 60);
      const cleanDept = typeof department === 'string' ? department.trim().slice(0, 100) : '';
      const cleanZone = typeof hostelZone === 'string' ? hostelZone.trim().slice(0, 100) : '';
      const cleanRoom = typeof roomNumber === 'string' ? roomNumber.trim().slice(0, 60) : '';

      if (!email || !cleanName || !cleanGender || !cleanLevel || !regNo) {
        return res.status(400).json({
          success: false,
          error: 'Name, gender, member group, and member ID are required.',
        });
      }

      const emailResult = await sendCampusEmail({
        to: email,
        subject: 'Welcome to Spring Market — Registration Completed',
        text: `Hi ${cleanName},\n\nYour member registration on Spring Market is complete!\n- Gender: ${cleanGender}\n- Member Group: ${cleanLevel}\n- Member ID: ${regNo}\n- Ministry / Unit: ${cleanDept || 'General'}\n- Church Zone: ${cleanZone} (${cleanRoom})\n\nYou can now order goods, book member skills, post Flash Drops, and comment on Wordspring videos.`,
        html: `
          <div style="font-family:sans-serif;max-width:520px;margin:0 auto;padding:20px;border:1px solid #e2e8f0;border-radius:16px;">
            <h2 style="color:#1D4ED8;margin-top:0;">Welcome to Spring Market!</h2>
            <p>Hi <strong>${escapeHtml(cleanName)}</strong>, your Wordspring Church member profile is verified and ready.</p>
            <div style="background:#F8FAFC;padding:14px;border-radius:12px;font-size:14px;line-height:1.6;">
              <div><strong>Email:</strong> ${escapeHtml(email)}</div>
              <div><strong>Gender:</strong> ${escapeHtml(cleanGender)}</div>
              <div><strong>Member Group:</strong> ${escapeHtml(cleanLevel)}</div>
              <div><strong>Member ID:</strong> ${escapeHtml(regNo)}</div>
              <div><strong>Ministry / Unit:</strong> ${escapeHtml(cleanDept || 'Wordspring Member')}</div>
              <div><strong>Church Zone:</strong> ${escapeHtml(cleanZone)} ${cleanRoom ? `(${escapeHtml(cleanRoom)})` : ''}</div>
            </div>
            <p style="font-size:13px;color:#475569;margin-top:16px;">Start ordering food, goods, and member services, or posting Flash Drops directly on Spring Market.</p>
          </div>
        `,
      });

      return res.json({
        success: true,
        emailSent: emailResult.sent,
        note: emailResult.reason,
      });
    } catch (err: any) {
      console.error('Registration notify error:', err);
      return res.status(500).json({ success: false, error: 'Failed to process registration.' });
    }
  });

  // Website order/booking notification to seller (Authenticated + HTML-escaped + verified seller lookup)
  app.post('/api/orders/notify', async (req, res) => {
    try {
      const authUser = await resolveRequestUser(req);
      if (!authUser || !authUser.email) {
        return res.status(401).json({ success: false, error: 'Authentication required.' });
      }

      const order = req.body?.order || req.body;
      if (!order || !order.listingTitle || !order.deliveryLocation) {
        return res.status(400).json({
          success: false,
          error: 'Order details and well-explained delivery location are required.',
        });
      }

      const fallbackInbox = process.env.GMAIL_USER || '';
      const admin = getSupabaseAdmin();
      const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

      let verifiedSellerEmail = '';
      let verifiedSellerName = String(order.sellerName || 'Wordspring Seller').slice(0, 120);

      if (admin && typeof order.productId === 'string' && uuidPattern.test(order.productId.trim())) {
        const { data: prod } = await admin
          .from('products')
          .select('seller_id')
          .eq('id', order.productId.trim())
          .maybeSingle();
        if (prod?.seller_id) {
          const { data: sellerProf } = await admin
            .from('profiles')
            .select('email, full_name')
            .eq('id', prod.seller_id)
            .maybeSingle();
          if (sellerProf?.email) verifiedSellerEmail = String(sellerProf.email).trim().toLowerCase();
          if (sellerProf?.full_name) verifiedSellerName = String(sellerProf.full_name).trim().slice(0, 120);
        }
      }

      const sellerTarget =
        verifiedSellerEmail ||
        (typeof order.sellerEmail === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(order.sellerEmail.trim())
          ? order.sellerEmail.trim().toLowerCase()
          : fallbackInbox);

      const buyerEmail = authUser.email;
      const isSkill = order.listingType === 'skill';
      const actionWord = isSkill ? 'Skill Booking' : 'Product Order';
      const totalNaira = `₦${Math.round((Number(order.price) || 0) * (Number(order.quantity) || 1)).toLocaleString('en-NG')}`;
      const cleanOrderNumber = String(order.orderNumber || '').slice(0, 60);
      const cleanListingTitle = String(order.listingTitle || '').slice(0, 140);
      const cleanQty = Math.max(1, Math.min(50, Math.round(Number(order.quantity) || 1)));
      const cleanLocation = String(order.deliveryLocation || '').slice(0, 400);
      const cleanNote = String(order.orderNote || '').slice(0, 400);
      const cleanBuyerName = String(order.buyerName || authUser.fullName || 'Wordspring Member').slice(0, 120);
      const cleanBuyerDept = String(order.buyerDepartment || '').slice(0, 100);
      const cleanBuyerGender = String(order.buyerGender || 'N/A').slice(0, 40);
      const cleanBuyerRegNo = String(order.buyerRegistrationNumber || 'N/A').slice(0, 60);
      const cleanBuyerPhone = String(order.buyerPhone || 'N/A').slice(0, 40);

      let sellerResult: { sent: boolean; reason?: string } = { sent: false };
      if (sellerTarget && sellerTarget.includes('@')) {
        sellerResult = await sendCampusEmail({
          to: sellerTarget,
          subject: `New ${actionWord} #${cleanOrderNumber}: ${cleanListingTitle}`,
          text: `Hello ${verifiedSellerName},\n\nYou have a new ${actionWord} on Spring Market!\n\nItem: ${cleanListingTitle}\nQty: ${cleanQty}\nTotal: ${totalNaira}\n\nBuyer Details:\n- Name: ${cleanBuyerName}\n- Group & Ministry: ${cleanBuyerDept}\n- Gender: ${cleanBuyerGender}\n- Member ID: ${cleanBuyerRegNo}\n- Phone: ${cleanBuyerPhone}\n- Email: ${buyerEmail}\n\nWELL-EXPLAINED DELIVERY / MEETUP LOCATION:\n${cleanLocation}\n\nBuyer Note: ${cleanNote || 'None'}\n\nPlease open Spring Market -> Orders -> Incoming Store Orders to confirm and process this order.`,
          html: `
            <div style="font-family:sans-serif;max-width:560px;margin:0 auto;padding:20px;border:1px solid #e2e8f0;border-radius:16px;">
              <div style="background:#1D4ED8;color:#fff;padding:12px 16px;border-radius:12px;margin-bottom:16px;">
                <h2 style="margin:0;font-size:18px;">New ${escapeHtml(actionWord)} #${escapeHtml(cleanOrderNumber)}</h2>
                <p style="margin:4px 0 0;font-size:12px;opacity:0.9;">Spring Market Website Order</p>
              </div>
              <p>Hello <strong>${escapeHtml(verifiedSellerName)}</strong>, a Wordspring member just placed an order on the website:</p>
              <div style="background:#F8FAFC;padding:14px;border-radius:12px;margin-bottom:14px;">
                <div><strong>Item / Skill:</strong> ${escapeHtml(cleanListingTitle)}</div>
                <div><strong>Quantity:</strong> ${escapeHtml(cleanQty)}</div>
                <div><strong>Total Amount:</strong> <span style="color:#1D4ED8;font-weight:bold;">${escapeHtml(totalNaira)}</span></div>
              </div>
              <div style="background:#FEF2F2;border:1px solid #FECACA;padding:14px;border-radius:12px;margin-bottom:14px;">
                <div style="color:#DC2626;font-weight:bold;font-size:12px;text-transform:uppercase;">Well-Explained Delivery / Meetup Location</div>
                <p style="margin:6px 0 0;color:#0F172A;font-weight:600;">${escapeHtml(cleanLocation)}</p>
                ${cleanNote ? `<p style="margin:6px 0 0;font-size:13px;color:#475569;"><strong>Buyer Note:</strong> ${escapeHtml(cleanNote)}</p>` : ''}
              </div>
              <div style="font-size:13px;color:#334155;line-height:1.6;">
                <strong>Buyer:</strong> ${escapeHtml(cleanBuyerName)} (${escapeHtml(cleanBuyerDept)})<br/>
                <strong>Gender:</strong> ${escapeHtml(cleanBuyerGender)} • <strong>Member ID:</strong> ${escapeHtml(cleanBuyerRegNo)}<br/>
                <strong>Phone:</strong> ${escapeHtml(cleanBuyerPhone)} • <strong>Email:</strong> ${escapeHtml(buyerEmail)}
              </div>
            </div>
          `,
        });
      }

      let buyerResult: { sent: boolean; reason?: string } = { sent: false };
      if (buyerEmail && buyerEmail.includes('@') && buyerEmail !== sellerTarget) {
        buyerResult = await sendCampusEmail({
          to: buyerEmail,
          subject: `${actionWord} Confirmed #${cleanOrderNumber} — ${cleanListingTitle}`,
          text: `Hi ${cleanBuyerName},\n\nYour ${actionWord.toLowerCase()} for "${cleanListingTitle}" (${totalNaira}) has been sent to ${verifiedSellerName}.\n\nDelivery Location Sent to Seller:\n${cleanLocation}\n\nTrack live progress in Spring Market -> Orders.`,
          html: `
            <div style="font-family:sans-serif;max-width:520px;margin:0 auto;padding:20px;border:1px solid #e2e8f0;border-radius:16px;">
              <h2 style="color:#1D4ED8;margin-top:0;">${escapeHtml(actionWord)} Sent to ${escapeHtml(verifiedSellerName)}!</h2>
              <p>Order <strong>#${escapeHtml(cleanOrderNumber)}</strong> for <strong>${escapeHtml(cleanListingTitle)}</strong> (${escapeHtml(totalNaira)}) has been placed on Spring Market.</p>
              <div style="background:#F8FAFC;padding:12px;border-radius:12px;font-size:13px;">
                <strong>Location sent to seller:</strong><br/>
                ${escapeHtml(cleanLocation)}
              </div>
            </div>
          `,
        });
      }

      return res.json({
        success: true,
        sellerEmailSent: sellerResult.sent,
        buyerEmailSent: buyerResult.sent,
      });
    } catch (err: any) {
      console.error('Order notification error:', err);
      return res.status(500).json({ success: false, error: 'Failed to send order notification.' });
    }
  });

  // Order status update notification to buyer (Authenticated + Ownership check + HTML-escaped)
  app.post('/api/orders/status-notify', async (req, res) => {
    try {
      const authUser = await resolveRequestUser(req);
      if (!authUser) {
        return res.status(401).json({ success: false, error: 'Authentication required.' });
      }

      const body = req.body || {};
      const order = body.order || body;
      const newStatus = typeof body.newStatus === 'string' ? body.newStatus.trim().slice(0, 60) : '';
      const note = typeof body.note === 'string' ? body.note.trim().slice(0, 400) : '';
      if (!order?.orderNumber || !newStatus) {
        return res.status(400).json({ success: false, error: 'Order and status are required.' });
      }

      const admin = getSupabaseAdmin();
      const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
      let targetBuyerEmail =
        typeof order.buyerEmail === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(order.buyerEmail.trim())
          ? order.buyerEmail.trim().toLowerCase()
          : '';

      if (admin && typeof order.id === 'string' && uuidPattern.test(order.id.trim())) {
        const { data: dbOrder } = await admin
          .from('orders')
          .select('buyer_id, seller_id')
          .eq('id', order.id.trim())
          .maybeSingle();
        if (dbOrder) {
          if (dbOrder.seller_id !== authUser.id && dbOrder.buyer_id !== authUser.id) {
            return res.status(403).json({ success: false, error: 'Not authorized for this order.' });
          }
          const { data: buyerProf } = await admin
            .from('profiles')
            .select('email')
            .eq('id', dbOrder.buyer_id)
            .maybeSingle();
          if (buyerProf?.email) {
            targetBuyerEmail = String(buyerProf.email).trim().toLowerCase();
          }
        }
      }

      let sent = false;
      const cleanOrderNumber = String(order.orderNumber || '').slice(0, 60);
      const cleanBuyerName = String(order.buyerName || 'Wordspring Member').slice(0, 120);
      const cleanTitle = String(order.listingTitle || 'Spring Market Order').slice(0, 140);
      const cleanSellerName = String(order.sellerName || authUser.fullName || 'Seller').slice(0, 120);

      if (targetBuyerEmail && targetBuyerEmail.includes('@')) {
        const resEmail = await sendCampusEmail({
          to: targetBuyerEmail,
          subject: `Order #${cleanOrderNumber} Update: ${newStatus}`,
          text: `Hi ${cleanBuyerName},\n\nYour Spring Market order "${cleanTitle}" (#${cleanOrderNumber}) is now: ${newStatus}.\nNote from ${cleanSellerName}: ${note}`,
          html: `<p>Hi <strong>${escapeHtml(cleanBuyerName)}</strong>,</p><p>Your order <strong>#${escapeHtml(cleanOrderNumber)}</strong> (${escapeHtml(cleanTitle)}) status is now <strong>${escapeHtml(newStatus)}</strong>.</p><p>${escapeHtml(note)}</p>`,
        });
        sent = resEmail.sent;
      }

      return res.json({ success: true, emailSent: sent });
    } catch {
      return res.status(500).json({ success: false, error: 'Failed to notify status change.' });
    }
  });

  // Squad Server-Side Transaction Initiation (Authenticated, authoritative DB pricing for products & skills, origin-locked callbackUrl)
  app.post('/api/payments/squad/initiate', financialRateLimiter, async (req, res) => {
    try {
      const authUser = await resolveRequestUser(req);
      if (!authUser || !authUser.email) {
        return res.status(401).json({
          success: false,
          error: 'Sign in required before initiating Squad payment.',
        });
      }

      const squadBaseUrl = (process.env.SQUAD_BASE_URL || 'https://api-d.squadco.com').replace(/\/+$/, '');
      const squadSecretKey = process.env.SQUAD_SECRET_KEY;

      if (!squadSecretKey || squadSecretKey === 'MY_SQUAD_SECRET_KEY') {
        return res.status(503).json({
          success: false,
          error: 'Squad payment gateway is not configured on the server.',
        });
      }

      const {
        amountNaira,
        orderNumber,
        listingId,
        offerId,
        quantity,
        listingTitle,
        listingType,
        buyerName,
        sellerName,
        deliveryLocation,
        callbackUrl,
      } = req.body || {};

      const customerEmail = authUser.email;
      const cleanOrderNumber = sanitizePlainText(orderNumber, 60);
      const isWalletFunding = cleanOrderNumber.startsWith('WALLET-');
      let authoritativeAmountNaira = Number(amountNaira);
      let authoritativeTitle = sanitizePlainText(listingTitle, 140) || 'Spring Market Order';
      const cleanBuyerName = sanitizePlainText(buyerName, 120);
      const cleanSellerName = sanitizePlainText(sellerName, 120);
      const cleanDeliveryLocation = sanitizePlainText(deliveryLocation, 300);

      const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
      const admin = getSupabaseAdmin();
      const qty = Math.max(1, Math.min(50, Math.round(Number(quantity) || 1)));

      if (!isWalletFunding && admin && listingType === 'skill') {
        if (typeof offerId === 'string' && uuidPattern.test(offerId.trim())) {
          const { data: dbOffer, error: offerErr } = await admin
            .from('skill_offers')
            .select('id, buyer_id, provider_id, agreed_price, status, description')
            .eq('id', offerId.trim())
            .maybeSingle();

          if (offerErr || !dbOffer) {
            return res.status(404).json({
              success: false,
              error: 'Skill booking offer could not be found.',
            });
          }
          if (dbOffer.buyer_id !== authUser.id) {
            return res.status(403).json({
              success: false,
              error: 'This booking offer belongs to another member.',
            });
          }
          if (dbOffer.provider_id === authUser.id) {
            return res.status(400).json({
              success: false,
              error: 'You cannot pay for your own skill offer.',
            });
          }
          if (dbOffer.status !== 'pending') {
            return res.status(400).json({
              success: false,
              error: `Skill offer is already ${dbOffer.status}.`,
            });
          }
          authoritativeAmountNaira = Math.round(Number(dbOffer.agreed_price) * 100) / 100;
          authoritativeTitle = sanitizePlainText(dbOffer.description, 140) || authoritativeTitle;
        } else if (typeof listingId === 'string' && uuidPattern.test(listingId.trim())) {
          const { data: dbSkill, error: skillErr } = await admin
            .from('skills')
            .select('id, provider_id, title, rate, is_active')
            .eq('id', listingId.trim())
            .maybeSingle();

          if (skillErr || !dbSkill || !dbSkill.is_active) {
            return res.status(404).json({
              success: false,
              error: 'Skill service is no longer active for booking.',
            });
          }
          if (dbSkill.provider_id === authUser.id) {
            return res.status(400).json({
              success: false,
              error: 'You cannot book your own skill listing.',
            });
          }
          const unitRate = Number(dbSkill.rate);
          authoritativeAmountNaira = Math.round(unitRate * qty * 100) / 100;
          authoritativeTitle = sanitizePlainText(dbSkill.title, 140) || authoritativeTitle;
        }
      } else if (!isWalletFunding && admin && typeof listingId === 'string' && uuidPattern.test(listingId.trim())) {
        const { data: dbProduct, error: prodErr } = await admin
          .from('products')
          .select('id, seller_id, title, price, flash_price, is_flash_drop, expires_at, stock_quantity, is_active, deleted_at, listing_type')
          .eq('id', listingId.trim())
          .maybeSingle();

        if (prodErr || !dbProduct || !dbProduct.is_active || dbProduct.deleted_at) {
          return res.status(404).json({
            success: false,
            error: 'Listing is no longer available for purchase.',
          });
        }
        if (dbProduct.seller_id === authUser.id) {
          return res.status(400).json({
            success: false,
            error: 'You cannot pay for your own listing.',
          });
        }
        if (dbProduct.listing_type === 'product' && Number(dbProduct.stock_quantity || 0) < qty) {
          return res.status(400).json({
            success: false,
            error: 'Insufficient product stock available.',
          });
        }
        const isLiveFlashDrop =
          Boolean(dbProduct.is_flash_drop) &&
          dbProduct.expires_at &&
          Date.parse(String(dbProduct.expires_at)) > Date.now();
        if (dbProduct.is_flash_drop && !isLiveFlashDrop) {
          return res.status(400).json({
            success: false,
            error: 'This Flash Drop has expired.',
          });
        }
        const unitPrice = Number(isLiveFlashDrop ? dbProduct.flash_price : dbProduct.price);
        authoritativeAmountNaira = Math.round(unitPrice * qty * 100) / 100;
        authoritativeTitle = sanitizePlainText(dbProduct.title, 140) || authoritativeTitle;
      }

      if (!Number.isFinite(authoritativeAmountNaira) || authoritativeAmountNaira < 100 || authoritativeAmountNaira > 5_000_000) {
        return res.status(400).json({
          success: false,
          error: 'Amount must be between ₦100 and ₦5,000,000.',
        });
      }

      const amountKobo = nairaToKobo(authoritativeAmountNaira);
      if (amountKobo <= 0) {
        return res.status(400).json({
          success: false,
          error: 'Order amount must be greater than ₦0.',
        });
      }

      const transactionRef = buildSquadTransactionRef(cleanOrderNumber || 'GPC');
      const fallbackOrigin =
        process.env.APP_URL && process.env.APP_URL !== 'MY_APP_URL'
          ? process.env.APP_URL
          : process.env.RENDER_EXTERNAL_URL || `${req.protocol}://${req.get('host')}`;
      const safeCallbackBase = resolveAllowedCallbackUrl(
        callbackUrl,
        buildAllowedRedirectOrigins(req),
        fallbackOrigin
      );
      const resolvedCallbackUrl = `${safeCallbackBase.replace(/\/+$/, '')}/?squad_ref=${encodeURIComponent(transactionRef)}`;

      const squadPayload = {
        email: customerEmail,
        amount: amountKobo,
        currency: 'NGN',
        initiate_type: 'inline',
        transaction_ref: transactionRef,
        callback_url: resolvedCallbackUrl,
        payment_channels: ['card', 'bank', 'ussd', 'transfer'],
        customer_name: cleanBuyerName || authUser.fullName || undefined,
        pass_charge: false,
        metadata: {
          user_id: authUser.id,
          purpose: isWalletFunding ? 'wallet_funding' : 'marketplace_order',
          orderNumber: cleanOrderNumber,
          listingId: typeof listingId === 'string' ? listingId.trim().slice(0, 80) : '',
          listingTitle: authoritativeTitle,
          listingType: listingType === 'skill' ? 'skill' : 'product',
          sellerName: cleanSellerName,
          deliveryLocation: cleanDeliveryLocation,
          platform: 'Spring Market',
        },
      };

      const squadResponse = await fetch(`${squadBaseUrl}/transaction/initiate`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${squadSecretKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(squadPayload),
      });

      const squadData: any = await squadResponse.json().catch(() => null);

      if (!squadResponse.ok || !squadData?.success || !squadData?.data?.checkout_url) {
        return res.status(squadResponse.status >= 400 ? squadResponse.status : 502).json({
          success: false,
          error:
            squadData?.message ||
            'Unable to initialize Squad checkout at the moment. Please try again.',
        });
      }

      return res.json({
        success: true,
        checkoutUrl: squadData.data.checkout_url,
        transactionRef: squadData.data.transaction_ref || transactionRef,
        amountNaira: authoritativeAmountNaira,
        amountKobo,
      });
    } catch (err: any) {
      console.error('Squad initiate error:', err?.message || err);
      return res.status(500).json({
        success: false,
        error: 'Server error while connecting to Squad payment gateway.',
      });
    }
  });

  // Squad Server-Side Transaction Verification (Authenticated)
  app.get('/api/payments/squad/verify/:transactionRef', financialRateLimiter, async (req, res) => {
    try {
      const authUser = await resolveRequestUser(req);
      if (!authUser) {
        return res.status(401).json({
          success: false,
          verified: false,
          error: 'Sign in required to verify payment.',
        });
      }

      const squadBaseUrl = (process.env.SQUAD_BASE_URL || 'https://api-d.squadco.com').replace(/\/+$/, '');
      const squadSecretKey = process.env.SQUAD_SECRET_KEY;

      if (!squadSecretKey || squadSecretKey === 'MY_SQUAD_SECRET_KEY') {
        return res.status(503).json({
          success: false,
          error: 'Squad payment gateway is not configured on the server.',
        });
      }

      const rawRef = (req.params.transactionRef || '').trim();
      if (!rawRef || !/^[A-Za-z0-9_-]{4,80}$/.test(rawRef)) {
        return res.status(400).json({
          success: false,
          error: 'Invalid transaction reference.',
        });
      }

      const verifyResponse = await fetch(
        `${squadBaseUrl}/transaction/verify/${encodeURIComponent(rawRef)}`,
        {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${squadSecretKey}`,
            'Content-Type': 'application/json',
          },
        }
      );

      const verifyData: any = await verifyResponse.json().catch(() => null);

      if (!verifyResponse.ok || !verifyData?.data) {
        return res.status(verifyResponse.status >= 400 ? verifyResponse.status : 502).json({
          success: false,
          verified: false,
          transactionStatus: 'Pending',
          paymentStatus: 'Awaiting Squad Payment',
          error: verifyData?.message || 'Could not verify transaction with Squad yet.',
        });
      }

      const txStatus = String(verifyData.data.transaction_status || 'Pending');
      const verified = isSquadPaymentSuccessful(txStatus);
      const amountKobo = Number(verifyData.data.transaction_amount || 0);

      return res.json({
        success: true,
        verified,
        transactionStatus: txStatus,
        paymentStatus: mapSquadStatusToPaymentStatus(txStatus),
        transactionRef: verifyData.data.transaction_ref || rawRef,
        amountNaira: koboToNaira(amountKobo),
        gatewayResponse: verifyData.data.gateway_response || '',
      });
    } catch (err: any) {
      console.error('Squad verify error:', err?.message || err);
      return res.status(500).json({
        success: false,
        verified: false,
        error: 'Server error while verifying transaction with Squad.',
      });
    }
  });

  // Squad Webhook Listener (Strict mandatory HMAC-SHA512 signature check + wallet credit / DLQ)
  app.post('/api/payments/squad/webhook', async (req, res) => {
    try {
      const squadSecretKey = process.env.SQUAD_SECRET_KEY;
      if (!squadSecretKey || squadSecretKey === 'MY_SQUAD_SECRET_KEY') {
        return res.status(503).json({ received: false, error: 'Webhook secret missing' });
      }

      const signature = (req.header('x-squad-encrypted-body') || '').trim();
      if (!signature) {
        return res.status(401).json({ received: false, error: 'Missing Squad webhook signature' });
      }

      const rawPayload = (req as express.Request & { rawBody?: string }).rawBody ?? req.body ?? {};
      if (!verifySquadWebhookSignature(rawPayload, signature, squadSecretKey)) {
        return res.status(401).json({ received: false, error: 'Invalid webhook signature' });
      }

      const body = (req.body?.Body || req.body?.data || req.body || {}) as Record<string, any>;
      const txStatus = String(body?.transaction_status || req.body?.Event || '');
      if (!isSquadPaymentSuccessful(txStatus) && String(req.body?.Event || '').toLowerCase() !== 'charge_successful') {
        return res.status(200).json({ received: true, credited: false });
      }

      const meta = (body?.meta || body?.metadata || {}) as Record<string, any>;
      const userId = String(meta?.user_id || '').trim();
      const transactionRef = String(body?.transaction_ref || '').trim();
      const amountKobo = Number(body?.amount || body?.transaction_amount || 0);
      const amountNaira = koboToNaira(amountKobo);
      const purpose = String(meta?.purpose || '').trim();
      const isWalletCredit =
        purpose === 'wallet_funding' ||
        String(meta?.orderNumber || '').startsWith('WALLET-') ||
        transactionRef.startsWith('WALLET');

      const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
      const admin = getSupabaseAdmin();
      if (admin && isWalletCredit && uuidPattern.test(userId) && transactionRef && amountNaira >= 100) {
        const { data: rpcRes, error: rpcErr } = await admin.rpc('credit_wallet_from_squad', {
          p_user_id: userId,
          p_amount: amountNaira,
          p_reference: transactionRef,
        });
        if (rpcErr) {
          try {
            await admin.from('failed_webhooks').insert({
              gateway: 'squad_gtco',
              event_type: 'wallet_funding',
              transaction_ref: transactionRef,
              user_id: userId,
              amount_naira: amountNaira,
              raw_payload: req.body || {},
              signature_header: signature,
              error_message: rpcErr.message || 'credit_wallet_from_squad RPC error',
              status: 'pending',
            });
          } catch {
            // Ignore DLQ insert error if table not yet provisioned
          }
          return res.status(202).json({ received: true, queuedForRetry: true });
        }
        return res.status(200).json({ received: true, credited: true, result: rpcRes });
      }

      return res.status(200).json({ received: true });
    } catch {
      return res.status(500).json({ received: false });
    }
  });

  // =========================================================================
  // SUPABASE AUTH BRIDGE, STORAGE UPLOAD, AVATAR SYNC & SQUAD ORDER PERSISTENCE
  // =========================================================================

  // Bridge Firebase Google Sign-In -> verified Supabase Auth session
  app.post('/api/supabase/bridge-session', async (req, res) => {
    try {
      if (!isSupabaseAdminConfigured()) {
        return res.status(503).json({
          success: false,
          error: 'Supabase database credentials are not configured on the server.',
        });
      }
      const idToken = typeof req.body?.idToken === 'string' ? req.body.idToken.trim() : '';
      if (!idToken) {
        return res.status(400).json({ success: false, error: 'Google/Firebase ID token is required.' });
      }

      const verifiedIdentity = await verifyIncomingGoogleOrFirebaseToken(idToken);
      if (!verifiedIdentity || !verifiedIdentity.email || !verifiedIdentity.emailVerified) {
        return res.status(401).json({
          success: false,
          error: 'Could not verify a confirmed Google email address.',
        });
      }

      const bridged = await ensureSupabaseUserAndSession({
        email: verifiedIdentity.email,
        fullName: verifiedIdentity.fullName,
        avatarUrl: verifiedIdentity.avatarUrl,
      });

      return res.json({
        success: true,
        session: bridged.session,
        user: {
          id: bridged.user.id,
          email: bridged.user.email,
          user_metadata: bridged.user.user_metadata,
        },
      });
    } catch (err: any) {
      console.error('Supabase bridge error:', err?.message || err);
      return res.status(500).json({
        success: false,
        error: err?.message || 'Could not establish Supabase session.',
      });
    }
  });

  // Issue a short-lived signed direct upload URL for Supabase Storage (`campus-media`, up to 50MB)
  app.post('/api/supabase/create-upload-url', uploadRateLimiter, async (req, res) => {
    try {
      const admin = getSupabaseAdmin();
      if (!admin) {
        return res.status(503).json({ success: false, error: 'Supabase Storage not configured.' });
      }

      const user = await resolveSupabaseBearerUser(req);
      if (!user) {
        return res.status(401).json({ success: false, error: 'Sign in required to upload media.' });
      }

      const purpose =
        typeof req.body?.purpose === 'string' &&
        ['avatar', 'product', 'video', 'ad', 'news', 'dispute'].includes(req.body.purpose)
          ? req.body.purpose
          : 'product';
      const rawMime = typeof req.body?.mimeType === 'string' ? req.body.mimeType.trim().toLowerCase() : '';
      const rawFileName = typeof req.body?.fileName === 'string' ? req.body.fileName.trim() : '';
      const fileSize = Number(req.body?.fileSize || 0);

      const mimeToExt: Record<string, { ext: string; type: 'image' | 'video' }> = {
        'image/jpeg': { ext: 'jpg', type: 'image' },
        'image/jpg': { ext: 'jpg', type: 'image' },
        'image/png': { ext: 'png', type: 'image' },
        'image/webp': { ext: 'webp', type: 'image' },
        'image/gif': { ext: 'gif', type: 'image' },
        'video/mp4': { ext: 'mp4', type: 'video' },
        'video/quicktime': { ext: 'mov', type: 'video' },
        'video/webm': { ext: 'webm', type: 'video' },
        'video/x-m4v': { ext: 'm4v', type: 'video' },
        'video/3gpp': { ext: '3gp', type: 'video' },
      };

      let mediaSpec = mimeToExt[rawMime];
      if (!mediaSpec && rawFileName) {
        const extMatch = rawFileName.toLowerCase().match(/\.([a-z0-9]+)$/);
        const ext = extMatch?.[1] || '';
        if (ext === 'mov') mediaSpec = { ext: 'mov', type: 'video' };
        else if (ext === 'webm') mediaSpec = { ext: 'webm', type: 'video' };
        else if (ext === 'm4v') mediaSpec = { ext: 'm4v', type: 'video' };
        else if (ext === '3gp') mediaSpec = { ext: '3gp', type: 'video' };
        else if (ext === 'mp4') mediaSpec = { ext: 'mp4', type: 'video' };
        else if (ext === 'png') mediaSpec = { ext: 'png', type: 'image' };
        else if (ext === 'webp') mediaSpec = { ext: 'webp', type: 'image' };
        else if (ext === 'gif') mediaSpec = { ext: 'gif', type: 'image' };
        else if (ext === 'jpg' || ext === 'jpeg') mediaSpec = { ext: 'jpg', type: 'image' };
      }

      if (!mediaSpec) {
        return res.status(400).json({
          success: false,
          error: 'Unsupported file format. Use JPG, PNG, WEBP, MP4, MOV, or WebM.',
        });
      }

      const maxBytes = mediaSpec.type === 'video' ? 50 * 1024 * 1024 : 15 * 1024 * 1024;
      if (fileSize > maxBytes) {
        return res.status(413).json({
          success: false,
          error: `File exceeds ${mediaSpec.type === 'video' ? '50MB video' : '15MB image'} limit.`,
        });
      }

      const bucketReady = await ensureCampusMediaBucket();
      if (!bucketReady) {
        return res.status(502).json({
          success: false,
          error: 'Could not initialize Supabase Storage bucket.',
        });
      }

      const objectPath = `${purpose}/${user.id}/${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${mediaSpec.ext}`;
      const { data: signedData, error: signErr } = await admin.storage
        .from(CAMPUS_MEDIA_BUCKET)
        .createSignedUploadUrl(objectPath);

      if (signErr || !signedData?.token || !signedData?.signedUrl) {
        return res.status(502).json({
          success: false,
          error: signErr?.message || 'Could not create Supabase Storage upload URL.',
        });
      }

      const { data: pubUrlData } = admin.storage
        .from(CAMPUS_MEDIA_BUCKET)
        .getPublicUrl(objectPath);

      return res.json({
        success: true,
        bucket: CAMPUS_MEDIA_BUCKET,
        path: objectPath,
        token: signedData.token,
        signedUrl: signedData.signedUrl,
        publicUrl: pubUrlData.publicUrl,
        mediaType: mediaSpec.type,
      });
    } catch (err: any) {
      console.error('Supabase create-upload-url error:', err?.message || err);
      return res.status(500).json({
        success: false,
        error: 'Failed to prepare video/media upload session.',
      });
    }
  });

  // Upload image/video from device to Supabase Storage bucket (`campus-media`)
  app.post(
    '/api/supabase/upload-media',
    uploadRateLimiter,
    express.json({ limit: '18mb' }),
    async (req, res) => {
      try {
        const admin = getSupabaseAdmin();
        if (!admin) {
          return res.status(503).json({ success: false, error: 'Supabase Storage not configured.' });
        }

        const user = await resolveSupabaseBearerUser(req);
        if (!user) {
          return res.status(401).json({ success: false, error: 'Sign in required to upload media.' });
        }

        const rawDataUrl = typeof req.body?.dataUrl === 'string' ? req.body.dataUrl.trim() : '';
        const purpose =
          typeof req.body?.purpose === 'string' &&
          ['avatar', 'product', 'video', 'ad', 'news', 'dispute'].includes(req.body.purpose)
            ? req.body.purpose
            : 'product';

        const dataMatch = rawDataUrl.match(/^data:([a-zA-Z0-9/+.-]+);base64,(.+)$/);
        if (!dataMatch) {
          return res.status(400).json({ success: false, error: 'Invalid base64 media payload.' });
        }

        const mimeType = dataMatch[1].toLowerCase();
        const allowedMimes: Record<string, { ext: string; type: 'image' | 'video' }> = {
          'image/jpeg': { ext: 'jpg', type: 'image' },
          'image/jpg': { ext: 'jpg', type: 'image' },
          'image/png': { ext: 'png', type: 'image' },
          'image/webp': { ext: 'webp', type: 'image' },
          'image/gif': { ext: 'gif', type: 'image' },
          'video/mp4': { ext: 'mp4', type: 'video' },
          'video/quicktime': { ext: 'mov', type: 'video' },
          'video/webm': { ext: 'webm', type: 'video' },
          'video/x-m4v': { ext: 'm4v', type: 'video' },
          'video/3gpp': { ext: '3gp', type: 'video' },
        };

        const mediaSpec = allowedMimes[mimeType];
        if (!mediaSpec) {
          return res.status(400).json({
            success: false,
            error: 'Unsupported media format. Use JPG, PNG, WEBP, MP4, MOV, or WebM.',
          });
        }

        const fileBuffer = Buffer.from(dataMatch[2], 'base64');
        const maxSize = mediaSpec.type === 'video' ? 15 * 1024 * 1024 : 5 * 1024 * 1024;
        if (fileBuffer.length > maxSize) {
          return res.status(413).json({
            success: false,
            error: `File exceeds ${mediaSpec.type === 'video' ? '15MB' : '5MB'} fallback limit.`,
          });
        }

        const bucketReady = await ensureCampusMediaBucket();
        if (!bucketReady) {
          return res.status(502).json({
            success: false,
            error: 'Could not initialize Supabase Storage bucket.',
          });
        }

        const objectPath = `${purpose}/${user.id}/${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${mediaSpec.ext}`;
        const { error: uploadErr } = await admin.storage
          .from(CAMPUS_MEDIA_BUCKET)
          .upload(objectPath, fileBuffer, {
            contentType: mimeType === 'image/jpg' ? 'image/jpeg' : mimeType,
            upsert: true,
          });

        if (uploadErr) {
          return res.status(502).json({
            success: false,
            error: uploadErr.message || 'Supabase Storage upload failed.',
          });
        }

        const { data: pubUrlData } = admin.storage
          .from(CAMPUS_MEDIA_BUCKET)
          .getPublicUrl(objectPath);

        return res.json({
          success: true,
          url: pubUrlData.publicUrl,
          mediaType: mediaSpec.type,
          publicId: objectPath,
        });
      } catch (err: any) {
        console.error('Supabase media upload error:', err?.message || err);
        return res.status(500).json({ success: false, error: 'Failed to upload media to Supabase.' });
      }
    }
  );

  // Sync user avatar URL to Supabase Auth user_metadata (+ public.profiles if Cloudinary URL)
  app.post('/api/supabase/profile/avatar', async (req, res) => {
    try {
      const admin = getSupabaseAdmin();
      if (!admin) {
        return res.status(503).json({ success: false, error: 'Supabase not configured.' });
      }
      const user = await resolveSupabaseBearerUser(req);
      if (!user) {
        return res.status(401).json({ success: false, error: 'Sign in required.' });
      }

      const avatarUrl = typeof req.body?.avatarUrl === 'string' ? req.body.avatarUrl.trim() : '';
      const publicId = typeof req.body?.publicId === 'string' ? req.body.publicId.trim() : undefined;
      if (!avatarUrl) {
        return res.status(400).json({ success: false, error: 'Avatar URL is required.' });
      }

      await admin.auth.admin.updateUserById(user.id, {
        user_metadata: {
          ...(user.user_metadata || {}),
          avatar_url: avatarUrl,
          hasCustomAvatar: true,
        },
      });

      if (
        /^https:\/\/(res\.)?cloudinary\.com\//i.test(avatarUrl) ||
        /^https:\/\/[a-z0-9-]+\.supabase\.co\/storage\/v1\/object\/public\//i.test(avatarUrl)
      ) {
        await admin
          .from('profiles')
          .update({
            avatar_url: avatarUrl,
            avatar_public_id: publicId || null,
            updated_at: new Date().toISOString(),
          })
          .eq('id', user.id);
      }

      return res.json({ success: true, avatarUrl });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'Avatar sync failed.' });
    }
  });

  // Public avatar directory merged from Supabase public_profiles + auth user metadata
  app.get('/api/supabase/avatar-map', async (_req, res) => {
    try {
      const overrides = await getSupabaseAvatarOverrides();
      return res.json({ success: true, overrides });
    } catch {
      return res.json({ success: true, overrides: {} });
    }
  });

  // Persist verified Squad order & seller notification (Server verifies Squad ref first!)
  app.post('/api/supabase/orders/record-squad', financialRateLimiter, async (req, res) => {
    try {
      const admin = getSupabaseAdmin();
      if (!admin) {
        return res.status(503).json({ success: false, error: 'Supabase not configured.' });
      }
      const user = await resolveSupabaseBearerUser(req);
      if (!user) {
        return res.status(401).json({ success: false, error: 'Sign in required.' });
      }

      const { productId, quantity, deliveryLocation, orderNumber, transactionRef } = req.body || {};
      const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
      if (typeof productId !== 'string' || !uuidPattern.test(productId.trim())) {
        return res.json({ success: true, recorded: false, reason: 'Non-Supabase catalog item' });
      }

      const cleanRef = typeof transactionRef === 'string' ? transactionRef.trim() : '';
      if (!cleanRef || !/^[A-Za-z0-9_-]{4,80}$/.test(cleanRef)) {
        return res.status(400).json({
          success: false,
          error: 'A valid Squad transaction reference is required to record this order.',
        });
      }

      const squadBaseUrl = (process.env.SQUAD_BASE_URL || 'https://api-d.squadco.com').replace(/\/+$/, '');
      const squadSecretKey = process.env.SQUAD_SECRET_KEY;
      if (!squadSecretKey || squadSecretKey === 'MY_SQUAD_SECRET_KEY') {
        return res.status(503).json({
          success: false,
          error: 'Squad payment gateway is not configured on the server.',
        });
      }

      const verifyResponse = await fetch(
        `${squadBaseUrl}/transaction/verify/${encodeURIComponent(cleanRef)}`,
        {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${squadSecretKey}`,
            'Content-Type': 'application/json',
          },
        }
      );
      const verifyData: any = await verifyResponse.json().catch(() => null);
      if (
        !verifyResponse.ok ||
        !verifyData?.data ||
        !isSquadPaymentSuccessful(String(verifyData.data.transaction_status || ''))
      ) {
        return res.status(402).json({
          success: false,
          error: 'Squad transaction is not verified as paid yet.',
        });
      }

      const squadPayerEmail =
        typeof verifyData.data.email === 'string' ? verifyData.data.email.trim().toLowerCase() : '';
      if (squadPayerEmail && user.email && squadPayerEmail !== user.email.trim().toLowerCase()) {
        return res.status(403).json({
          success: false,
          error: 'Squad payment receipt belongs to a different account.',
        });
      }

      const verifiedAmountNaira = koboToNaira(Number(verifyData.data.transaction_amount || 0));
      const qty = Math.max(1, Math.min(50, Math.round(Number(quantity) || 1)));
      const cleanOrderNumber =
        sanitizePlainText(orderNumber, 60) ||
        `GPC-${Math.floor(1000 + Math.random() * 9000)}`;
      const cleanLocation = sanitizePlainText(deliveryLocation, 400);

      // Prefer atomic DB RPC (`record_verified_squad_order`)
      const rpcRes = await admin.rpc('record_verified_squad_order', {
        p_buyer_id: user.id,
        p_product_id: productId.trim(),
        p_quantity: qty,
        p_delivery_location: cleanLocation,
        p_order_number: cleanOrderNumber,
        p_transaction_ref: cleanRef,
        p_verified_amount_naira: verifiedAmountNaira,
      });

      if (!rpcRes.error && rpcRes.data) {
        return res.json({
          success: true,
          recorded: true,
          orderId: (rpcRes.data as any).id,
          orderNumber: (rpcRes.data as any).order_number || cleanOrderNumber,
        });
      }

      if (
        rpcRes.error &&
        !/could not find the function|in the schema cache|payment_reference/i.test(rpcRes.error.message || '')
      ) {
        return res.status(400).json({
          success: false,
          error: rpcRes.error.message || 'Could not record verified Squad order.',
        });
      }

      // Fallback when 10_security_hardening_and_withdrawals.sql hasn't been executed yet:
      const { data: existingRefOrder } = await admin
        .from('orders')
        .select('id, order_number, buyer_id')
        .ilike('resolution_note', `%Squad Ref: ${cleanRef}%`)
        .limit(1)
        .maybeSingle();

      if (existingRefOrder) {
        if (existingRefOrder.buyer_id !== user.id) {
          return res.status(403).json({
            success: false,
            error: 'Squad transaction reference belongs to another order.',
          });
        }
        return res.json({
          success: true,
          recorded: true,
          orderId: existingRefOrder.id,
          orderNumber: existingRefOrder.order_number,
        });
      }

      const { data: product, error: prodErr } = await admin
        .from('products')
        .select('id, seller_id, title, price, flash_price, is_flash_drop, expires_at, stock_quantity, is_active, deleted_at')
        .eq('id', productId.trim())
        .maybeSingle();

      if (prodErr || !product || !product.is_active || product.deleted_at) {
        return res.status(404).json({ success: false, error: 'Product is unavailable.' });
      }
      if (product.seller_id === user.id) {
        return res.status(400).json({ success: false, error: 'Cannot buy your own product.' });
      }

      const isLiveFlashDrop =
        Boolean(product.is_flash_drop) &&
        product.expires_at &&
        Date.parse(String(product.expires_at)) > Date.now();
      if (product.is_flash_drop && !isLiveFlashDrop) {
        return res.status(400).json({ success: false, error: 'Flash drop has expired.' });
      }

      const currentStock = Number(product.stock_quantity || 0);
      if (currentStock < qty) {
        return res.status(400).json({ success: false, error: 'Insufficient product stock.' });
      }

      const unitPrice = Number(isLiveFlashDrop ? product.flash_price : product.price);
      const totalAmount = Math.round(unitPrice * qty * 100) / 100;
      if (verifiedAmountNaira + 0.01 < totalAmount) {
        return res.status(400).json({
          success: false,
          error: `Paid amount (₦${verifiedAmountNaira}) is less than order total (₦${totalAmount}).`,
        });
      }

      const { data: stockClaimed } = await admin
        .from('products')
        .update({ stock_quantity: currentStock - qty, updated_at: new Date().toISOString() })
        .eq('id', product.id)
        .eq('stock_quantity', product.stock_quantity)
        .select('id');

      if (!stockClaimed || stockClaimed.length === 0) {
        return res.status(409).json({
          success: false,
          error: 'Stock changed concurrently. Please retry.',
        });
      }

      const platformFee = Math.round(totalAmount * 0.05 * 100) / 100;
      const sellerPayout = Math.max(0, Math.round((totalAmount - platformFee) * 100) / 100);

      const { data: insertedOrder, error: insertErr } = await admin
        .from('orders')
        .insert({
          order_number: cleanOrderNumber,
          buyer_id: user.id,
          seller_id: product.seller_id,
          product_id: product.id,
          quantity: qty,
          unit_price: unitPrice,
          total_amount: totalAmount,
          platform_fee: platformFee,
          seller_payout: sellerPayout,
          delivery_location: cleanLocation,
          status: 'paid',
          resolution_note: `Squad Ref: ${cleanRef}`,
        })
        .select('id, order_number')
        .single();

      if (insertErr) {
        // Restore stock on insert failure
        await admin
          .from('products')
          .update({ stock_quantity: currentStock, updated_at: new Date().toISOString() })
          .eq('id', product.id);
        return res.status(400).json({
          success: false,
          error: insertErr.message || 'Could not record order in Supabase.',
        });
      }

      await admin.from('notifications').insert({
        user_id: product.seller_id,
        kind: 'order',
        title: `New Squad Order #${cleanOrderNumber}`,
        message: `${qty}x ${product.title} — Deliver to: ${cleanLocation.slice(0, 200)}`,
        reference_id: insertedOrder?.id || null,
      });

      return res.json({
        success: true,
        recorded: true,
        orderId: insertedOrder?.id,
        orderNumber: insertedOrder?.order_number || cleanOrderNumber,
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'Failed to record order.' });
    }
  });

  // Seller processes incoming Supabase order (Confirm with message -> Delivered) & notifies buyer
  app.post('/api/supabase/orders/vendor-process', async (req, res) => {
    try {
      const admin = getSupabaseAdmin();
      if (!admin) {
        return res.status(503).json({
          success: false,
          code: 'ADMIN_UNAVAILABLE',
          error: 'Supabase admin client not configured.',
        });
      }

      const user = await resolveSupabaseBearerUser(req);
      if (!user) {
        return res.status(401).json({ success: false, error: 'Sign in required.' });
      }

      const rawOrderId = typeof req.body?.orderId === 'string' ? req.body.orderId.trim() : '';
      const rawNextStatus = typeof req.body?.nextStatus === 'string' ? req.body.nextStatus.trim() : '';
      const rawNote = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 500) : '';

      const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
      if (!uuidPattern.test(rawOrderId)) {
        return res.status(400).json({ success: false, error: 'Invalid Supabase order ID.' });
      }

      const targetDbStatus =
        rawNextStatus === 'Confirm and Preparing' || rawNextStatus === 'preparing'
          ? 'preparing'
          : rawNextStatus === 'Delivered' ||
            rawNextStatus === 'delivered_by_vendor' ||
            rawNextStatus === 'shipped'
          ? 'delivered_by_vendor'
          : null;

      if (!targetDbStatus) {
        return res.status(400).json({ success: false, error: 'Unsupported seller order status.' });
      }

      const { data: existingOrder, error: fetchErr } = await admin
        .from('orders')
        .select('*')
        .eq('id', rawOrderId)
        .maybeSingle();

      if (fetchErr || !existingOrder) {
        return res.status(404).json({ success: false, error: 'Order not found.' });
      }
      if (existingOrder.seller_id !== user.id) {
        return res.status(403).json({
          success: false,
          error: 'Only the order seller can process this order.',
        });
      }

      const allowedTransition =
        ((existingOrder.status === 'paid' || existingOrder.status === 'pending_payment') &&
          targetDbStatus === 'preparing') ||
        ((existingOrder.status === 'preparing' ||
          existingOrder.status === 'ready_for_pickup' ||
          existingOrder.status === 'shipped') &&
          targetDbStatus === 'delivered_by_vendor');

      if (!allowedTransition) {
        return res.status(400).json({
          success: false,
          error: `Cannot move order from "${existingOrder.status}" to "${targetDbStatus}".`,
        });
      }

      const effectiveNote =
        rawNote ||
        (targetDbStatus === 'preparing'
          ? 'Order confirmed! Preparing your order now.'
          : 'Order delivered — please confirm receipt to release escrow.');

      const nowIso = new Date().toISOString();
      const autoReleaseIso =
        targetDbStatus === 'delivered_by_vendor'
          ? new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()
          : null;

      const updateFields: Record<string, any> = {
        status: targetDbStatus,
        vendor_note: effectiveNote,
        updated_at: nowIso,
      };
      if (targetDbStatus === 'delivered_by_vendor') {
        updateFields.delivered_at = existingOrder.delivered_at || nowIso;
        updateFields.auto_release_at = existingOrder.auto_release_at || autoReleaseIso;
      }

      let { data: updatedOrder, error: updateErr } = await admin
        .from('orders')
        .update(updateFields)
        .eq('id', rawOrderId)
        .select('*')
        .single();

      // Retry without optional columns if SQL migrations 08/09 haven't been applied yet
      if (updateErr && /(vendor_note|delivered_at|auto_release_at)/i.test(updateErr.message || '')) {
        const retryWithoutTimer: Record<string, any> = {
          status: targetDbStatus,
          updated_at: nowIso,
        };
        if (!/vendor_note/i.test(updateErr.message || '')) {
          retryWithoutTimer.vendor_note = effectiveNote;
        }
        const retryRes = await admin
          .from('orders')
          .update(retryWithoutTimer)
          .eq('id', rawOrderId)
          .select('*')
          .single();
        updatedOrder = retryRes.data;
        updateErr = retryRes.error;
      }

      if (updateErr || !updatedOrder) {
        return res.status(400).json({
          success: false,
          error: updateErr?.message || 'Could not update order status.',
        });
      }

      const resolvedDeliveredAt =
        updatedOrder.delivered_at ||
        (targetDbStatus === 'delivered_by_vendor' ? nowIso : undefined);
      const resolvedAutoReleaseAt =
        updatedOrder.auto_release_at ||
        (targetDbStatus === 'delivered_by_vendor' ? autoReleaseIso || undefined : undefined);

      // Always record a buyer notification with reference_id = order.id so seller's message reflects on buyer's side
      await admin.from('notifications').insert({
        user_id: existingOrder.buyer_id,
        kind: 'order',
        title:
          targetDbStatus === 'preparing'
            ? `Order Confirmed #${existingOrder.order_number}`
            : `Order Delivered #${existingOrder.order_number}`,
        message: effectiveNote,
        reference_id: existingOrder.id,
      });

      return res.json({
        success: true,
        order: {
          ...updatedOrder,
          delivered_at: resolvedDeliveredAt ?? updatedOrder.delivered_at,
          auto_release_at: resolvedAutoReleaseAt ?? updatedOrder.auto_release_at,
        },
        vendorNote: effectiveNote,
        deliveredAt: resolvedDeliveredAt,
        autoReleaseAt: resolvedAutoReleaseAt,
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'Failed to process order.' });
    }
  });

  // Shared 24-hour auto-release executor (idempotent atomic status guard prevents double payouts)
  const autoReleaseExpiredOrdersInSupabase = async (options?: {
    orderId?: string;
    actorUserId?: string;
  }): Promise<any[]> => {
    const admin = getSupabaseAdmin();
    if (!admin) return [];

    const targetOrderId = options?.orderId;
    const actorUserId = options?.actorUserId;

    // 1. Prefer database-level atomic RPC if SQL migration 09_order_24h_auto_release.sql is applied
    if (!actorUserId) {
      const rpcRes = await admin.rpc('release_expired_escrow_orders', {
        p_target_order_id: targetOrderId || null,
      });
      if (!rpcRes.error && Array.isArray(rpcRes.data)) {
        return rpcRes.data;
      }
      if (
        rpcRes.error &&
        !/could not find the function|in the schema cache/i.test(rpcRes.error.message || '')
      ) {
        console.warn('release_expired_escrow_orders warning:', rpcRes.error.message);
      }
    }

    // 2. Fallback: atomic conditional transition directly via Supabase admin client
    let query = admin
      .from('orders')
      .select('*')
      .in('status', ['shipped', 'delivered_by_vendor']);
    if (targetOrderId) {
      query = query.eq('id', targetOrderId);
    }

    const { data: candidateOrders, error: fetchErr } = await query;
    if (fetchErr || !Array.isArray(candidateOrders) || candidateOrders.length === 0) {
      return [];
    }

    const nowMs = Date.now();
    const twentyFourHoursMs = 24 * 60 * 60 * 1000;
    const released: any[] = [];

    for (const candidate of candidateOrders) {
      if (
        actorUserId &&
        candidate.buyer_id !== actorUserId &&
        candidate.seller_id !== actorUserId
      ) {
        continue;
      }

      const deadlineIso = candidate.auto_release_at
        ? candidate.auto_release_at
        : new Date(
            (Date.parse(candidate.delivered_at || candidate.updated_at) || nowMs) +
              twentyFourHoursMs
          ).toISOString();
      const deadlineMs = Date.parse(deadlineIso);
      if (!Number.isFinite(deadlineMs) || nowMs < deadlineMs) {
        continue;
      }

      const totalAmount = Number(candidate.total_amount || 0);
      const platformFee = Math.round(totalAmount * 0.05 * 100) / 100;
      const sellerPayout = Math.round((totalAmount - platformFee) * 100) / 100;
      const completedAtIso = new Date().toISOString();

      // Atomic status claim: only succeeds if order is STILL delivered_by_vendor/shipped
      let claimRes = await admin
        .from('orders')
        .update({
          status: 'completed',
          platform_fee: platformFee,
          seller_payout: sellerPayout,
          vendor_note:
            candidate.vendor_note ||
            'Escrow auto-released after 24-hour delivery inspection window.',
          updated_at: completedAtIso,
        })
        .eq('id', candidate.id)
        .in('status', ['shipped', 'delivered_by_vendor'])
        .select('*')
        .maybeSingle();

      if (claimRes.error && /vendor_note/i.test(claimRes.error.message || '')) {
        claimRes = await admin
          .from('orders')
          .update({
            status: 'completed',
            platform_fee: platformFee,
            seller_payout: sellerPayout,
            updated_at: completedAtIso,
          })
          .eq('id', candidate.id)
          .in('status', ['shipped', 'delivered_by_vendor'])
          .select('*')
          .maybeSingle();
      }

      const claimedOrder = claimRes.data;
      if (claimRes.error || !claimedOrder) {
        continue;
      }

      // Credit seller wallet (95%) using optimistic concurrency guard
      for (let attempt = 0; attempt < 3; attempt++) {
        const { data: sellerProf } = await admin
          .from('profiles')
          .select('id, wallet_balance')
          .eq('id', claimedOrder.seller_id)
          .maybeSingle();
        if (!sellerProf) break;
        const nextSellerBal =
          Math.round((Number(sellerProf.wallet_balance || 0) + sellerPayout) * 100) / 100;
        const { data: updatedSeller } = await admin
          .from('profiles')
          .update({ wallet_balance: nextSellerBal, updated_at: completedAtIso })
          .eq('id', sellerProf.id)
          .eq('wallet_balance', sellerProf.wallet_balance)
          .select('id');
        if (updatedSeller && updatedSeller.length > 0) break;
      }

      // Credit platform revenue wallet (5%)
      const { data: revWallet } = await admin
        .from('platform_revenue_wallet')
        .select('id, balance, total_commissions')
        .eq('id', 1)
        .maybeSingle();
      if (revWallet) {
        await admin
          .from('platform_revenue_wallet')
          .update({
            balance: Math.round((Number(revWallet.balance || 0) + platformFee) * 100) / 100,
            total_commissions:
              Math.round((Number(revWallet.total_commissions || 0) + platformFee) * 100) / 100,
            updated_at: completedAtIso,
          })
          .eq('id', 1);
      }

      const { data: superAdminProfile } = await admin
        .from('profiles')
        .select('id')
        .eq('role', 'super_admin')
        .limit(1)
        .maybeSingle();

      const txRows: any[] = [
        {
          user_id: claimedOrder.seller_id,
          type: 'credit',
          category: 'order_payout',
          amount: sellerPayout,
          reference: `${claimedOrder.order_number}-PAYOUT`,
          status: 'success',
          metadata: {
            order_id: claimedOrder.id,
            commission_deducted: platformFee,
            auto_released: true,
          },
        },
      ];
      if (superAdminProfile?.id) {
        txRows.push({
          user_id: superAdminProfile.id,
          type: 'credit',
          category: 'platform_commission',
          amount: platformFee,
          reference: `${claimedOrder.order_number}-FEE`,
          status: 'success',
          metadata: {
            order_id: claimedOrder.id,
            rate: 0.05,
            auto_released: true,
          },
        });
      }
      await admin.from('wallet_transactions').insert(txRows);

      await admin.from('notifications').insert([
        {
          user_id: claimedOrder.seller_id,
          kind: 'wallet',
          title: `Escrow Auto-Released #${claimedOrder.order_number}`,
          message: `24h buyer inspection window ended with no issue reported. ₦${sellerPayout.toLocaleString('en-NG')} credited to your wallet.`,
          reference_id: claimedOrder.id,
        },
        {
          user_id: claimedOrder.buyer_id,
          kind: 'order',
          title: `Escrow Auto-Released #${claimedOrder.order_number}`,
          message:
            'The 24-hour inspection countdown ended with no issue reported, so escrow was automatically released to the seller.',
          reference_id: claimedOrder.id,
        },
      ]);

      released.push(claimedOrder);
    }

    return released;
  };

  // Endpoint triggered when buyer/seller client detects a 24h countdown expiry
  app.post('/api/supabase/orders/auto-release', async (req, res) => {
    try {
      const admin = getSupabaseAdmin();
      if (!admin) {
        return res.status(503).json({
          success: false,
          code: 'ADMIN_UNAVAILABLE',
          error: 'Supabase admin client not configured.',
        });
      }

      const user = await resolveSupabaseBearerUser(req);
      if (!user) {
        return res.status(401).json({ success: false, error: 'Sign in required.' });
      }

      const rawOrderId = typeof req.body?.orderId === 'string' ? req.body.orderId.trim() : '';
      const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
      if (rawOrderId && !uuidPattern.test(rawOrderId)) {
        return res.status(400).json({ success: false, error: 'Invalid Supabase order ID.' });
      }

      const releasedOrders = await autoReleaseExpiredOrdersInSupabase({
        orderId: rawOrderId || undefined,
        actorUserId: user.id,
      });

      return res.json({
        success: true,
        releasedCount: releasedOrders.length,
        releasedOrders,
      });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        error: err?.message || 'Could not auto-release expired escrow.',
      });
    }
  });

  // Server-side fallback for student paid ad submission when submit_paid_ad RPC is missing from schema cache
  app.post('/api/supabase/submit-paid-ad', financialRateLimiter, async (req, res) => {
    try {
      const admin = getSupabaseAdmin();
      if (!admin) {
        return res.status(503).json({
          success: false,
          code: 'RPC_MISSING',
          error:
            'Database function submit_paid_ad is missing in Supabase schema cache. Run supabase/07_submit_paid_ad_fix.sql in your Supabase SQL Editor.',
        });
      }

      const user = await resolveSupabaseBearerUser(req);
      if (!user) {
        return res.status(401).json({ success: false, error: 'Sign in required.' });
      }

      const rawTitle = sanitizePlainText(req.body?.title, 140);
      const rawCaption = sanitizePlainText(req.body?.caption, 1000);
      const rawMediaType = req.body?.mediaType === 'video' ? 'video' : 'image';
      const rawMediaUrl = typeof req.body?.mediaUrl === 'string' ? req.body.mediaUrl.trim() : '';
      const rawTargetLink = sanitizePlainText(req.body?.targetLink, 500);
      const durationDays = Math.round(Number(req.body?.durationDays) || 0);
      const rawIdempotencyKey =
        typeof req.body?.idempotencyKey === 'string' ? req.body.idempotencyKey.trim() : '';

      if (rawTitle.length < 3) {
        return res.status(400).json({ success: false, error: 'Ad headline must be at least 3 characters.' });
      }
      if (!Number.isFinite(durationDays) || durationDays < 1 || durationDays > 30) {
        return res.status(400).json({ success: false, error: 'Duration must be between 1 and 30 days.' });
      }
      const isTrustedMedia =
        /^https:\/\/(res\.)?cloudinary\.com\//i.test(rawMediaUrl) ||
        /^https:\/\/[a-z0-9-]+\.supabase\.co\/storage\/v1\/object\/public\//i.test(rawMediaUrl);
      if (!isTrustedMedia) {
        return res.status(400).json({
          success: false,
          error: 'Ad media URL must be a valid Cloudinary or Spring Market Storage HTTPS URL.',
        });
      }

      const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
      const validIdempotencyKey = uuidPattern.test(rawIdempotencyKey) ? rawIdempotencyKey : null;

      if (validIdempotencyKey) {
        const { data: existingAd } = await admin
          .from('ads')
          .select('*')
          .eq('advertiser_id', user.id)
          .eq('idempotency_key', validIdempotencyKey)
          .maybeSingle();
        if (existingAd) {
          return res.json({ success: true, ad: existingAd });
        }
      }

      const { data: studentProfile, error: profErr } = await admin
        .from('profiles')
        .select('id, wallet_balance, is_banned')
        .eq('id', user.id)
        .maybeSingle();

      if (profErr || !studentProfile) {
        return res.status(404).json({ success: false, error: 'Member wallet profile not found.' });
      }
      if (studentProfile.is_banned) {
        return res.status(403).json({ success: false, error: 'Account suspended.' });
      }

      const totalCost = Math.round(durationDays * 1000 * 100) / 100;
      const currentBalance = Number(studentProfile.wallet_balance || 0);
      if (currentBalance < totalCost) {
        return res.status(400).json({ success: false, error: 'Insufficient balance' });
      }

      const newBalance = Math.round((currentBalance - totalCost) * 100) / 100;
      const { data: debitedRows, error: debitErr } = await admin
        .from('profiles')
        .update({ wallet_balance: newBalance, updated_at: new Date().toISOString() })
        .eq('id', user.id)
        .eq('wallet_balance', studentProfile.wallet_balance)
        .select('id');

      if (debitErr || !debitedRows || debitedRows.length === 0) {
        return res.status(409).json({
          success: false,
          error: 'Wallet balance changed concurrently. Please retry submitting your ad.',
        });
      }

      const insertPayload: Record<string, any> = {
        advertiser_id: user.id,
        title: rawTitle.slice(0, 140),
        caption: rawCaption.slice(0, 1000),
        media_type: rawMediaType,
        media_url: rawMediaUrl,
        target_link: rawTargetLink.slice(0, 500),
        duration_days: durationDays,
        amount_paid: totalCost,
        status: 'pending_approval',
      };
      if (validIdempotencyKey) {
        insertPayload.idempotency_key = validIdempotencyKey;
      }

      let { data: insertedAd, error: adInsertErr } = await admin
        .from('ads')
        .insert(insertPayload)
        .select('*')
        .single();

      // Retry without idempotency_key if ads.idempotency_key column hasn't been added yet
      if (adInsertErr && /idempotency_key/i.test(adInsertErr.message || '') && 'idempotency_key' in insertPayload) {
        delete insertPayload.idempotency_key;
        const retryRes = await admin.from('ads').insert(insertPayload).select('*').single();
        insertedAd = retryRes.data;
        adInsertErr = retryRes.error;
      }

      if (adInsertErr || !insertedAd) {
        // Refund student wallet on insert failure
        await admin
          .from('profiles')
          .update({ wallet_balance: studentProfile.wallet_balance, updated_at: new Date().toISOString() })
          .eq('id', user.id);
        const rawErr = adInsertErr?.message || '';
        const friendlyErr = /ads_media_url_check|cloudinary/i.test(rawErr)
          ? 'Your Supabase ads table still restricts media_url to Cloudinary only. Run supabase/07_submit_paid_ad_fix.sql in your Supabase SQL Editor to allow Spring Market Storage ad uploads.'
          : rawErr || 'Could not record paid ad in database.';
        return res.status(400).json({
          success: false,
          error: friendlyErr,
        });
      }

      // Credit platform revenue wallet & ledger entries (best-effort after atomic ad creation)
      const { data: revWallet } = await admin
        .from('platform_revenue_wallet')
        .select('balance, total_ad_revenue')
        .eq('id', 1)
        .maybeSingle();
      if (revWallet) {
        await admin
          .from('platform_revenue_wallet')
          .update({
            balance: Number(revWallet.balance || 0) + totalCost,
            total_ad_revenue: Number(revWallet.total_ad_revenue || 0) + totalCost,
            updated_at: new Date().toISOString(),
          })
          .eq('id', 1);
      }

      await admin.from('wallet_transactions').insert({
        user_id: user.id,
        type: 'debit',
        category: 'ad_payment',
        amount: totalCost,
        reference: `AD-${insertedAd.id}`,
        status: 'success',
        metadata: { ad_id: insertedAd.id, duration_days: durationDays },
      });

      return res.json({ success: true, ad: insertedAd });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'Error submitting paid ad.' });
    }
  });

  // =========================================================================
  // VENDOR BANK WITHDRAWAL FLOW VIA GTCO SQUAD TRANSFER API
  // =========================================================================
  app.get('/api/wallet/banks', async (req, res) => {
    const authUser = await resolveRequestUser(req);
    if (!authUser) {
      return res.status(401).json({ success: false, error: 'Sign in required.' });
    }
    return res.json({ success: true, banks: NIGERIAN_BANKS });
  });

  app.post('/api/wallet/resolve-account', financialRateLimiter, async (req, res) => {
    try {
      const authUser = await resolveRequestUser(req);
      if (!authUser) {
        return res.status(401).json({ success: false, error: 'Sign in required.' });
      }

      const squadBaseUrl = (process.env.SQUAD_BASE_URL || 'https://api-d.squadco.com').replace(/\/+$/, '');
      const squadSecretKey = process.env.SQUAD_SECRET_KEY;
      if (!squadSecretKey || squadSecretKey === 'MY_SQUAD_SECRET_KEY') {
        return res.status(503).json({
          success: false,
          error: 'Squad payout service is not configured on the server.',
        });
      }

      const bankCode = typeof req.body?.bankCode === 'string' ? req.body.bankCode.trim() : '';
      const accountNumber =
        typeof req.body?.accountNumber === 'string' ? req.body.accountNumber.trim() : '';

      const bankOption = NIGERIAN_BANKS.find((b) => b.code === bankCode);
      if (!bankOption) {
        return res.status(400).json({ success: false, error: 'Please select a valid bank.' });
      }
      if (!isValidNubanAccountNumber(accountNumber)) {
        return res.status(400).json({
          success: false,
          error: 'Account number must be exactly 10 digits.',
        });
      }

      const lookupRes = await fetch(`${squadBaseUrl}/payout/account/lookup`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${squadSecretKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          bank_code: bankCode,
          account_number: accountNumber,
        }),
      });

      const lookupData: any = await lookupRes.json().catch(() => null);
      const resolvedName = String(
        lookupData?.data?.account_name || lookupData?.account_name || ''
      ).trim();

      if (!lookupRes.ok || !lookupData?.success || !resolvedName) {
        return res.status(lookupRes.status >= 400 ? lookupRes.status : 400).json({
          success: false,
          error:
            lookupData?.message ||
            'Could not verify this bank account number. Check bank and digits.',
        });
      }

      return res.json({
        success: true,
        accountName: resolvedName,
        accountNumber,
        bankCode: bankOption.code,
        bankName: bankOption.name,
      });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        error: err?.message || 'Error resolving bank account.',
      });
    }
  });

  app.post('/api/wallet/withdraw', financialRateLimiter, async (req, res) => {
    try {
      const admin = getSupabaseAdmin();
      if (!admin) {
        return res.status(503).json({ success: false, error: 'Supabase database not configured.' });
      }

      const user = await resolveSupabaseBearerUser(req);
      if (!user) {
        return res.status(401).json({
          success: false,
          error: 'Sign in with a verified Supabase wallet session to withdraw funds.',
        });
      }

      const squadBaseUrl = (process.env.SQUAD_BASE_URL || 'https://api-d.squadco.com').replace(/\/+$/, '');
      const squadSecretKey = process.env.SQUAD_SECRET_KEY;
      const squadMerchantId = (process.env.SQUAD_MERCHANT_ID || '').trim();
      if (
        !squadSecretKey ||
        squadSecretKey === 'MY_SQUAD_SECRET_KEY' ||
        !squadMerchantId ||
        squadMerchantId === 'MY_SQUAD_MERCHANT_ID'
      ) {
        return res.status(503).json({
          success: false,
          error:
            'Bank payouts require SQUAD_SECRET_KEY and SQUAD_MERCHANT_ID to be configured on the server.',
        });
      }

      const validation = validateVendorWithdrawalInput({
        amountNaira: req.body?.amountNaira,
        bankCode: req.body?.bankCode,
        accountNumber: req.body?.accountNumber,
        accountName: req.body?.accountName,
      });
      if (validation.ok === false) {
        return res.status(400).json({ success: false, error: validation.error });
      }

      const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
      const rawIdemKey =
        typeof req.body?.idempotencyKey === 'string' ? req.body.idempotencyKey.trim() : '';
      const idempotencyKey = uuidPattern.test(rawIdemKey) ? rawIdemKey : crypto.randomUUID();
      const transactionReference = `${squadMerchantId}_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;

      // Phase 1: Atomically lock wallet row, check balance, deduct funds, create processing row
      const { data: withdrawal, error: reqErr } = await admin.rpc('request_vendor_withdrawal', {
        p_user_id: user.id,
        p_amount: validation.amountNaira,
        p_bank_code: validation.bankCode,
        p_bank_name: validation.bankName,
        p_account_number: validation.accountNumber,
        p_account_name: validation.accountName,
        p_transaction_reference: transactionReference,
        p_idempotency_key: idempotencyKey,
      });

      if (reqErr || !withdrawal) {
        return res.status(400).json({
          success: false,
          error: reqErr?.message || 'Could not reserve funds for bank withdrawal.',
        });
      }

      // If this was an idempotent retry of an existing withdrawal, return its current settled state safely
      if (withdrawal.transaction_reference !== transactionReference) {
        return res.json({
          success: withdrawal.status === 'completed' || withdrawal.status === 'processing',
          withdrawal,
        });
      }

      // Phase 2: Execute GTCO Squad Transfer API
      let transferSucceeded = false;
      let squadTransferRef: string | null = null;
      let failureReason: string | null = null;

      try {
        const transferRes = await fetch(`${squadBaseUrl}/payout/transfer`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${squadSecretKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            transaction_reference: transactionReference,
            amount: String(nairaToKobo(validation.amountNaira)),
            bank_code: validation.bankCode,
            account_number: validation.accountNumber,
            account_name: validation.accountName,
            currency_id: 'NGN',
            remark: 'Spring Market Vendor Wallet Withdrawal',
          }),
        });

        const transferData: any = await transferRes.json().catch(() => null);
        if (transferRes.ok && transferData?.success) {
          transferSucceeded = true;
          squadTransferRef =
            String(
              transferData?.data?.transaction_reference ||
                transferData?.data?.nip_transaction_reference ||
                transactionReference
            ).trim() || transactionReference;
        } else {
          failureReason =
            transferData?.message ||
            `Squad transfer declined (${transferRes.status || 'gateway error'}).`;
        }
      } catch (networkErr: any) {
        failureReason = networkErr?.message || 'Network failure connecting to Squad Payout API.';
      }

      const { data: finalizedWithdrawal, error: finErr } = await admin.rpc(
        'finalize_vendor_withdrawal',
        {
          p_withdrawal_id: withdrawal.id,
          p_success: transferSucceeded,
          p_squad_transfer_ref: squadTransferRef,
          p_failure_reason: failureReason,
        }
      );

      if (finErr) {
        console.error('finalize_vendor_withdrawal error:', finErr.message);
      }

      const { data: freshProfile } = await admin
        .from('profiles')
        .select('wallet_balance')
        .eq('id', user.id)
        .maybeSingle();

      if (!transferSucceeded) {
        return res.status(400).json({
          success: false,
          error: `${failureReason} Your wallet has been refunded automatically.`,
          withdrawal: finalizedWithdrawal || withdrawal,
          newBalanceNaira: Number(freshProfile?.wallet_balance ?? 0),
        });
      }

      return res.json({
        success: true,
        withdrawal: finalizedWithdrawal || withdrawal,
        newBalanceNaira: Number(freshProfile?.wallet_balance ?? 0),
      });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        error: err?.message || 'Bank withdrawal request failed.',
      });
    }
  });

  // =========================================================================
  // REAL-TIME & SUPABASE-BACKED STUDENT SKILL CHAT ENDPOINTS
  // =========================================================================
  const chatRoomClients = new Map<string, Set<WebSocket>>();
  const socketJoinedRooms = new Map<WebSocket, Set<string>>();
  const socketAuthenticatedUser = new WeakMap<WebSocket, VerifiedRequestUser>();

  const subscribeSocketToRoom = (ws: WebSocket, roomId: string) => {
    const cleanRoom = roomId.trim();
    if (!cleanRoom) return;
    let roomSet = chatRoomClients.get(cleanRoom);
    if (!roomSet) {
      roomSet = new Set();
      chatRoomClients.set(cleanRoom, roomSet);
    }
    roomSet.add(ws);

    let clientRooms = socketJoinedRooms.get(ws);
    if (!clientRooms) {
      clientRooms = new Set();
      socketJoinedRooms.set(ws, clientRooms);
    }
    clientRooms.add(cleanRoom);
  };

  const broadcastChatMessage = (roomId: string, message: unknown) => {
    const subscribers = chatRoomClients.get(roomId);
    if (!subscribers || subscribers.size === 0) return;
    const payload = JSON.stringify({
      type: 'chat:message',
      roomId,
      message,
    });
    for (const client of subscribers) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(payload);
      }
    }
  };

  app.get('/api/chat/messages', async (req, res) => {
    try {
      const authUser = await resolveRequestUser(req);
      if (!authUser) {
        return res.status(401).json({ success: false, error: 'Authentication required.' });
      }
      const roomId = typeof req.query.roomId === 'string' ? req.query.roomId.trim() : '';
      if (!roomId) {
        return res.status(400).json({ success: false, error: 'roomId is required.' });
      }
      if (!userMatchesRoomParticipant(roomId, authUser)) {
        return res.status(403).json({ success: false, error: 'Not a participant in this chat room.' });
      }
      const messages = await getChatRoomMessages(roomId);
      return res.json({ success: true, roomId, messages });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'Failed to load messages.' });
    }
  });

  app.get('/api/chat/threads', async (req, res) => {
    try {
      const authUser = await resolveRequestUser(req);
      if (!authUser) {
        return res.status(401).json({ success: false, error: 'Authentication required.' });
      }
      const keysToQuery = new Set<string>();
      if (authUser.email) keysToQuery.add(normalizeParticipantKey(authUser.email));
      if (authUser.id) keysToQuery.add(normalizeParticipantKey(authUser.id));

      const merged = new Map<string, Awaited<ReturnType<typeof getParticipantChatThreads>>[number]>();
      for (const k of keysToQuery) {
        const list = await getParticipantChatThreads(k);
        for (const thread of list) {
          if (!merged.has(thread.roomId)) {
            merged.set(thread.roomId, thread);
          }
        }
      }

      const threads = Array.from(merged.values()).sort(
        (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
      );
      return res.json({ success: true, threads });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'Failed to load threads.' });
    }
  });

  app.post('/api/chat/messages', async (req, res) => {
    try {
      const authUser = await resolveRequestUser(req);
      if (!authUser) {
        return res.status(401).json({ success: false, error: 'Authentication required.' });
      }

      const {
        roomId,
        clientMessageId,
        listingId,
        listingTitle,
        senderAvatarUrl,
        recipientKey,
        recipientName,
        recipientUuid,
        messageType,
        offerId,
        offer,
        text,
      } = req.body || {};

      const cleanRoom = typeof roomId === 'string' ? roomId.trim() : '';
      const cleanText = typeof text === 'string' ? sanitizeChatText(text) : '';
      if (!cleanRoom || (!cleanText && messageType !== 'offer')) {
        return res
          .status(400)
          .json({ success: false, error: 'Room and message text are required.' });
      }

      if (!userMatchesRoomParticipant(cleanRoom, authUser)) {
        return res.status(403).json({ success: false, error: 'Not a participant in this chat room.' });
      }

      const parsedRoom = parseSkillRoomParticipants(cleanRoom);
      const effectiveSenderKey = normalizeParticipantKey(authUser.email || authUser.id);
      const otherParticipant =
        parsedRoom?.participants.find((p) => p !== effectiveSenderKey) ||
        (typeof recipientKey === 'string' ? normalizeParticipantKey(recipientKey) : '');
      const effectiveSenderName = authUser.fullName || 'Wordspring Member';

      if (!effectiveSenderKey || !otherParticipant) {
        return res
          .status(400)
          .json({ success: false, error: 'Sender and recipient identities are required.' });
      }

      const { message, isDuplicate } = await saveChatMessage({
        roomId: cleanRoom,
        clientMessageId: typeof clientMessageId === 'string' ? clientMessageId : undefined,
        listingId: typeof listingId === 'string' ? listingId : parsedRoom?.listingId || 'skill',
        listingTitle: typeof listingTitle === 'string' ? listingTitle : 'Wordspring Skill',
        senderUserId: authUser.source === 'supabase' ? authUser.id : undefined,
        senderKey: effectiveSenderKey,
        senderName: effectiveSenderName,
        senderAvatarUrl:
          (typeof senderAvatarUrl === 'string' && senderAvatarUrl.trim()) ||
          authUser.avatarUrl ||
          undefined,
        recipientKey: otherParticipant,
        recipientName:
          typeof recipientName === 'string' && recipientName.trim()
            ? recipientName.trim()
            : 'Skill Provider',
        messageType: messageType === 'offer' ? 'offer' : 'text',
        offerId: typeof offerId === 'string' ? offerId : undefined,
        offer: offer && typeof offer === 'object' ? offer : undefined,
        text: cleanText || 'Booking Offer Sent',
      });

      if (!isDuplicate) {
        broadcastChatMessage(cleanRoom, message);

        const admin = getSupabaseAdmin();
        const uuidPattern =
          /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
        if (
          admin &&
          typeof recipientUuid === 'string' &&
          uuidPattern.test(recipientUuid.trim()) &&
          authUser.id !== recipientUuid.trim()
        ) {
          void admin.from('notifications').insert({
            user_id: recipientUuid.trim(),
            kind: 'skill_booking',
            title:
              messageType === 'offer'
                ? `New Booking Offer from ${effectiveSenderName}`
                : `Skill Chat from ${effectiveSenderName}`,
            message: `${message.listingTitle}: ${(cleanText || 'Booking Offer').slice(0, 140)}`,
            reference_id: message.listingId,
          });
        }
      }

      return res.json({ success: true, message, duplicate: isDuplicate });
    } catch (err: any) {
      return res
        .status(500)
        .json({ success: false, error: err?.message || 'Failed to send chat message.' });
    }
  });

  app.post('/api/chat/offers/status', async (req, res) => {
    try {
      const authUser = await resolveRequestUser(req);
      if (!authUser) {
        return res.status(401).json({ success: false, error: 'Authentication required.' });
      }
      const { roomId, offerId, status, orderId } = req.body || {};
      if (
        typeof roomId !== 'string' ||
        !roomId.trim() ||
        typeof offerId !== 'string' ||
        !offerId.trim() ||
        !['pending', 'accepted', 'declined', 'cancelled', 'expired'].includes(status)
      ) {
        return res.status(400).json({ success: false, error: 'Invalid offer status payload.' });
      }
      if (!userMatchesRoomParticipant(roomId, authUser)) {
        return res.status(403).json({ success: false, error: 'Not authorized for this chat room.' });
      }
      const updated = await updateChatOfferStatus(roomId, offerId, status, orderId ?? null);
      if (updated) {
        broadcastChatMessage(roomId.trim(), updated);
      }
      return res.json({ success: true, message: updated });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'Offer update failed.' });
    }
  });

  // PWA Web Push VAPID Public Key & Subscription registration
  const ephemeralVapidEcdh = crypto.createECDH('prime256v1');
  ephemeralVapidEcdh.generateKeys();
  const fallbackVapidPublicKey = ephemeralVapidEcdh
    .getPublicKey(undefined, 'uncompressed')
    .toString('base64url');
  const pwaPushSubscriptions = new Map<
    string,
    {
      userId: string;
      endpoint: string;
      keys: { p256dh: string; auth: string };
      updatedAt: string;
    }
  >();

  app.get('/api/pwa/vapid-public-key', (_req, res) => {
    const configuredKey = (process.env.VAPID_PUBLIC_KEY || '').trim();
    return res.json({
      success: true,
      configured: Boolean(configuredKey),
      publicKey: configuredKey || fallbackVapidPublicKey,
    });
  });

  app.post('/api/pwa/push/subscribe', async (req, res) => {
    try {
      const authUser = await resolveRequestUser(req);
      if (!authUser) {
        return res.status(401).json({ success: false, error: 'Authentication required.' });
      }
      const sub = req.body?.subscription || req.body;
      const endpoint = typeof sub?.endpoint === 'string' ? sub.endpoint.trim() : '';
      const p256dh = typeof sub?.keys?.p256dh === 'string' ? sub.keys.p256dh.trim() : '';
      const auth = typeof sub?.keys?.auth === 'string' ? sub.keys.auth.trim() : '';
      if (!/^https:\/\/.+/i.test(endpoint) || !p256dh || !auth) {
        return res.status(400).json({ success: false, error: 'Invalid Web Push subscription.' });
      }
      pwaPushSubscriptions.set(`${authUser.id}:${endpoint}`, {
        userId: authUser.id,
        endpoint,
        keys: { p256dh, auth },
        updatedAt: new Date().toISOString(),
      });
      return res.json({ success: true, subscribed: true });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'Push subscription failed.' });
    }
  });

  // Account deletion endpoint (with active escrow & wallet balance safety guards)
  const handleDeleteAccount = async (req: express.Request, res: express.Response) => {
    try {
      let authUser = await resolveRequestUser(req);
      if (!authUser) {
        const cookieToken = typeof req.cookies?.access_token === 'string' ? req.cookies.access_token : '';
        const authHeader = req.header('authorization') || '';
        const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
        const rawToken = bearerToken || cookieToken;
        if (rawToken) {
          try {
            const payload = verifyAccessToken(rawToken);
            if (!payload.is_guest) {
              authUser = {
                id: String(payload.sub),
                email: payload.email.toLowerCase(),
                fullName: payload.email.split('@')[0] || 'Member',
                source: 'supabase',
              };
            }
          } catch {
            // Invalid token
          }
        }
      }

      if (!authUser || !authUser.email) {
        return res.status(401).json({
          success: false,
          error: 'Please sign in before deleting your account.',
        });
      }

      const normalizedEmail = authUser.email.trim().toLowerCase();
      if (normalizedEmail === getSuperAdminEmail()) {
        return res.status(403).json({
          success: false,
          error: 'The reserved Market Admin account cannot be deleted from profile settings.',
        });
      }

      let deletionMode: 'deleted' | 'anonymized' = 'deleted';
      const admin = getSupabaseAdmin();

      if (admin) {
        const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
        let sbUserId = uuidRegex.test(authUser.id) ? authUser.id : '';

        if (!sbUserId) {
          const { data: matchedProfile } = await admin
            .from('profiles')
            .select('id')
            .eq('email', normalizedEmail)
            .maybeSingle();
          if (matchedProfile?.id) {
            sbUserId = matchedProfile.id;
          }
        }

        if (sbUserId) {
          const { data: profileRow } = await admin
            .from('profiles')
            .select('id, role, wallet_balance')
            .eq('id', sbUserId)
            .maybeSingle();

          if (profileRow?.role === 'super_admin') {
            return res.status(403).json({
              success: false,
              error: 'The reserved Market Admin account cannot be deleted from profile settings.',
            });
          }

          const walletBal = Number(profileRow?.wallet_balance ?? 0);
          if (walletBal > 0) {
            return res.status(409).json({
              success: false,
              error: `Please withdraw your ₦${walletBal.toLocaleString()} wallet balance before deleting your account.`,
            });
          }

          const { data: activeOrders } = await admin
            .from('orders')
            .select('id')
            .or(`buyer_id.eq.${sbUserId},seller_id.eq.${sbUserId}`)
            .in('status', ['paid', 'preparing', 'shipped', 'delivered_by_vendor', 'disputed'])
            .limit(1);

          if (Array.isArray(activeOrders) && activeOrders.length > 0) {
            return res.status(409).json({
              success: false,
              error: 'You have an active order in escrow. Complete or resolve active orders before deleting your account.',
            });
          }

          // Clean up user-owned content & notifications
          await Promise.allSettled([
            admin.from('notifications').delete().eq('user_id', sbUserId),
            admin.from('video_likes').delete().eq('user_id', sbUserId),
            admin.from('video_comments').delete().eq('user_id', sbUserId),
            admin.from('videos').delete().eq('uploader_id', sbUserId),
            admin.from('ads').delete().eq('advertiser_id', sbUserId),
            admin.from('products').delete().eq('seller_id', sbUserId),
            admin.from('skills').delete().eq('provider_id', sbUserId),
          ]);

          const deleteRes = await admin.auth.admin.deleteUser(sbUserId);
          if (deleteRes.error) {
            // Historical completed ledger/orders may restrict hard delete; permanently anonymize & lock
            deletionMode = 'anonymized';
            const deletedEmail = `deleted_${sbUserId.replace(/[^a-z0-9]/gi, '').slice(0, 16)}@deleted.local`;
            await Promise.allSettled([
              admin
                .from('profiles')
                .update({
                  full_name: 'Deleted Member',
                  email: deletedEmail,
                  avatar_url: null,
                  avatar_public_id: null,
                  is_banned: true,
                  updated_at: new Date().toISOString(),
                })
                .eq('id', sbUserId),
              admin.auth.admin.updateUserById(sbUserId, {
                email: deletedEmail,
                ban_duration: '876000h',
                user_metadata: {},
              }),
            ]);
          }
        }
      }

      if (isDatabaseConfigured) {
        try {
          await db.delete(users).where(eq(users.email, normalizedEmail));
        } catch {
          deletionMode = 'anonymized';
          await db
            .update(users)
            .set({
              fullName: 'Deleted Member',
              isActive: false,
              avatarUrl: null,
              avatarPublicId: null,
              updatedAt: new Date(),
            })
            .where(eq(users.email, normalizedEmail));
        }
      }

      for (const subKey of pwaPushSubscriptions.keys()) {
        if (subKey.startsWith(`${authUser.id}:`)) {
          pwaPushSubscriptions.delete(subKey);
        }
      }

      res.clearCookie('access_token', { path: '/' });
      res.clearCookie('refresh_token', { path: '/api/auth' });

      return res.json({
        success: true,
        deleted: true,
        mode: deletionMode,
      });
    } catch (err: any) {
      console.error('Delete account error:', err?.message || err);
      return res.status(500).json({
        success: false,
        error: err?.message || 'Could not delete account. Please try again.',
      });
    }
  };

  app.delete('/api/account', handleDeleteAccount);
  app.post('/api/account/delete', handleDeleteAccount);

  // Health check
  app.get('/api/health', (req, res) => {
    res.json({ status: 'ok', app: 'Spring Market', supabaseConfigured: isSupabaseAdminConfigured() });
  });

  const httpServer = http.createServer(app);

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        ws: {
          server: httpServer,
          path: '/__vite_hmr',
        },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use('/api/*', (_req, res) => {
      res.status(404).json({ success: false, error: 'API endpoint not found.' });
    });
    // Serve static files in production (never cache sw.js or manifest.json so PWA updates arrive immediately)
    app.use(
      express.static(distDir, {
        maxAge: '1h',
        setHeaders: (res, filePath) => {
          if (
            filePath.endsWith(`${path.sep}sw.js`) ||
            filePath.endsWith(`${path.sep}manifest.json`) ||
            filePath.endsWith(`${path.sep}index.html`)
          ) {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          }
        },
      })
    );
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  const chatWss = new WebSocketServer({ noServer: true });

  httpServer.on('upgrade', (request, socket, head) => {
    void (async () => {
      try {
        const reqUrl = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
        if (reqUrl.pathname !== '/ws/chat') {
          return;
        }
        const rawAuth = request.headers.authorization || '';
        const headerBearer = rawAuth.startsWith('Bearer ') ? rawAuth.slice(7).trim() : '';
        const queryToken = reqUrl.searchParams.get('token') || '';
        const token = headerBearer || queryToken;
        const verifiedUser = token ? await resolveTokenIdentity(token) : null;
        if (!verifiedUser) {
          socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
          socket.destroy();
          return;
        }
        chatWss.handleUpgrade(request, socket, head, (ws) => {
          socketAuthenticatedUser.set(ws, verifiedUser);
          chatWss.emit('connection', ws, request);
        });
      } catch {
        socket.destroy();
      }
    })();
  });

  chatWss.on('connection', (ws) => {
    const wsUser = socketAuthenticatedUser.get(ws);
    if (!wsUser) {
      ws.close(1008, 'Unauthorized');
      return;
    }

    ws.on('message', (raw) => {
      void (async () => {
        try {
          const parsed = JSON.parse(raw.toString('utf8'));
          if (parsed?.type === 'chat:join' && typeof parsed.roomId === 'string') {
            const roomId = parsed.roomId.trim();
            if (!userMatchesRoomParticipant(roomId, wsUser)) {
              ws.send(JSON.stringify({ type: 'chat:error', error: 'Forbidden room access' }));
              return;
            }
            subscribeSocketToRoom(ws, roomId);
            const messages = await getChatRoomMessages(roomId);
            ws.send(
              JSON.stringify({
                type: 'chat:history',
                roomId,
                messages,
              })
            );
          } else if (parsed?.type === 'chat:send' && typeof parsed.roomId === 'string') {
            const roomId = parsed.roomId.trim();
            if (!userMatchesRoomParticipant(roomId, wsUser)) {
              return;
            }
            const text = typeof parsed.text === 'string' ? sanitizeChatText(parsed.text) : '';
            if (!text) return;

            const parsedRoom = parseSkillRoomParticipants(roomId);
            const effectiveSenderKey = normalizeParticipantKey(wsUser.email || wsUser.id);
            const otherParticipant =
              parsedRoom?.participants.find((p) => p !== effectiveSenderKey) ||
              (typeof parsed.recipientKey === 'string'
                ? normalizeParticipantKey(parsed.recipientKey)
                : '');
            if (!otherParticipant) return;

            const { message, isDuplicate } = await saveChatMessage({
              roomId,
              clientMessageId:
                typeof parsed.clientMessageId === 'string' ? parsed.clientMessageId : undefined,
              listingId:
                typeof parsed.listingId === 'string'
                  ? parsed.listingId
                  : parsedRoom?.listingId || 'skill',
              listingTitle:
                typeof parsed.listingTitle === 'string' ? parsed.listingTitle : 'Wordspring Skill',
              senderUserId: wsUser.source === 'supabase' ? wsUser.id : undefined,
              senderKey: effectiveSenderKey,
              senderName: wsUser.fullName || 'Wordspring Member',
              senderAvatarUrl:
                (typeof parsed.senderAvatarUrl === 'string' && parsed.senderAvatarUrl) ||
                wsUser.avatarUrl,
              recipientKey: otherParticipant,
              recipientName:
                typeof parsed.recipientName === 'string' ? parsed.recipientName : 'Skill Provider',
              text,
            });
            if (!isDuplicate) {
              broadcastChatMessage(roomId, message);
            }
          }
        } catch {
          // Ignore malformed WebSocket frames
        }
      })();
    });

    ws.on('close', () => {
      const rooms = socketJoinedRooms.get(ws);
      if (rooms) {
        for (const roomId of rooms) {
          const set = chatRoomClients.get(roomId);
          if (set) {
            set.delete(ws);
            if (set.size === 0) chatRoomClients.delete(roomId);
          }
        }
        socketJoinedRooms.delete(ws);
      }
    });
  });

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Spring Market server running on http://0.0.0.0:${PORT}`);
  });

  if (isSupabaseAdminConfigured()) {
    const runSweep = () => {
      void autoReleaseExpiredOrdersInSupabase().catch(() => {});
    };
    const initialTimer = setTimeout(runSweep, 5000);
    initialTimer.unref();
    const sweepTimer = setInterval(runSweep, 60 * 1000);
    sweepTimer.unref();
  }
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
