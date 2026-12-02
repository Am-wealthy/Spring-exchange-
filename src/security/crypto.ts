import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { AppUserRole } from './adminPolicy.ts';

export interface AccessTokenPayload {
  sub: number;
  uid: string;
  email: string;
  role: AppUserRole;
  jti: string;
  type: 'access';
  is_guest?: boolean;
}

export interface RefreshTokenPayload {
  sub: number;
  jti: string;
  type: 'refresh';
}

const EPHEMERAL_ACCESS_FALLBACK = crypto.randomBytes(32).toString('hex');
const EPHEMERAL_REFRESH_FALLBACK = crypto.randomBytes(32).toString('hex');

function getAccessSecret(): string {
  const secret = process.env.JWT_ACCESS_SECRET;
  if (secret && secret !== 'MY_JWT_ACCESS_SECRET' && secret.length >= 16) {
    return secret;
  }
  return EPHEMERAL_ACCESS_FALLBACK;
}

function getRefreshSecret(): string {
  const secret = process.env.JWT_REFRESH_SECRET;
  if (secret && secret !== 'MY_JWT_REFRESH_SECRET' && secret.length >= 16) {
    return secret;
  }
  return EPHEMERAL_REFRESH_FALLBACK;
}

export async function hashPassword(plainPassword: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString('hex');
  return new Promise((resolve, reject) => {
    crypto.scrypt(plainPassword, salt, 64, (err, derivedKey) => {
      if (err) return reject(err);
      resolve(`${salt}:${derivedKey.toString('hex')}`);
    });
  });
}

export async function verifyPassword(plainPassword: string, storedHash: string): Promise<boolean> {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;

  return new Promise((resolve, reject) => {
    crypto.scrypt(plainPassword, salt, 64, (err, derivedKey) => {
      if (err) return reject(err);
      const storedKey = Buffer.from(keyHex, 'hex');
      if (storedKey.length !== derivedKey.length) {
        return resolve(false);
      }
      resolve(crypto.timingSafeEqual(storedKey, derivedKey));
    });
  });
}

export function hashOpaqueToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function issueTokenPair(user: {
  id: number;
  uid: string;
  email: string;
  role: AppUserRole;
  is_guest?: boolean;
}) {
  const accessJti = crypto.randomUUID();
  const refreshJti = crypto.randomUUID();

  const accessToken = jwt.sign(
    {
      sub: user.id,
      uid: user.uid,
      email: user.email,
      role: user.role,
      jti: accessJti,
      type: 'access',
      ...(user.is_guest ? { is_guest: true } : {}),
    } satisfies AccessTokenPayload,
    getAccessSecret(),
    { expiresIn: '15m' }
  );

  const refreshToken = jwt.sign(
    {
      sub: user.id,
      jti: refreshJti,
      type: 'refresh',
    } satisfies RefreshTokenPayload,
    getRefreshSecret(),
    { expiresIn: '7d' }
  );

  return {
    accessToken,
    refreshToken,
    accessJti,
    refreshJti,
    accessExpiresAt: new Date(Date.now() + 15 * 60 * 1000),
    refreshExpiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
  };
}

export function verifyAccessToken(token: string): AccessTokenPayload {
  const decoded = jwt.verify(token, getAccessSecret()) as unknown as AccessTokenPayload;
  if (!decoded || decoded.type !== 'access' || typeof decoded.sub !== 'number') {
    throw new Error('Invalid access token payload');
  }
  return decoded;
}

export function verifyRefreshToken(token: string): RefreshTokenPayload {
  const decoded = jwt.verify(token, getRefreshSecret()) as unknown as RefreshTokenPayload;
  if (!decoded || decoded.type !== 'refresh' || typeof decoded.sub !== 'number') {
    throw new Error('Invalid refresh token payload');
  }
  return decoded;
}

/**
 * Constant-time HMAC-SHA512 verification for Squad GTCO webhooks.
 */
export function verifySquadWebhookSignature(
  rawOrParsedBody: string | Record<string, unknown>,
  signatureHeader: string | undefined,
  secretKey: string
): boolean {
  if (!signatureHeader || !secretKey) {
    return false;
  }
  const payloadString =
    typeof rawOrParsedBody === 'string' ? rawOrParsedBody : JSON.stringify(rawOrParsedBody || {});
  const expectedHex = crypto
    .createHmac('sha512', secretKey)
    .update(payloadString)
    .digest('hex')
    .toUpperCase();
  const receivedHex = signatureHeader.trim().toUpperCase();

  const expectedBuf = Buffer.from(expectedHex, 'utf8');
  const receivedBuf = Buffer.from(receivedHex, 'utf8');
  if (expectedBuf.length !== receivedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(expectedBuf, receivedBuf);
}

/**
 * Generates a Cloudinary SHA-1 signature for sorted upload/destroy parameters.
 */
export function signCloudinaryParams(
  params: Record<string, string | number>,
  apiSecret: string
): string {
  const sortedEntries = Object.keys(params)
    .filter((key) => params[key] !== undefined && params[key] !== '')
    .sort()
    .map((key) => `${key}=${params[key]}`);
  const toSign = `${sortedEntries.join('&')}${apiSecret}`;
  return crypto.createHash('sha1').update(toSign).digest('hex');
}
