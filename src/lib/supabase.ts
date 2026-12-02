import { createClient } from '@supabase/supabase-js';
import { auth as firebaseAuth } from './firebase';

export const SUPABASE_URL =
  import.meta.env.VITE_SUPABASE_URL || 'https://staibouotybccefsayot.supabase.co';

export const SUPABASE_ANON_KEY =
  import.meta.env.VITE_SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InN0YWlib3VvdHliY2NlZnNheW90Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTQ2MDk4NzEsImV4cCI6MjExMDE4NTg3MX0.ZooHjjAK0kOFa-6qZamh1v-X9I560PLj8xaXiuyQYwM';

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isUuid(value: string | null | undefined): boolean {
  return typeof value === 'string' && UUID_REGEX.test(value.trim());
}

export function isCloudinaryHttpsUrl(value: string | null | undefined): boolean {
  return typeof value === 'string' && /^https:\/\/(res\.)?cloudinary\.com\//i.test(value.trim());
}

export function isTrustedMediaHttpsUrl(value: string | null | undefined): boolean {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  return (
    /^https:\/\/(res\.)?cloudinary\.com\//i.test(trimmed) ||
    /^https:\/\/[a-z0-9-]+\.supabase\.co\/storage\/v1\/object\/public\//i.test(trimmed)
  );
}

export async function getSupabaseAccessToken(): Promise<string | null> {
  try {
    const { data } = await supabase.auth.getSession();
    if (data.session?.access_token) {
      return data.session.access_token;
    }
    const uid = await ensureAuthenticatedSupabaseUid();
    if (!uid) return null;
    const { data: refreshed } = await supabase.auth.getSession();
    return refreshed.session?.access_token ?? null;
  } catch {
    return null;
  }
}

/**
 * Ensures an active Supabase auth UID exists before database writes.
 * If the Supabase session expired or was not yet bridged after Google sign-in,
 * transparently bridges the active Firebase user into a real Supabase session.
 */
export async function ensureAuthenticatedSupabaseUid(): Promise<string | null> {
  try {
    const { data } = await supabase.auth.getSession();
    if (data.session?.user?.id) {
      return data.session.user.id;
    }

    const { data: refreshData } = await supabase.auth.refreshSession().catch(() => ({
      data: { session: null },
    }));
    if (refreshData?.session?.user?.id) {
      return refreshData.session.user.id;
    }

    const fbUser = firebaseAuth.currentUser;
    if (fbUser?.email) {
      const idToken = await fbUser.getIdToken(true);
      const bridged = await bridgeGoogleTokenToSupabaseSession(idToken);
      if (bridged.bridged && bridged.user?.id) {
        return bridged.user.id;
      }
    }
  } catch {
    // Non-fatal: caller will prompt user to re-authenticate
  }
  return null;
}

export async function isGoogleOAuthProviderEnabled(): Promise<boolean> {
  try {
    const res = await fetch(`${SUPABASE_URL.replace(/\/+$/, '')}/auth/v1/settings`, {
      headers: {
        apikey: SUPABASE_ANON_KEY,
      },
    });
    if (!res.ok) return true;
    const data = (await res.json()) as { external?: { google?: boolean } };
    return data?.external?.google === true;
  } catch {
    return true;
  }
}

export async function signInWithSupabaseGoogle(redirectTo?: string): Promise<void> {
  const googleEnabled = await isGoogleOAuthProviderEnabled();
  if (!googleEnabled) {
    throw new Error(
      'Google OAuth is not enabled on this Supabase project yet. Use Email & Password below or enable Google in Supabase Auth -> Providers.'
    );
  }

  const targetUrl =
    redirectTo || (typeof window !== 'undefined' ? window.location.origin + window.location.pathname : undefined);
  const { error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: targetUrl,
      queryParams: {
        prompt: 'select_account',
      },
    },
  });
  if (error) {
    throw error;
  }
}

export async function signInWithSupabasePassword(email: string, password: string) {
  const { data, error } = await supabase.auth.signInWithPassword({
    email: email.trim().toLowerCase(),
    password,
  });
  if (error) {
    throw error;
  }
  return data;
}

export async function signUpWithSupabasePassword(
  email: string,
  password: string,
  fullName: string
) {
  const { data, error } = await supabase.auth.signUp({
    email: email.trim().toLowerCase(),
    password,
    options: {
      data: {
        full_name: fullName.trim() || email.split('@')[0],
      },
    },
  });
  if (error) {
    throw error;
  }
  return data;
}

export async function signOutSupabase(): Promise<void> {
  const { error } = await supabase.auth.signOut();
  if (error) {
    throw error;
  }
}

export function getEdgeFunctionUrl(functionName: string): string {
  return `${SUPABASE_URL.replace(/\/+$/, '')}/functions/v1/${functionName}`;
}

export function createIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  // Fallback RFC4122 v4 UUID
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = Math.floor(Math.random() * 16);
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export async function bridgeGoogleTokenToSupabaseSession(idToken: string): Promise<{
  user: { id: string; email?: string; user_metadata?: Record<string, any> } | null;
  bridged: boolean;
}> {
  if (!idToken) return { user: null, bridged: false };
  try {
    const res = await fetch('/api/supabase/bridge-session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.success || !data?.session?.access_token || !data?.session?.refresh_token) {
      return { user: null, bridged: false };
    }
    const { data: setSessionData, error } = await supabase.auth.setSession({
      access_token: data.session.access_token,
      refresh_token: data.session.refresh_token,
    });
    if (error || !setSessionData?.user) {
      return { user: null, bridged: false };
    }
    return { user: setSessionData.user, bridged: true };
  } catch {
    return { user: null, bridged: false };
  }
}
