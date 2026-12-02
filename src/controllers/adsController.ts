import crypto from 'crypto';
import { Response } from 'express';
import { and, desc, eq, gte, inArray, lte } from 'drizzle-orm';
import { db, isDatabaseConfigured } from '../db/index.ts';
import {
  advertisements,
  notifications,
  platformRevenue,
  platformRevenueWallet,
  products,
  users,
  walletTransactions,
  wallets,
} from '../db/schema.ts';
import { AuthRequest } from '../middleware/security.ts';
import { ensureSuperAdminAccount } from '../security/superAdminBootstrap.ts';
import { signCloudinaryParams } from '../security/crypto.ts';
import {
  isValidMediaUrl,
  validateAdvertisementPayload,
  validateMediaSignUploadPayload,
} from '../security/validation.ts';
import { koboToNaira } from '../utils/marketplace.js';

class AdsHttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/**
 * POST /api/media/sign-upload
 * Phone File Upload Security: Never accept raw files on our server.
 * Validates MIME type & max file size strictly before returning a signed Cloudinary upload signature.
 */
export async function signMediaUpload(req: AuthRequest, res: Response) {
  try {
    const validation = validateMediaSignUploadPayload(req.body);
    if (!validation.valid || !validation.data) {
      return res.status(400).json({ success: false, error: validation.error });
    }

    const d = validation.data;
    const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
    const apiKey = process.env.CLOUDINARY_API_KEY;
    const apiSecret = process.env.CLOUDINARY_API_SECRET;

    if (!cloudName || !apiKey || !apiSecret) {
      return res.status(503).json({
        success: false,
        error: 'Cloudinary upload credentials are not configured on the server.',
      });
    }

    const timestamp = Math.floor(Date.now() / 1000);
    const folder = `gozie-poly/${d.purpose}/u_${req.authUser!.id}`;

    const signature = signCloudinaryParams(
      {
        allowed_formats: d.allowedFormats,
        folder,
        max_file_size: d.maxFileSizeBytes,
        timestamp,
      },
      apiSecret
    );

    return res.json({
      success: true,
      uploadUrl: `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/${d.resourceType}/upload`,
      cloudName,
      apiKey,
      timestamp,
      signature,
      folder,
      resourceType: d.resourceType,
      purpose: d.purpose,
      mimeType: d.mimeType,
      allowedFormats: d.allowedFormats.split(','),
      maxFileSizeBytes: d.maxFileSizeBytes,
    });
  } catch (err) {
    console.error('Sign media upload error:', err);
    return res.status(500).json({ success: false, error: 'Failed to generate upload signature.' });
  }
}

/**
 * GET /api/media/upload-signature?resourceType=image|video
 * Generates short-lived Cloudinary upload signature for images or videos
 * (dispute evidence, student ads, and school news media).
 */
export async function getMediaUploadSignature(req: AuthRequest, res: Response) {
  try {
    const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
    const apiKey = process.env.CLOUDINARY_API_KEY;
    const apiSecret = process.env.CLOUDINARY_API_SECRET;

    if (!cloudName || !apiKey || !apiSecret) {
      return res.status(503).json({
        success: false,
        error: 'Cloudinary upload credentials are not configured on the server.',
      });
    }

    const resourceType = req.query.resourceType === 'video' ? 'video' : 'image';
    const timestamp = Math.floor(Date.now() / 1000);
    const folder = `gozie-poly/media/u_${req.authUser!.id}`;
    const allowedFormats = resourceType === 'video' ? 'mp4,mov,webm' : 'jpg,jpeg,png,webp';
    const maxFileSizeBytes = resourceType === 'video' ? 52_428_800 : 10_485_760;

    const signature = signCloudinaryParams(
      {
        allowed_formats: allowedFormats,
        folder,
        max_file_size: maxFileSizeBytes,
        timestamp,
      },
      apiSecret
    );

    return res.json({
      success: true,
      uploadUrl: `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/${resourceType}/upload`,
      cloudName,
      apiKey,
      timestamp,
      signature,
      folder,
      resourceType,
      allowedFormats: allowedFormats.split(','),
      maxFileSizeBytes,
    });
  } catch (err) {
    console.error('Media signature error:', err);
    return res.status(500).json({ success: false, error: 'Failed to generate upload signature.' });
  }
}

/**
 * GET /api/ads
 * Displays active campus advertisements ONLY where:
 *   status === 'approved' AND NOW() BETWEEN starts_at AND ends_at.
 */
export async function listActiveAds(_req: AuthRequest, res: Response) {
  if (!isDatabaseConfigured) {
    return res.json({ success: true, ads: [] });
  }
  try {
    const now = new Date();
    const rows = await db
      .select()
      .from(advertisements)
      .where(
        and(
          eq(advertisements.status, 'approved'),
          lte(advertisements.startsAt, now),
          gte(advertisements.endsAt, now)
        )
      )
      .orderBy(desc(advertisements.createdAt))
      .limit(40);

    const advertiserIds = Array.from(new Set(rows.map((r) => r.advertiserId)));
    const advertisers =
      advertiserIds.length > 0
        ? await db
            .select({
              id: users.id,
              fullName: users.fullName,
              department: users.department,
              level: users.level,
            })
            .from(users)
            .where(inArray(users.id, advertiserIds))
        : [];
    const advertiserMap = new Map(advertisers.map((u) => [u.id, u]));

    return res.json({
      success: true,
      ads: rows.map((a) => {
        const adv = advertiserMap.get(a.advertiserId);
        return {
          ...a,
          amountNaira: koboToNaira(a.amountKobo),
          advertiserName: adv?.fullName || 'Wordspring Vendor',
          advertiserDepartment: adv?.department
            ? `${adv.department}${adv.level ? ` ${adv.level}` : ''}`
            : 'Wordspring Member',
        };
      }),
    });
  } catch (err) {
    console.error('List active ads error:', err);
    return res.status(500).json({ success: false, error: 'Failed to load community updates.' });
  }
}

/**
 * GET /api/ads/mine
 * Lists the authenticated student's own ads & payments to Supa Admin.
 */
export async function listMyAds(req: AuthRequest, res: Response) {
  try {
    const rows = await db
      .select()
      .from(advertisements)
      .where(eq(advertisements.advertiserId, req.authUser!.id))
      .orderBy(desc(advertisements.createdAt))
      .limit(40);

    return res.json({
      success: true,
      ads: rows.map((a) => ({
        ...a,
        amountNaira: koboToNaira(a.amountKobo),
      })),
    });
  } catch (err) {
    console.error('List my ads error:', err);
    return res.status(500).json({ success: false, error: 'Failed to load your advertisements.' });
  }
}

/**
 * POST /api/ads
 * Student pays Supa Admin from their Campus Wallet using backend-calculated duration pricing.
 * Security & Business Rules:
 *  - Ad fee is computed strictly on the backend from `duration_days` (never trusts client price).
 *  - Deducts from student wallet (`FOR UPDATE`) and credits 100% into `platform_revenue_wallet` + Supa Admin wallet.
 *  - Sets initial status strictly to `pending_approval` (does NOT display publicly or boost product until Super Admin approves).
 */
export async function createStudentAdvertisement(req: AuthRequest, res: Response) {
  try {
    const student = req.authUser!;
    const validation = validateAdvertisementPayload(req.body);

    if (!validation.valid || !validation.data) {
      return res.status(400).json({ success: false, error: validation.error });
    }

    const d = validation.data;
    if (d.mediaUrl && !isValidMediaUrl(d.mediaUrl)) {
      return res.status(400).json({ success: false, error: 'Invalid media attachment URL.' });
    }

    const supaAccount = await ensureSuperAdminAccount();
    const reference = `AD-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

    const outcome = await db.transaction(async (tx) => {
      // 1. Verify product ownership if boosting a DB product (do NOT activate boost until Super Admin approves)
      let promotedProductTitle: string | null = null;
      if (d.productId) {
        const [prod] = await tx
          .select()
          .from(products)
          .where(eq(products.id, d.productId))
          .for('update')
          .limit(1);

        if (!prod || !prod.isActive) {
          throw new AdsHttpError(404, 'Selected product was not found.');
        } else if (prod.sellerId !== student.id && student.role !== 'super_admin') {
          throw new AdsHttpError(403, 'You can only boost your own product listings.');
        }

        promotedProductTitle = prod.title;
      }

      // 2. Lock student wallet FOR UPDATE & verify sufficient balance
      const [studentWallet] = await tx
        .select()
        .from(wallets)
        .where(eq(wallets.userId, student.id))
        .for('update')
        .limit(1);

      if (!studentWallet) {
        throw new AdsHttpError(404, 'Member wallet not found.');
      } else if (studentWallet.balanceKobo < d.amountKobo) {
        throw new AdsHttpError(
          400,
          `Insufficient Wallet Balance. Need ₦${d.amountNaira.toLocaleString('en-NG')} to complete this payment.`
        );
      }

      // 3. Lock Supa Admin wallet & dedicated platform_revenue_wallet FOR UPDATE
      const [supaWallet] = await tx
        .select()
        .from(wallets)
        .where(eq(wallets.userId, supaAccount.user.id))
        .for('update')
        .limit(1);

      const [revWallet] = await tx
        .select()
        .from(platformRevenueWallet)
        .where(eq(platformRevenueWallet.ownerId, supaAccount.user.id))
        .for('update')
        .limit(1);

      if (!supaWallet || !revWallet) {
        throw new AdsHttpError(500, 'Platform revenue wallet unavailable.');
      }

      // 4. Atomic wallet transfer: Student -> platform_revenue_wallet + Supa Admin wallet (100%)
      await tx
        .update(wallets)
        .set({
          balanceKobo: studentWallet.balanceKobo - d.amountKobo,
          updatedAt: new Date(),
        })
        .where(eq(wallets.id, studentWallet.id));

      await tx
        .update(wallets)
        .set({
          balanceKobo: supaWallet.balanceKobo + d.amountKobo,
          updatedAt: new Date(),
        })
        .where(eq(wallets.id, supaWallet.id));

      await tx
        .update(platformRevenueWallet)
        .set({
          balanceKobo: revWallet.balanceKobo + d.amountKobo,
          totalAdRevenueKobo: revWallet.totalAdRevenueKobo + d.amountKobo,
          updatedAt: new Date(),
        })
        .where(eq(platformRevenueWallet.id, revWallet.id));

      const labelMap = {
        first_list: 'First-List Market Boost',
        media_ad: 'Spring Market Image/Video Ad',
        admin_payment: 'Direct Payment to Market Admin',
      } as const;

      // 5. Immutable wallet ledger entries
      await tx.insert(walletTransactions).values([
        {
          walletId: studentWallet.id,
          userId: student.id,
          type: 'debit',
          amountKobo: d.amountKobo,
          reference: `${reference}-STU`,
          status: 'success',
          provider: 'internal',
          description: `${labelMap[d.adType]} (${d.durationDays}d): ${d.title}`,
          metadata: { adType: d.adType, productId: d.productId, durationDays: d.durationDays },
        },
        {
          walletId: supaWallet.id,
          userId: supaAccount.user.id,
          type: 'credit',
          amountKobo: d.amountKobo,
          reference: `${reference}-ADM`,
          status: 'success',
          provider: 'internal',
          description: `Received ${labelMap[d.adType]} from ${student.fullName} (${d.durationDays}d): ${d.title}`,
          metadata: {
            advertiserId: student.id,
            adType: d.adType,
            productId: d.productId,
            durationDays: d.durationDays,
          },
        },
      ]);

      // 6. Save advertisement strictly in `pending_approval` status awaiting Super Admin review
      const [adRow] = await tx
        .insert(advertisements)
        .values({
          advertiserId: student.id,
          productId: d.productId,
          adType: d.adType,
          title: d.title,
          description: d.description,
          mediaUrl: d.mediaUrl,
          mediaType: d.mediaType,
          targetProductOrLink: d.targetProductOrLink,
          durationDays: d.durationDays,
          amountKobo: d.amountKobo,
          paymentMethod: 'wallet',
          paymentReference: reference,
          status: 'pending_approval',
          startsAt: new Date(),
          endsAt: null,
        })
        .returning();

      // 7. Record in Supa Admin platform_revenue ledger
      await tx.insert(platformRevenue).values({
        sourceType: d.adType === 'admin_payment' ? 'admin_payment' : 'advertisement',
        amountKobo: d.amountKobo,
        reference,
        payerUserId: student.id,
        recipientAdminId: supaAccount.user.id,
        description: `${labelMap[d.adType]} (${d.durationDays}d — ${d.title})${promotedProductTitle ? ` — Product: ${promotedProductTitle}` : ''}`,
        metadata: {
          advertisementId: adRow.id,
          adType: d.adType,
          durationDays: d.durationDays,
          productId: d.productId,
          targetProductOrLink: d.targetProductOrLink,
          mediaUrl: d.mediaUrl,
          mediaType: d.mediaType,
        },
      });

      // 8. Notify Supa Admin (for moderation) & Student (pending approval confirmation)
      await tx.insert(notifications).values([
        {
          userId: supaAccount.user.id,
          kind: 'ad',
          title: `New Ad Pending Approval (₦${d.amountNaira.toLocaleString('en-NG')})`,
          message: `${student.fullName} submitted "${d.title}" (${d.durationDays} day(s)). Approve or reject in /bobo.`,
          referenceId: reference,
        },
        {
          userId: student.id,
          kind: 'ad',
          title: `${labelMap[d.adType]} Submitted (Pending Approval)`,
          message: `₦${d.amountNaira.toLocaleString('en-NG')} paid for "${d.title}" (${d.durationDays}d). Market Admin will review shortly; rejected ads are refunded 100%.`,
          referenceId: reference,
        },
      ]);

      return {
        ad: { ...adRow, amountNaira: koboToNaira(adRow.amountKobo) },
        newBalanceNaira: koboToNaira(studentWallet.balanceKobo - d.amountKobo),
      };
    });

    return res.status(201).json({ success: true, ...outcome });
  } catch (err) {
    if (err instanceof AdsHttpError) {
      return res.status(err.status).json({ success: false, error: err.message });
    }
    console.error('Create ad error:', err);
    return res.status(500).json({ success: false, error: 'Failed to process advertisement payment.' });
  }
}
