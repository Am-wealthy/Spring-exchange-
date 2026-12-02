import { NextFunction, Request, Response } from 'express';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import { eq } from 'drizzle-orm';
import { db, isDatabaseConfigured } from '../db/index.ts';
import { tokenBlacklist, users, wallets } from '../db/schema.ts';
import { adminAuth } from '../lib/firebase-admin.ts';
import { getSupabaseAdmin } from '../lib/supabaseAdmin.ts';
import {
  AppUserRole,
  isSchoolAdminRole,
  isSuperAdminRole,
  resolveRoleForVerifiedEmail,
} from '../security/adminPolicy.ts';
import { verifyAccessToken } from '../security/crypto.ts';
import {
  getPreviewAdminUserById,
  revokedPreviewTokenJtis,
} from '../security/previewAdminStore.ts';
import { hasForbiddenRoleElevation, pickAllowedFields } from '../security/validation.ts';

export interface AuthenticatedUser {
  id: number;
  uid: string;
  email: string;
  fullName: string;
  role: AppUserRole;
  is_guest?: boolean;
  jti?: string;
  tokenExp?: Date;
}

export interface AuthRequest extends Request {
  authUser?: AuthenticatedUser;
  user?: AuthenticatedUser;
}

const PUBLIC_STATE_CHANGE_PATHS = new Set<string>([
  '/auth/register',
  '/auth/login',
  '/auth/super-login',
  '/auth/google',
  '/auth/refresh',
  '/auth/gmail-select',
  '/generate-bio',
  '/webhooks/squad',
  '/payments/squad/webhook',
  '/supabase/bridge-session',
]);

function rejectGuestUnauthorized(res: Response, error: string) {
  return res.status(401).json({
    success: false,
    require_google_auth: true,
    error,
  });
}

async function verifySupabaseAuthUser(
  token: string
): Promise<{ authProfile: AuthenticatedUser; banned: boolean } | null> {
  const admin = getSupabaseAdmin();
  if (!admin || !token) return null;

  const { data, error } = await admin.auth.getUser(token);
  if (error || !data?.user) return null;

  const sbUser = data.user;
  const { data: dbProfile } = await admin
    .from('profiles')
    .select('id, email, full_name, role, is_banned')
    .eq('id', sbUser.id)
    .maybeSingle();

  const email = (dbProfile?.email || sbUser.email || '').trim().toLowerCase();
  const resolvedRole = resolveRoleForVerifiedEmail(
    email,
    dbProfile?.role as AppUserRole | undefined
  );
  const fullName =
    (typeof dbProfile?.full_name === 'string' && dbProfile.full_name.trim()) ||
    (typeof sbUser.user_metadata?.full_name === 'string' && sbUser.user_metadata.full_name.trim()) ||
    (typeof sbUser.user_metadata?.name === 'string' && sbUser.user_metadata.name.trim()) ||
    email.split('@')[0] ||
    'Wordspring Member';

  return {
    banned: Boolean(dbProfile?.is_banned),
    authProfile: {
      id: 0,
      uid: sbUser.id,
      email,
      fullName,
      role: resolvedRole,
      is_guest: false,
    },
  };
}

/**
 * Extracts bearer or HTTP-only cookie token, verifies signature & blacklist,
 * and loads authoritative user + role strictly from the PostgreSQL database.
 */
export async function requireAuth(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const cookieToken = typeof req.cookies?.access_token === 'string' ? req.cookies.access_token : '';
    const authHeader = req.headers.authorization;
    const bearerToken =
      authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice('Bearer '.length).trim() : '';

    const token = bearerToken || cookieToken;
    if (!token) {
      return rejectGuestUnauthorized(
        res,
        'Unauthorized: Missing authentication token. Please continue with your Google Account.'
      );
    }

    if (!isDatabaseConfigured) {
      try {
        const payload = verifyAccessToken(token);
        if (payload.is_guest) {
          return rejectGuestUnauthorized(
            res,
            'Guest mode cannot perform this action. Continue with your Google Account.'
          );
        }
        if (revokedPreviewTokenJtis.has(payload.jti)) {
          return rejectGuestUnauthorized(res, 'Unauthorized: Token has been revoked.');
        }
        const previewUser = getPreviewAdminUserById(payload.sub);
        if (!previewUser || !previewUser.isActive) {
          return rejectGuestUnauthorized(res, 'Unauthorized: Account not found.');
        }
        const authProfile: AuthenticatedUser = {
          id: previewUser.id,
          uid: previewUser.uid,
          email: previewUser.email,
          fullName: previewUser.fullName,
          role: previewUser.role,
          is_guest: false,
          jti: payload.jti,
          tokenExp: new Date(Date.now() + 15 * 60 * 1000),
        };
        req.authUser = authProfile;
        req.user = authProfile;
        return next();
      } catch {
        const sbVerified = await verifySupabaseAuthUser(token);
        if (sbVerified) {
          if (sbVerified.banned) {
            return res.status(403).json({ success: false, error: 'Forbidden: Account is suspended.' });
          }
          req.authUser = sbVerified.authProfile;
          req.user = sbVerified.authProfile;
          return next();
        }
        throw new Error('Invalid preview/Supabase token');
      }
    }

    // 1. Try verifying our backend-issued short-lived JWT first
    try {
      const payload = verifyAccessToken(token);

      if (payload.is_guest) {
        return rejectGuestUnauthorized(
          res,
          'Guest mode cannot perform this action. Continue with your Google Account.'
        );
      }

      // Explicit if-else check: reject tokens invalidated on logout (blacklist check)
      const [blacklisted] = await db
        .select({ id: tokenBlacklist.id })
        .from(tokenBlacklist)
        .where(eq(tokenBlacklist.jti, payload.jti))
        .limit(1);

      if (blacklisted) {
        return rejectGuestUnauthorized(res, 'Unauthorized: Token has been revoked.');
      }

      // Load authoritative user record from DB (never trust role/id from client body)
      const [user] = await db
        .select()
        .from(users)
        .where(eq(users.id, payload.sub))
        .limit(1);

      if (!user) {
        return rejectGuestUnauthorized(res, 'Unauthorized: Account not found.');
      } else if (!user.isActive) {
        return res.status(403).json({ success: false, error: 'Forbidden: Account is suspended.' });
      }

      const authProfile: AuthenticatedUser = {
        id: user.id,
        uid: user.uid,
        email: user.email,
        fullName: user.fullName,
        role: user.role,
        is_guest: false,
        jti: payload.jti,
        tokenExp: new Date(Date.now() + 15 * 60 * 1000),
      };
      req.authUser = authProfile;
      req.user = authProfile;
      return next();
    } catch {
      // Fall through to Supabase JWT / Firebase ID token verification
    }

    // 1b. Try verifying Supabase Auth JWT before Firebase fallback
    const sbVerified = await verifySupabaseAuthUser(token);
    if (sbVerified) {
      if (sbVerified.banned) {
        return res.status(403).json({ success: false, error: 'Forbidden: Account is suspended.' });
      }
      req.authUser = sbVerified.authProfile;
      req.user = sbVerified.authProfile;
      return next();
    }

    // 2. Fallback: Verify Firebase ID Token via Firebase Admin SDK
    const decodedFirebase = await adminAuth.verifyIdToken(token);
    if (!decodedFirebase.email) {
      return rejectGuestUnauthorized(res, 'Unauthorized: Token missing email.');
    }

    const normalizedEmail = decodedFirebase.email.toLowerCase();
    const resolvedRole =
      decodedFirebase.email_verified === true
        ? resolveRoleForVerifiedEmail(normalizedEmail)
        : 'student';

    const [existingUser] = await db
      .select()
      .from(users)
      .where(eq(users.uid, decodedFirebase.uid))
      .limit(1);

    let dbUser = existingUser;
    if (!dbUser) {
      // Provision account + wallet inside an ACID transaction
      dbUser = await db.transaction(async (tx) => {
        const [inserted] = await tx
          .insert(users)
          .values({
            uid: decodedFirebase.uid,
            email: normalizedEmail,
            fullName: decodedFirebase.name || normalizedEmail.split('@')[0],
            role: resolvedRole,
            avatarUrl: decodedFirebase.picture || null,
          })
          .onConflictDoUpdate({
            target: users.uid,
            set: { email: normalizedEmail, role: resolvedRole, updatedAt: new Date() },
          })
          .returning();

        await tx
          .insert(wallets)
          .values({ userId: inserted.id, balanceKobo: 0, escrowBalanceKobo: 0 })
          .onConflictDoNothing({ target: wallets.userId });

        return inserted;
      });
    } else if (resolvedRole === 'super_admin' && dbUser.role !== 'super_admin') {
      const [promoted] = await db
        .update(users)
        .set({ role: 'super_admin', updatedAt: new Date() })
        .where(eq(users.id, dbUser.id))
        .returning();
      if (promoted) dbUser = promoted;
    }

    if (!dbUser.isActive) {
      return res.status(403).json({ success: false, error: 'Forbidden: Account is suspended.' });
    }

    const authProfile: AuthenticatedUser = {
      id: dbUser.id,
      uid: dbUser.uid,
      email: dbUser.email,
      fullName: dbUser.fullName,
      role: dbUser.role,
      is_guest: false,
    };
    req.authUser = authProfile;
    req.user = authProfile;
    return next();
  } catch (err) {
    console.error('Authentication failure:', err);
    return rejectGuestUnauthorized(
      res,
      'Unauthorized: Invalid or expired token. Please continue with your Google Account.'
    );
  }
}

/**
 * Router-level Guest Mode barrier:
 * Allows GET/HEAD/OPTIONS browsing and explicit public auth/webhook endpoints,
 * while strictly blocking ALL state-changing requests (POST, PUT, PATCH, DELETE)
 * in Guest Mode (!req.user || req.user.is_guest) with 401 { require_google_auth: true }.
 */
export function enforceNoGuestMutations(req: AuthRequest, res: Response, next: NextFunction) {
  const method = req.method.toUpperCase();
  if (method !== 'POST' && method !== 'PUT' && method !== 'PATCH' && method !== 'DELETE') {
    return next();
  }

  const normalizedPath = req.path.replace(/\/+$/, '') || '/';
  if (PUBLIC_STATE_CHANGE_PATHS.has(normalizedPath)) {
    return next();
  }

  if (req.user && req.user.is_guest === true) {
    return rejectGuestUnauthorized(
      res,
      'Guest mode cannot perform state-changing actions. Continue with your Google Account.'
    );
  }

  return requireAuth(req, res, () => {
    if (!req.user || req.user.is_guest) {
      return rejectGuestUnauthorized(
        res,
        'Continue with your Google Account to perform this action.'
      );
    }
    return next();
  });
}

/**
 * Market Admin-only RBAC guard (/bobo). Strictly permits only boboike600@gmail.com with role 'super_admin'.
 */
export function requireSuperAdmin(req: AuthRequest, res: Response, next: NextFunction) {
  if (!req.authUser) {
    return res.status(401).json({ success: false, error: 'Unauthorized.' });
  } else if (!isSuperAdminRole(req.authUser.role, req.authUser.email)) {
    return res.status(403).json({
      success: false,
      error: 'Forbidden: Only the Market Admin (boboike600@gmail.com) can access /bobo.',
    });
  }
  return next();
}

/**
 * Church Admin RBAC guard. Permits school_admin (and super_admin/admin).
 */
export function requireSchoolAdmin(req: AuthRequest, res: Response, next: NextFunction) {
  if (!req.authUser) {
    return res.status(401).json({ success: false, error: 'Unauthorized.' });
  } else if (!isSchoolAdminRole(req.authUser.role)) {
    return res.status(403).json({
      success: false,
      error: 'Forbidden: Church Admin privileges are required for this action.',
    });
  }
  return next();
}

export const requireAdmin = requireSchoolAdmin;

/**
 * Blocks any public signup/login payload attempting to inject role: 'admin'.
 */
export function blockAdminSignupInjection(req: Request, res: Response, next: NextFunction) {
  if (hasForbiddenRoleElevation(req.body)) {
    return res.status(403).json({
      success: false,
      error: 'Forbidden: Privileged admin roles cannot be assigned via public registration or OAuth.',
    });
  }
  return next();
}

/**
 * Middleware factory enforcing strict input allow-listing against Mass Assignment.
 */
export function allowListBody(allowedKeys: readonly string[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    req.body = pickAllowedFields(req.body, allowedKeys);
    next();
  };
}

// OWASP API4:2023 Unrestricted Resource Consumption protections (Rate Limiters)
export const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 25,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, error: 'Too many authentication attempts. Please try again in 15 minutes.' },
});

export const commentRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 5, // Strictly max 5 comments per minute per authenticated student
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => {
    const authReq = req as AuthRequest;
    return authReq.authUser
      ? `comment_user_${authReq.authUser.id}`
      : `comment_ip_${ipKeyGenerator(req.ip || '')}`;
  },
  message: {
    success: false,
    error: 'Rate limit exceeded: Maximum 5 comments per minute allowed.',
  },
});

export const shareRateLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 10, // Strictly max 10 shares per user per hour
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => {
    const authReq = req as AuthRequest;
    return authReq.authUser
      ? `share_user_${authReq.authUser.id}`
      : `share_ip_${ipKeyGenerator(req.ip || '')}`;
  },
  message: {
    success: false,
    error: 'Rate limit exceeded: Maximum 10 video shares per hour allowed.',
  },
});

export const apiRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, error: 'Too many requests. Please slow down.' },
});

export const financialRateLimiter = rateLimit({
  windowMs: 5 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => {
    const authReq = req as AuthRequest;
    return authReq.authUser?.uid
      ? `fin_user_${authReq.authUser.uid}`
      : `fin_ip_${ipKeyGenerator(req.ip || '')}`;
  },
  message: {
    success: false,
    error: 'Too many wallet or payment requests. Please wait a few minutes and try again.',
  },
});

export const uploadRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 15,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => {
    const authReq = req as AuthRequest;
    return authReq.authUser?.uid
      ? `upload_user_${authReq.authUser.uid}`
      : `upload_ip_${ipKeyGenerator(req.ip || '')}`;
  },
  message: {
    success: false,
    error: 'Upload rate limit reached. Please wait a minute before uploading more files.',
  },
});
