import type { StudentLevel, StudentProfile } from '../types';

export interface AuthValidationInput {
  mode: 'signin' | 'signup';
  email: string;
  password: string;
  confirmPassword?: string;
  fullName?: string;
}

export interface AuthValidationResult {
  valid: boolean;
  trimmedEmail: string;
  trimmedFullName: string;
  error?: string;
}

export interface BackendAuthUserPayload {
  id: number;
  uid: string;
  email: string;
  fullName: string;
  role: string;
  avatarUrl?: string | null;
  department?: string | null;
  level?: string | null;
  registrationNumber?: string | null;
}

export interface BackendAuthSuccessPayload {
  user: BackendAuthUserPayload;
  accessToken: string;
  isNewRegistration?: boolean;
  claimedPreviewAdmin?: boolean;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateAuthFormInputs(input: AuthValidationInput): AuthValidationResult {
  const trimmedEmail = typeof input.email === 'string' ? input.email.trim().toLowerCase() : '';
  const trimmedFullName = typeof input.fullName === 'string' ? input.fullName.trim() : '';
  const password = typeof input.password === 'string' ? input.password : '';
  const confirmPassword = typeof input.confirmPassword === 'string' ? input.confirmPassword : '';

  if (!trimmedEmail || !EMAIL_PATTERN.test(trimmedEmail)) {
    return {
      valid: false,
      trimmedEmail,
      trimmedFullName,
      error: 'Please enter a valid member email address.',
    };
  }

  if (input.mode === 'signup' && trimmedFullName.length < 2) {
    return {
      valid: false,
      trimmedEmail,
      trimmedFullName,
      error: 'Please enter your full name.',
    };
  }

  if (password.length < 6) {
    return {
      valid: false,
      trimmedEmail,
      trimmedFullName,
      error: 'Password must be at least 6 characters.',
    };
  }

  if (input.mode === 'signup') {
    if (!confirmPassword) {
      return {
        valid: false,
        trimmedEmail,
        trimmedFullName,
        error: 'Please confirm your password.',
      };
    }

    if (password !== confirmPassword) {
      return {
        valid: false,
        trimmedEmail,
        trimmedFullName,
        error: 'Passwords do not match. Please enter the same password in both fields.',
      };
    }
  }

  return {
    valid: true,
    trimmedEmail,
    trimmedFullName,
  };
}

export function isSupabaseFallbackError(err: unknown, mode: 'signin' | 'signup'): boolean {
  const message =
    err instanceof Error
      ? err.message
      : typeof (err as { message?: unknown })?.message === 'string'
      ? String((err as { message: string }).message)
      : String(err ?? '');
  const lower = message.trim().toLowerCase();
  if (!lower) return false;

  const isNetworkUnreachable =
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('fetch failed') ||
    lower.includes('load failed') ||
    lower.includes('enotfound') ||
    lower.includes('econnrefused') ||
    lower.includes('err_name_not_resolved') ||
    lower.includes('err_tunnel_connection_failed');

  if (isNetworkUnreachable) {
    return true;
  }

  if (mode === 'signin' && lower.includes('invalid login credentials')) {
    return true;
  }

  return false;
}

const VALID_LEVELS = new Set<StudentLevel>(['ND1', 'ND2', 'HND1', 'HND2']);

export function buildStudentProfileFromBackendAuth(
  prev: StudentProfile,
  user: BackendAuthUserPayload
): StudentProfile {
  const emailLower = (user.email || '').trim().toLowerCase();
  const isSameEmail = Boolean(emailLower && prev.email?.toLowerCase() === emailLower);
  const mappedRole: StudentProfile['role'] =
    user.role === 'super_admin'
      ? 'super_admin'
      : user.role === 'school_admin' || user.role === 'admin'
      ? 'school_admin'
      : 'student';

  const trimmedLevel = typeof user.level === 'string' ? user.level.trim().toUpperCase() : '';
  const resolvedLevel = VALID_LEVELS.has(trimmedLevel as StudentLevel)
    ? (trimmedLevel as StudentLevel)
    : isSameEmail
    ? prev.level
    : 'ND1';

  return {
    ...prev,
    id: user.uid || String(user.id),
    email: emailLower,
    name:
      user.fullName?.trim() ||
      (isSameEmail && prev.name ? prev.name : '') ||
      emailLower.split('@')[0] ||
      'Wordspring Member',
    role: mappedRole,
    avatarUrl: user.avatarUrl || (isSameEmail ? prev.avatarUrl : ''),
    hasCustomAvatar: Boolean(user.avatarUrl || (isSameEmail && prev.hasCustomAvatar)),
    department: user.department?.trim() || (isSameEmail ? prev.department : prev.department),
    level: resolvedLevel,
    matricNumber:
      user.registrationNumber?.trim() || (isSameEmail ? prev.matricNumber : ''),
    isGoogleSignedIn: true,
    isBanned: false,
    registrationCompleted: isSameEmail ? Boolean(prev.registrationCompleted) : false,
  };
}

