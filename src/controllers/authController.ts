import crypto from 'crypto';
import { CookieOptions, Request, Response } from 'express';
import { eq } from 'drizzle-orm';
import { OAuth2Client } from 'google-auth-library';
import firebaseConfig from '../../firebase-applet-config.json';
import { db, isDatabaseConfigured } from '../db/index.ts';
import { refreshTokens, tokenBlacklist, users, wallets } from '../db/schema.ts';
import { adminAuth } from '../lib/firebase-admin.ts';
import { AuthRequest } from '../middleware/security.ts';
import {
  getSchoolAdminEmail,
  getSuperAdminEmail,
  getSuperAdminPassword,
  isSuperAdminRole,
  resolveRoleForVerifiedEmail,
  verifySchoolAdminCredentials,
  verifySuperAdminCredentials,
} from '../security/adminPolicy.ts';
import {
  ensureSchoolAdminAccount,
  ensureSuperAdminAccount,
} from '../security/superAdminBootstrap.ts';
import {
  getPreviewAdminUserById,
  getPreviewSuperAdminUser,
  isPreviewSuperAdminClaimed,
  registerPreviewMember,
  revokedPreviewTokenJtis,
  updatePreviewUserAvatar,
  upsertPreviewGoogleUser,
  verifyPreviewPasswordLoginAsync,
} from '../security/previewAdminStore.ts';
import {
  hashOpaqueToken,
  hashPassword,
  issueTokenPair,
  signCloudinaryParams,
  verifyAccessToken,
  verifyPassword,
  verifyRefreshToken,
} from '../security/crypto.ts';
import {
  hasForbiddenRoleElevation,
  sanitizePlainText,
  validateCloudinaryAvatarPayload,
} from '../security/validation.ts';

const googleClient = new OAuth2Client(
  process.env.GOOGLE_OAUTH_CLIENT_ID || firebaseConfig.oAuthClientId || undefined
);

const isProd = process.env.NODE_ENV === 'production';

type ExtendedCookieOptions = CookieOptions & {
  partitioned?: boolean;
};

function isHttpsRequest(req: Request): boolean {
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  return Boolean(req.secure || forwardedProto === 'https' || isProd);
}

function getBaseCookieOptions(req: Request, pathValue: string, maxAge?: number): ExtendedCookieOptions {
  const https = isHttpsRequest(req);
  return {
    httpOnly: true,
    secure: https,
    sameSite: https ? 'none' : 'lax',
    ...(https ? { partitioned: true } : {}),
    path: pathValue,
    ...(typeof maxAge === 'number' ? { maxAge } : {}),
  };
}

function setAuthCookies(req: Request, res: Response, accessToken: string, refreshToken: string) {
  res.cookie('access_token', accessToken, getBaseCookieOptions(req, '/', 15 * 60 * 1000));
  res.cookie(
    'refresh_token',
    refreshToken,
    getBaseCookieOptions(req, '/api/auth', 7 * 24 * 60 * 60 * 1000)
  );
}

function clearAuthCookies(req: Request, res: Response) {
  res.clearCookie('access_token', getBaseCookieOptions(req, '/'));
  res.clearCookie('refresh_token', getBaseCookieOptions(req, '/api/auth'));
}

function verifyCookieMutationOrigin(req: Request): boolean {
  const authHeader = req.headers.authorization || '';
  if (/^Bearer\s+\S+/i.test(authHeader)) {
    return true;
  }

  const originHeader = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
  const refererHeader = typeof req.headers.referer === 'string' ? req.headers.referer.trim() : '';
  const expectedHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
    .split(',')[0]
    .trim()
    .toLowerCase();

  if (originHeader) {
    try {
      const originHost = new URL(originHeader).host.toLowerCase();
      return Boolean(expectedHost && originHost === expectedHost);
    } catch {
      return false;
    }
  }

  if (refererHeader) {
    try {
      const refHost = new URL(refererHeader).host.toLowerCase();
      return Boolean(expectedHost && refHost === expectedHost);
    } catch {
      return false;
    }
  }

  return Boolean(req.headers['x-requested-with']);
}

function sanitizeUserOutput(user: typeof users.$inferSelect) {
  return {
    id: user.id,
    uid: user.uid,
    email: user.email,
    fullName: user.fullName,
    role: user.role,
    gender: user.gender,
    department: user.department,
    level: user.level,
    registrationNumber: user.registrationNumber,
    hostelZone: user.hostelZone,
    roomNumber: user.roomNumber,
    phone: user.phone,
    avatarUrl: user.avatarUrl,
  };
}

/**
 * POST /api/auth/register
 * Public email/password student registration. Hard-blocks privileged admin roles.
 */
export async function registerStudent(req: Request, res: Response) {
  try {
    // Explicit if-else check: block any admin role elevation attempt
    if (hasForbiddenRoleElevation(req.body)) {
      return res.status(403).json({
        success: false,
        error: 'Forbidden: privileged admin roles cannot be created from public registration.',
      });
    }

    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const fullName = sanitizePlainText(req.body?.fullName ?? req.body?.name, 100);
    const department = sanitizePlainText(req.body?.department, 80) || null;
    const level = sanitizePlainText(req.body?.level, 20) || null;
    const registrationNumber = sanitizePlainText(req.body?.registrationNumber, 40) || null;

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ success: false, error: 'A valid email address is required.' });
    } else if (password.length < 6 || password.length > 128) {
      return res.status(400).json({
        success: false,
        error: 'Password must be between 6 and 128 characters long.',
      });
    } else if (fullName.length < 2) {
      return res.status(400).json({ success: false, error: 'Full name is required.' });
    }

    if (!isDatabaseConfigured) {
      const passwordHash = await hashPassword(password);
      const reg = registerPreviewMember({
        email,
        passwordHash,
        fullName,
        department,
        level,
        registrationNumber,
      });

      if (!('user' in reg) || !reg.user) {
        return res.status(('status' in reg && reg.status) || 400).json({
          success: false,
          error: ('error' in reg && reg.error) || 'Could not register account.',
        });
      }

      const tokens = issueTokenPair({
        id: reg.user.id,
        uid: reg.user.uid,
        email: reg.user.email,
        role: reg.user.role,
      });

      setAuthCookies(req, res, tokens.accessToken, tokens.refreshToken);

      return res.status(201).json({
        success: true,
        user: reg.user,
        accessToken: tokens.accessToken,
        claimedPreviewAdmin: reg.claimedPreviewAdmin,
      });
    }

    if (email === getSuperAdminEmail()) {
      return res.status(403).json({
        success: false,
        error: 'Forbidden: reserved Market Admin email cannot be registered publicly.',
      });
    }

    const [existing] = await db.select().from(users).where(eq(users.email, email)).limit(1);
    if (existing) {
      return res.status(409).json({ success: false, error: 'An account with this email already exists.' });
    }

    const passwordHash = await hashPassword(password);
    const uid = `stu_${crypto.randomUUID()}`;

    const createdUser = await db.transaction(async (tx) => {
      const [user] = await tx
        .insert(users)
        .values({
          uid,
          email,
          passwordHash,
          fullName,
          role: 'student', // Hardcoded: public registration only ever creates 'student'
          department,
          level,
          registrationNumber,
        })
        .returning();

      await tx.insert(wallets).values({
        userId: user.id,
        balanceKobo: 0,
        escrowBalanceKobo: 0,
      });

      return user;
    });

    const tokens = issueTokenPair({
      id: createdUser.id,
      uid: createdUser.uid,
      email: createdUser.email,
      role: createdUser.role,
    });

    await db.insert(refreshTokens).values({
      userId: createdUser.id,
      tokenHash: hashOpaqueToken(tokens.refreshToken),
      expiresAt: tokens.refreshExpiresAt,
    });

    setAuthCookies(req, res, tokens.accessToken, tokens.refreshToken);

    return res.status(201).json({
      success: true,
      user: sanitizeUserOutput(createdUser),
      accessToken: tokens.accessToken,
    });
  } catch (err) {
    console.error('Register error:', err);
    return res.status(500).json({ success: false, error: 'Registration failed.' });
  }
}

/**
 * POST /api/auth/login
 * Standard email/password login with timing-safe scrypt verification.
 */
export async function loginWithPassword(req: Request, res: Response) {
  try {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!email || !password) {
      return res.status(400).json({ success: false, error: 'Email and password are required.' });
    }

    if (!isDatabaseConfigured) {
      const previewUser = await verifyPreviewPasswordLoginAsync(email, password);

      if (!previewUser) {
        if (
          email === getSuperAdminEmail() &&
          !getSuperAdminPassword() &&
          !isPreviewSuperAdminClaimed()
        ) {
          return res.status(401).json({
            success: false,
            error:
              'No password has been set for this preview account yet. Switch to Create Account to claim your password.',
          });
        }
        return res.status(401).json({ success: false, error: 'Invalid email or password.' });
      }

      const tokens = issueTokenPair({
        id: previewUser.id,
        uid: previewUser.uid,
        email: previewUser.email,
        role: previewUser.role,
      });
      setAuthCookies(req, res, tokens.accessToken, tokens.refreshToken);

      return res.json({
        success: true,
        user: previewUser,
        accessToken: tokens.accessToken,
      });
    }

    if (email === getSuperAdminEmail()) {
      await ensureSuperAdminAccount();
    } else if (email === getSchoolAdminEmail()) {
      await ensureSchoolAdminAccount();
    }

    const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);
    if (!user || !user.passwordHash) {
      return res.status(401).json({ success: false, error: 'Invalid email or password.' });
    } else if (!user.isActive) {
      return res.status(403).json({ success: false, error: 'Account is suspended.' });
    }

    const valid = await verifyPassword(password, user.passwordHash);
    if (!valid) {
      return res.status(401).json({ success: false, error: 'Invalid email or password.' });
    }

    const tokens = issueTokenPair({
      id: user.id,
      uid: user.uid,
      email: user.email,
      role: user.role,
    });

    await db.insert(refreshTokens).values({
      userId: user.id,
      tokenHash: hashOpaqueToken(tokens.refreshToken),
      expiresAt: tokens.refreshExpiresAt,
    });

    setAuthCookies(req, res, tokens.accessToken, tokens.refreshToken);

    return res.json({
      success: true,
      user: sanitizeUserOutput(user),
      accessToken: tokens.accessToken,
    });
  } catch (err) {
    console.error('Login error:', err);
    return res.status(500).json({ success: false, error: 'Authentication failed.' });
  }
}

/**
 * POST /api/auth/super-login
 * Strict Supa Admin authentication strictly for /bobo (boboike600@gmail.com only).
 */
export async function superAdminLogin(req: Request, res: Response) {
  try {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!email || !password) {
      return res.status(400).json({ success: false, error: 'Email and password are required.' });
    }

    if (email !== getSuperAdminEmail()) {
      return res.status(403).json({
        success: false,
        error: 'Forbidden: Only the Market Admin account (boboike600@gmail.com) can access /bobo.',
      });
    }

    if (!isDatabaseConfigured) {
      const envValid = verifySuperAdminCredentials(email, password);
      const claimedUser =
        envValid || getSuperAdminPassword()
          ? null
          : await verifyPreviewPasswordLoginAsync(email, password);

      if (!envValid && !claimedUser) {
        return res.status(401).json({ success: false, error: 'Invalid Market Admin credentials.' });
      }
      const previewUser = claimedUser || getPreviewSuperAdminUser();
      if (!isSuperAdminRole(previewUser.role, previewUser.email) || !previewUser.isActive) {
        return res.status(403).json({ success: false, error: 'Market Admin access denied.' });
      }

      const tokens = issueTokenPair({
        id: previewUser.id,
        uid: previewUser.uid,
        email: previewUser.email,
        role: previewUser.role,
      });
      setAuthCookies(req, res, tokens.accessToken, tokens.refreshToken);

      return res.json({
        success: true,
        user: previewUser,
        accessToken: tokens.accessToken,
      });
    }

    const { user } = await ensureSuperAdminAccount();
    if (!user.passwordHash || !(await verifyPassword(password, user.passwordHash))) {
      return res.status(401).json({ success: false, error: 'Invalid Market Admin credentials.' });
    }
    if (!isSuperAdminRole(user.role, user.email) || !user.isActive) {
      return res.status(403).json({ success: false, error: 'Market Admin access denied.' });
    }

    const tokens = issueTokenPair({
      id: user.id,
      uid: user.uid,
      email: user.email,
      role: user.role,
    });

    await db.insert(refreshTokens).values({
      userId: user.id,
      tokenHash: hashOpaqueToken(tokens.refreshToken),
      expiresAt: tokens.refreshExpiresAt,
    });

    setAuthCookies(req, res, tokens.accessToken, tokens.refreshToken);

    return res.json({
      success: true,
      user: sanitizeUserOutput(user),
      accessToken: tokens.accessToken,
    });
  } catch (err) {
    console.error('Super Admin login error:', err);
    return res.status(500).json({ success: false, error: 'Market Admin authentication failed.' });
  }
}

/**
 * POST /api/auth/google
 * Verifies Google OAuth2 ID token (via google-auth-library) or Firebase ID token
 * strictly on the backend before creating or logging in a student user.
 */
export async function loginWithGoogle(req: Request, res: Response) {
  try {
    // Explicit if-else check: block role elevation on Google OAuth signup
    if (hasForbiddenRoleElevation(req.body)) {
      return res.status(403).json({
        success: false,
        error: 'Forbidden: role "admin" cannot be assigned via Google OAuth signup.',
      });
    }

    const idToken = typeof req.body?.idToken === 'string' ? req.body.idToken.trim() : '';
    if (!idToken) {
      return res.status(400).json({ success: false, error: 'Google ID token is required.' });
    }

    let verifiedUid = '';
    let verifiedEmail = '';
    let verifiedName = '';
    let verifiedPicture = '';

    // 1. Verify Google OAuth2 ID token via Google's official SDK
    const audienceList = [
      process.env.GOOGLE_OAUTH_CLIENT_ID,
      firebaseConfig.oAuthClientId,
    ].filter((v): v is string => Boolean(v));

    try {
      const ticket = await googleClient.verifyIdToken({
        idToken,
        audience: audienceList.length > 0 ? audienceList : undefined,
      });
      const payload = ticket.getPayload();
      if (!payload || !payload.email || !payload.email_verified) {
        return res.status(401).json({
          success: false,
          error: 'Google account email is missing or unverified.',
        });
      }
      verifiedUid = `google_${payload.sub}`;
      verifiedEmail = payload.email.toLowerCase();
      verifiedName = sanitizePlainText(payload.name || verifiedEmail.split('@')[0], 100);
      verifiedPicture = payload.picture || '';
    } catch {
      // 2. Fallback: verify Firebase Auth ID token if frontend used Firebase signInWithPopup
      try {
        const decoded = await adminAuth.verifyIdToken(idToken);
        if (!decoded.email || decoded.email_verified === false) {
          return res.status(401).json({
            success: false,
            error: 'Verified Google email is required.',
          });
        }
        verifiedUid = decoded.uid;
        verifiedEmail = decoded.email.toLowerCase();
        verifiedName = sanitizePlainText(decoded.name || verifiedEmail.split('@')[0], 100);
        verifiedPicture = decoded.picture || '';
      } catch {
        return res.status(401).json({
          success: false,
          error: 'Invalid or expired Google/Firebase ID token.',
        });
      }
    }

    if (!isDatabaseConfigured) {
      const previewUser = upsertPreviewGoogleUser({
        uid: verifiedUid,
        email: verifiedEmail,
        fullName: verifiedName,
        avatarUrl: verifiedPicture || null,
      });
      if (!previewUser.isActive) {
        return res.status(403).json({ success: false, error: 'Account is suspended.' });
      }
      const tokens = issueTokenPair({
        id: previewUser.id,
        uid: previewUser.uid,
        email: previewUser.email,
        role: previewUser.role,
      });
      setAuthCookies(req, res, tokens.accessToken, tokens.refreshToken);
      return res.json({
        success: true,
        user: previewUser,
        accessToken: tokens.accessToken,
      });
    }

    const user = await db.transaction(async (tx) => {
      const [existingByEmail] = await tx
        .select()
        .from(users)
        .where(eq(users.email, verifiedEmail))
        .limit(1);

      if (existingByEmail) {
        const nextRole = resolveRoleForVerifiedEmail(verifiedEmail, existingByEmail.role);
        const [updated] = await tx
          .update(users)
          .set({
            avatarUrl: verifiedPicture || existingByEmail.avatarUrl,
            role: nextRole,
            updatedAt: new Date(),
          })
          .where(eq(users.id, existingByEmail.id))
          .returning();
        await tx
          .insert(wallets)
          .values({ userId: updated.id, balanceKobo: 0, escrowBalanceKobo: 0 })
          .onConflictDoNothing({ target: wallets.userId });
        return updated;
      } else {
        const assignedRole = resolveRoleForVerifiedEmail(verifiedEmail);
        const [inserted] = await tx
          .insert(users)
          .values({
            uid: verifiedUid,
            email: verifiedEmail,
            fullName: verifiedName,
            role: assignedRole, // Derived strictly from server ADMIN_EMAIL policy, never req.body
            avatarUrl: verifiedPicture || null,
          })
          .returning();
        await tx.insert(wallets).values({
          userId: inserted.id,
          balanceKobo: 0,
          escrowBalanceKobo: 0,
        });
        return inserted;
      }
    });

    if (!user.isActive) {
      return res.status(403).json({ success: false, error: 'Account is suspended.' });
    }

    const tokens = issueTokenPair({
      id: user.id,
      uid: user.uid,
      email: user.email,
      role: user.role,
    });

    await db.insert(refreshTokens).values({
      userId: user.id,
      tokenHash: hashOpaqueToken(tokens.refreshToken),
      expiresAt: tokens.refreshExpiresAt,
    });

    setAuthCookies(req, res, tokens.accessToken, tokens.refreshToken);

    return res.json({
      success: true,
      user: sanitizeUserOutput(user),
      accessToken: tokens.accessToken,
    });
  } catch (err) {
    console.error('Google OAuth error:', err);
    return res.status(500).json({ success: false, error: 'Google authentication failed.' });
  }
}

/**
 * POST /api/auth/refresh
 * Rotates refresh token and rejects revoked/expired refresh tokens.
 */
export async function refreshSession(req: Request, res: Response) {
  try {
    if (!verifyCookieMutationOrigin(req)) {
      return res.status(403).json({
        success: false,
        error: 'Forbidden: cross-origin refresh request rejected.',
      });
    }

    const rawRefresh =
      (typeof req.cookies?.refresh_token === 'string' && req.cookies.refresh_token) ||
      (typeof req.body?.refreshToken === 'string' && req.body.refreshToken) ||
      '';

    if (!rawRefresh) {
      return res.status(401).json({ success: false, error: 'Missing refresh token.' });
    }

    const decoded = verifyRefreshToken(rawRefresh);

    if (!isDatabaseConfigured) {
      const previewUser = getPreviewAdminUserById(decoded.sub);
      if (!previewUser || !previewUser.isActive) {
        return res.status(401).json({ success: false, error: 'Account unavailable.' });
      }
      const newPair = issueTokenPair({
        id: previewUser.id,
        uid: previewUser.uid,
        email: previewUser.email,
        role: previewUser.role,
      });
      setAuthCookies(req, res, newPair.accessToken, newPair.refreshToken);
      return res.json({
        success: true,
        accessToken: newPair.accessToken,
        user: previewUser,
      });
    }

    const tokenHash = hashOpaqueToken(rawRefresh);

    const [stored] = await db
      .select()
      .from(refreshTokens)
      .where(eq(refreshTokens.tokenHash, tokenHash))
      .limit(1);

    if (!stored || stored.revokedAt !== null || stored.expiresAt.getTime() <= Date.now()) {
      return res.status(401).json({ success: false, error: 'Refresh token is invalid or revoked.' });
    }

    const [user] = await db.select().from(users).where(eq(users.id, decoded.sub)).limit(1);
    if (!user || !user.isActive) {
      return res.status(401).json({ success: false, error: 'Account unavailable.' });
    }

    // Revoke old refresh token and issue rotated pair atomically
    const newPair = issueTokenPair({
      id: user.id,
      uid: user.uid,
      email: user.email,
      role: user.role,
    });

    await db.transaction(async (tx) => {
      await tx
        .update(refreshTokens)
        .set({ revokedAt: new Date() })
        .where(eq(refreshTokens.id, stored.id));

      await tx.insert(refreshTokens).values({
        userId: user.id,
        tokenHash: hashOpaqueToken(newPair.refreshToken),
        expiresAt: newPair.refreshExpiresAt,
      });
    });

    setAuthCookies(req, res, newPair.accessToken, newPair.refreshToken);

    return res.json({
      success: true,
      accessToken: newPair.accessToken,
      user: sanitizeUserOutput(user),
    });
  } catch {
    return res.status(401).json({ success: false, error: 'Invalid refresh token.' });
  }
}

/**
 * POST /api/auth/logout
 * Blacklists the current access token JTI and revokes the refresh token in PostgreSQL.
 */
export async function logoutSession(req: AuthRequest, res: Response) {
  try {
    if (!verifyCookieMutationOrigin(req)) {
      return res.status(403).json({
        success: false,
        error: 'Forbidden: cross-origin logout request rejected.',
      });
    }

    if (!isDatabaseConfigured) {
      if (req.authUser?.jti) {
        revokedPreviewTokenJtis.add(req.authUser.jti);
      }
      clearAuthCookies(req, res);
      return res.json({ success: true, message: 'Logged out securely.' });
    }

    if (req.authUser?.jti) {
      await db
        .insert(tokenBlacklist)
        .values({
          jti: req.authUser.jti,
          userId: req.authUser.id,
          expiresAt: req.authUser.tokenExp || new Date(Date.now() + 15 * 60 * 1000),
        })
        .onConflictDoNothing({ target: tokenBlacklist.jti });
    }

    const rawRefresh =
      (typeof req.cookies?.refresh_token === 'string' && req.cookies.refresh_token) ||
      (typeof req.body?.refreshToken === 'string' && req.body.refreshToken) ||
      '';
    if (rawRefresh) {
      await db
        .update(refreshTokens)
        .set({ revokedAt: new Date() })
        .where(eq(refreshTokens.tokenHash, hashOpaqueToken(rawRefresh)));
    }

    clearAuthCookies(req, res);
    return res.json({ success: true, message: 'Logged out securely.' });
  } catch (err) {
    console.error('Logout error:', err);
    return res.status(500).json({ success: false, error: 'Logout failed.' });
  }
}

/**
 * GET /api/auth/me
 * Returns authenticated user strictly from verified JWT/session.
 */
export async function getCurrentUser(req: AuthRequest, res: Response) {
  try {
    if (!req.authUser) {
      return res.status(401).json({ success: false, error: 'Unauthorized.' });
    }
    if (!isDatabaseConfigured) {
      const previewUser = getPreviewAdminUserById(req.authUser.id);
      if (!previewUser) {
        return res.status(404).json({ success: false, error: 'User not found.' });
      }
      return res.json({ success: true, user: previewUser });
    }
    const [user] = await db.select().from(users).where(eq(users.id, req.authUser.id)).limit(1);
    if (!user) {
      return res.status(404).json({ success: false, error: 'User not found.' });
    }
    return res.json({ success: true, user: sanitizeUserOutput(user) });
  } catch (err) {
    console.error('Get me error:', err);
    return res.status(500).json({ success: false, error: 'Failed to load profile.' });
  }
}

/**
 * GET /api/auth/session
 * Passive session check returning { authenticated: false } instead of 401 on initial page load.
 */
export async function getOptionalSession(req: Request, res: Response) {
  try {
    const cookieToken = typeof req.cookies?.access_token === 'string' ? req.cookies.access_token : '';
    const authHeader = req.headers.authorization;
    const bearerToken =
      authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice('Bearer '.length).trim() : '';
    const token = bearerToken || cookieToken;
    if (!token) {
      return res.json({ authenticated: false, user: null });
    }

    if (!isDatabaseConfigured) {
      try {
        const payload = verifyAccessToken(token);
        if (revokedPreviewTokenJtis.has(payload.jti)) {
          return res.json({ authenticated: false, user: null });
        }
        const previewUser = getPreviewAdminUserById(payload.sub);
        if (!previewUser || !previewUser.isActive) {
          return res.json({ authenticated: false, user: null });
        }
        return res.json({ authenticated: true, user: previewUser });
      } catch {
        return res.json({ authenticated: false, user: null });
      }
    }

    try {
      const payload = verifyAccessToken(token);
      const [blacklisted] = await db
        .select({ id: tokenBlacklist.id })
        .from(tokenBlacklist)
        .where(eq(tokenBlacklist.jti, payload.jti))
        .limit(1);
      if (blacklisted) {
        return res.json({ authenticated: false, user: null });
      }
      const [user] = await db.select().from(users).where(eq(users.id, payload.sub)).limit(1);
      if (!user || !user.isActive) {
        return res.json({ authenticated: false, user: null });
      }
      return res.json({ authenticated: true, user: sanitizeUserOutput(user) });
    } catch {
      const decoded = await adminAuth.verifyIdToken(token).catch(() => null);
      if (!decoded?.email) {
        return res.json({ authenticated: false, user: null });
      }
      const [user] = await db
        .select()
        .from(users)
        .where(eq(users.email, decoded.email.toLowerCase()))
        .limit(1);
      if (!user || !user.isActive) {
        return res.json({ authenticated: false, user: null });
      }
      return res.json({ authenticated: true, user: sanitizeUserOutput(user) });
    }
  } catch {
    return res.json({ authenticated: false, user: null });
  }
}

async function deleteCloudinaryImageByPublicId(publicId: string): Promise<boolean> {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
  const apiKey = process.env.CLOUDINARY_API_KEY;
  const apiSecret = process.env.CLOUDINARY_API_SECRET;
  if (!cloudName || !apiKey || !apiSecret || !publicId) {
    return false;
  }

  try {
    const timestamp = Math.floor(Date.now() / 1000);
    const signature = signCloudinaryParams({ public_id: publicId, timestamp }, apiSecret);
    const form = new URLSearchParams({
      public_id: publicId,
      api_key: apiKey,
      timestamp: String(timestamp),
      signature,
    });
    const res = await fetch(
      `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/image/destroy`,
      {
        method: 'POST',
        body: form,
      }
    );
    return res.ok;
  } catch (err) {
    console.warn('Cloudinary previous avatar cleanup warning:', err);
    return false;
  }
}

/**
 * PATCH /api/users/profile/avatar
 * Security:
 *  - Accepts ONLY verified Cloudinary HTTPS URLs matching our Cloudinary domain (blocks XSS/trackers).
 *  - Deletes the user's previous avatar from Cloudinary using its stored public_id.
 */
export async function updateProfileAvatar(req: AuthRequest, res: Response) {
  try {
    if (!req.authUser || req.authUser.is_guest) {
      return res.status(401).json({
        success: false,
        require_google_auth: true,
        error: 'Continue with your Google Account to update your profile picture.',
      });
    }

    const validation = validateCloudinaryAvatarPayload(req.body, process.env.CLOUDINARY_CLOUD_NAME);
    if (!validation.valid || !validation.data) {
      return res.status(400).json({ success: false, error: validation.error });
    }

    const { secureUrl, publicId } = validation.data;

    if (!isDatabaseConfigured) {
      const updated = updatePreviewUserAvatar(req.authUser.id, secureUrl, publicId);
      if (!updated) {
        return res.status(404).json({ success: false, error: 'User not found.' });
      }
      let previousDeleted = false;
      if (
        updated.previousAvatarPublicId &&
        updated.previousAvatarPublicId !== publicId
      ) {
        previousDeleted = await deleteCloudinaryImageByPublicId(updated.previousAvatarPublicId);
      }
      return res.json({
        success: true,
        avatarUrl: updated.user.avatarUrl,
        avatarPublicId: updated.user.avatarPublicId ?? null,
        previousAvatarDeleted: previousDeleted,
        user: updated.user,
      });
    }

    const [existing] = await db
      .select()
      .from(users)
      .where(eq(users.id, req.authUser.id))
      .limit(1);

    if (!existing) {
      return res.status(404).json({ success: false, error: 'User not found.' });
    }

    const previousPublicId = existing.avatarPublicId;
    const [updated] = await db
      .update(users)
      .set({
        avatarUrl: secureUrl,
        avatarPublicId: publicId,
        updatedAt: new Date(),
      })
      .where(eq(users.id, existing.id))
      .returning();

    let previousDeleted = false;
    if (previousPublicId && previousPublicId !== publicId) {
      previousDeleted = await deleteCloudinaryImageByPublicId(previousPublicId);
    }

    return res.json({
      success: true,
      avatarUrl: updated.avatarUrl,
      avatarPublicId: updated.avatarPublicId ?? null,
      previousAvatarDeleted: previousDeleted,
      user: sanitizeUserOutput(updated),
    });
  } catch (err) {
    console.error('Update avatar error:', err);
    return res.status(500).json({ success: false, error: 'Failed to update profile picture.' });
  }
}
