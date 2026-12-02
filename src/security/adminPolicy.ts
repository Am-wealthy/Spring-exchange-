import crypto from 'crypto';

export type AppUserRole = 'student' | 'admin' | 'school_admin' | 'super_admin';

export function getSuperAdminEmail(): string {
  return (process.env.SUPER_ADMIN_EMAIL || process.env.ADMIN_EMAIL || 'boboike600@gmail.com')
    .trim()
    .toLowerCase();
}

export function getSuperAdminPassword(): string {
  return (process.env.SUPER_ADMIN_PASSWORD || '').trim();
}

export function getSchoolAdminEmail(): string {
  return (process.env.SCHOOL_ADMIN_EMAIL || 'admin@gmail.com')
    .trim()
    .toLowerCase();
}

export function getSchoolAdminPassword(): string {
  return (process.env.SCHOOL_ADMIN_PASSWORD || '').trim();
}

export function getConfiguredAdminEmail(): string {
  return getSuperAdminEmail();
}

function timingSafeTextEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function verifySchoolAdminCredentials(email: string, password: string): boolean {
  const normalizedEmail = email.trim().toLowerCase();
  const configuredPassword = getSchoolAdminPassword();
  if (!normalizedEmail || !password || configuredPassword.length < 4) return false;
  return (
    normalizedEmail === getSchoolAdminEmail() &&
    timingSafeTextEqual(password, configuredPassword)
  );
}

export function verifySuperAdminCredentials(email: string, password: string): boolean {
  const normalizedEmail = email.trim().toLowerCase();
  const configuredPassword = getSuperAdminPassword();
  if (!normalizedEmail || !password || configuredPassword.length < 4) return false;
  return (
    normalizedEmail === getSuperAdminEmail() &&
    timingSafeTextEqual(password, configuredPassword)
  );
}

export function isSuperAdminRole(role: string, email: string): boolean {
  return role === 'super_admin' && email.trim().toLowerCase() === getSuperAdminEmail();
}

export function isSchoolAdminRole(role: string): boolean {
  return role === 'school_admin' || role === 'admin' || role === 'super_admin';
}

/**
 * Resolves authoritative role strictly on the backend from verified identity.
 * Never grants super_admin or school_admin from untrusted request payloads.
 */
export function resolveRoleForVerifiedEmail(
  verifiedEmail: string,
  existingRole?: AppUserRole
): AppUserRole {
  const normalized = verifiedEmail.trim().toLowerCase();
  if (normalized && normalized === getSuperAdminEmail()) {
    return 'super_admin';
  }
  if (normalized && normalized === getSchoolAdminEmail()) {
    return 'school_admin';
  }
  if (existingRole === 'school_admin' || existingRole === 'admin') {
    return existingRole;
  }
  return 'student';
}
