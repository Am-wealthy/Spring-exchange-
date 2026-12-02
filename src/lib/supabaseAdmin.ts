import { createClient, SupabaseClient } from '@supabase/supabase-js';

let cachedAdmin: SupabaseClient | null = null;
let cachedAnon: SupabaseClient | null = null;
let bucketEnsured = false;

export const CAMPUS_MEDIA_BUCKET = 'campus-media';

export function getSupabaseConfig() {
  const url = (
    process.env.SUPABASE_URL ||
    process.env.VITE_SUPABASE_URL ||
    'https://staibouotybccefsayot.supabase.co'
  )
    .trim()
    .replace(/\/+$/, '');
  const anonKey = (
    process.env.SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    ''
  ).trim();
  const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  return { url, anonKey, serviceRoleKey };
}

export function isSupabaseAdminConfigured(): boolean {
  const { url, serviceRoleKey } = getSupabaseConfig();
  return Boolean(
    url &&
      serviceRoleKey &&
      serviceRoleKey !== 'MY_SUPABASE_SERVICE_ROLE_KEY' &&
      !serviceRoleKey.includes('MY_')
  );
}

export function getSupabaseAdmin(): SupabaseClient | null {
  if (!isSupabaseAdminConfigured()) return null;
  if (!cachedAdmin) {
    const { url, serviceRoleKey } = getSupabaseConfig();
    cachedAdmin = createClient(url, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
  }
  return cachedAdmin;
}

export function getSupabaseServerAnon(): SupabaseClient | null {
  const { url, anonKey } = getSupabaseConfig();
  if (!url || !anonKey) return null;
  if (!cachedAnon) {
    cachedAnon = createClient(url, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
  }
  return cachedAnon;
}

const ALLOWED_CAMPUS_MEDIA_MIMES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'video/mp4',
  'video/quicktime',
  'video/webm',
  'video/x-m4v',
  'video/3gpp',
];

export async function ensureCampusMediaBucket(): Promise<boolean> {
  if (bucketEnsured) return true;
  const admin = getSupabaseAdmin();
  if (!admin) return false;
  try {
    const bucketOptions = {
      public: true,
      fileSizeLimit: 50 * 1024 * 1024,
      allowedMimeTypes: ALLOWED_CAMPUS_MEDIA_MIMES,
    };
    const { data: buckets, error: listErr } = await admin.storage.listBuckets();
    if (!listErr && Array.isArray(buckets)) {
      const existing = buckets.find(
        (b) => b.id === CAMPUS_MEDIA_BUCKET || b.name === CAMPUS_MEDIA_BUCKET
      );
      if (existing) {
        await admin.storage.updateBucket(CAMPUS_MEDIA_BUCKET, bucketOptions);
        bucketEnsured = true;
        return true;
      }
    }
    const { error: createErr } = await admin.storage.createBucket(CAMPUS_MEDIA_BUCKET, bucketOptions);
    if (!createErr || /already exists/i.test(createErr.message || '')) {
      await admin.storage.updateBucket(CAMPUS_MEDIA_BUCKET, bucketOptions).catch(() => null);
      bucketEnsured = true;
      return true;
    }
  } catch (err) {
    console.warn('Supabase bucket setup notice:', err);
  }
  return false;
}

export async function ensureSupabaseUserAndSession(params: {
  email: string;
  fullName?: string;
  avatarUrl?: string;
}) {
  const admin = getSupabaseAdmin();
  const anon = getSupabaseServerAnon();
  if (!admin || !anon) {
    throw new Error('Supabase server credentials are not configured.');
  }

  const cleanEmail = params.email.trim().toLowerCase();
  const cleanName = (params.fullName || cleanEmail.split('@')[0] || 'Wordspring Member')
    .trim()
    .slice(0, 120);

  let linkResult = await admin.auth.admin.generateLink({
    type: 'magiclink',
    email: cleanEmail,
  });

  if (linkResult.error || !linkResult.data?.properties?.hashed_token) {
    const createRes = await admin.auth.admin.createUser({
      email: cleanEmail,
      email_confirm: true,
      user_metadata: {
        full_name: cleanName,
        name: cleanName,
        ...(params.avatarUrl ? { avatar_url: params.avatarUrl } : {}),
      },
    });
    if (createRes.error && !/already.*registered|exists/i.test(createRes.error.message || '')) {
      throw new Error(createRes.error.message || 'Could not provision Supabase member account.');
    }
    linkResult = await admin.auth.admin.generateLink({
      type: 'magiclink',
      email: cleanEmail,
    });
  }

  const hashedToken = linkResult.data?.properties?.hashed_token;
  if (linkResult.error || !hashedToken) {
    throw new Error(linkResult.error?.message || 'Could not generate Supabase auth session.');
  }

  const { data: otpData, error: otpError } = await anon.auth.verifyOtp({
    token_hash: hashedToken,
    type: 'magiclink',
  });

  if (otpError || !otpData?.session || !otpData?.user) {
    throw new Error(otpError?.message || 'Could not verify Supabase session.');
  }

  // Ensure profile row exists in public.profiles
  const userId = otpData.user.id;
  await admin
    .from('profiles')
    .upsert(
      {
        id: userId,
        email: cleanEmail,
        full_name:
          (otpData.user.user_metadata?.full_name as string) ||
          (otpData.user.user_metadata?.name as string) ||
          cleanName,
      },
      { onConflict: 'id', ignoreDuplicates: true }
    );

  return {
    session: {
      access_token: otpData.session.access_token,
      refresh_token: otpData.session.refresh_token,
    },
    user: otpData.user,
  };
}

export async function getSupabaseAvatarOverrides(): Promise<Record<string, string>> {
  const admin = getSupabaseAdmin();
  if (!admin) return {};
  const overrides: Record<string, string> = {};

  try {
    const [{ data: usersData }, { data: pubData }] = await Promise.all([
      admin.auth.admin.listUsers({ perPage: 500 }),
      admin.from('public_profiles').select('id, full_name, avatar_url').limit(500),
    ]);

    if (Array.isArray(pubData)) {
      for (const row of pubData as Array<{ id: string; full_name: string | null; avatar_url: string | null }>) {
        if (row.avatar_url) {
          overrides[`id:${row.id}`] = row.avatar_url;
          if (row.full_name?.trim()) {
            overrides[`name:${row.full_name.trim().toLowerCase()}`] = row.avatar_url;
          }
        }
      }
    }

    if (Array.isArray(usersData?.users)) {
      for (const u of usersData.users) {
        const metaAvatar =
          (typeof u.user_metadata?.avatar_url === 'string' && u.user_metadata.avatar_url.trim()) ||
          '';
        if (metaAvatar) {
          overrides[`id:${u.id}`] = metaAvatar;
          const displayName =
            (typeof u.user_metadata?.full_name === 'string' && u.user_metadata.full_name.trim()) ||
            (typeof u.user_metadata?.name === 'string' && u.user_metadata.name.trim()) ||
            '';
          if (displayName) {
            overrides[`name:${displayName.toLowerCase()}`] = metaAvatar;
          }
        }
      }
    }
  } catch (err) {
    console.warn('Supabase avatar map notice:', err);
  }

  return overrides;
}
