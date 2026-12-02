// ============================================================================
// Gozie Poly Connect — 03_edge_functions.ts
// Supabase Deno Edge Functions:
//   1. initialize-squad-payment
//   2. squad-webhook
//   3. sign-cloudinary-upload
// Deploy each handler under supabase/functions/<name>/index.ts
// ============================================================================

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function toHex(bytes: ArrayBuffer): string {
  return Array.from(new Uint8Array(bytes))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

// ============================================================================
// SUPAVISOR TRANSACTION POOLER (PORT 6543) CONFIG HELPER
// Serverless & Edge Functions connecting directly to Postgres MUST use port 6543
// (?pgbouncer=true) rather than direct session port 5432 to avoid connection exhaustion.
// ============================================================================
export function getSupavisorPoolerUrl(): string | null {
  const configured = Deno.env.get('SUPABASE_DB_POOLER_URL') || Deno.env.get('DATABASE_URL') || '';
  if (!configured) return null;
  if (configured.includes(':5432/')) {
    return configured.replace(':5432/', ':6543/') + (configured.includes('?') ? '&pgbouncer=true' : '?pgbouncer=true');
  }
  return configured.includes('pgbouncer=true')
    ? configured
    : configured + (configured.includes('?') ? '&pgbouncer=true' : '?pgbouncer=true');
}

// ============================================================================
// 1. EDGE FUNCTION: initialize-squad-payment
// Validates authenticated active user, enforces amount >= 100 NGN, and
// initializes a GTCO Squad checkout session with server-controlled metadata.
// ============================================================================
export async function handleInitializeSquadPayment(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return jsonResponse({ error: 'Method not allowed' }, 405);

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return jsonResponse({ error: 'Missing Authorization Bearer token' }, 401);
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
    const squadSecretKey = Deno.env.get('SQUAD_SECRET_KEY');
    const squadBaseUrl = (Deno.env.get('SQUAD_BASE_URL') || 'https://api-d.squadco.com').replace(/\/+$/, '');

    if (!squadSecretKey) {
      return jsonResponse({ error: 'Squad secret key is not configured' }, 503);
    }

    const supabaseUserClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });

    const { data: authData, error: authError } = await supabaseUserClient.auth.getUser();
    if (authError || !authData.user) {
      return jsonResponse({ error: 'Invalid or expired Supabase session' }, 401);
    }

    const { data: profile, error: profileError } = await supabaseUserClient
      .from('profiles')
      .select('id, email, full_name, is_banned')
      .eq('id', authData.user.id)
      .single();

    if (profileError || !profile || profile.is_banned) {
      return jsonResponse({ error: 'Account unavailable or suspended' }, 403);
    }

    const payload = await req.json().catch(() => null);
    const amountNaira = Number(payload?.amount);
    if (!Number.isFinite(amountNaira) || amountNaira < 100 || amountNaira > 5_000_000) {
      return jsonResponse({ error: 'Wallet funding amount must be between ₦100 and ₦5,000,000' }, 400);
    }

    const amountKobo = Math.round(amountNaira * 100);
    const transactionRef = `GPC-WAL-${crypto.randomUUID().replace(/-/g, '').slice(0, 16).toUpperCase()}`;

    const squadResponse = await fetch(`${squadBaseUrl}/transaction/initiate`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${squadSecretKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        email: profile.email,
        amount: amountKobo,
        currency: 'NGN',
        initiate_type: 'inline',
        transaction_ref: transactionRef,
        customer_name: profile.full_name,
        callback_url: typeof payload?.callbackUrl === 'string' && payload.callbackUrl.startsWith('https://')
          ? payload.callbackUrl
          : undefined,
        payment_channels: ['card', 'bank', 'ussd', 'transfer'],
        metadata: {
          user_id: profile.id,
          purpose: 'wallet_funding',
        },
      }),
    });

    const squadJson = await squadResponse.json().catch(() => null);
    if (!squadResponse.ok || !squadJson?.success || !squadJson?.data?.checkout_url) {
      return jsonResponse(
        { error: squadJson?.message || 'Unable to initialize Squad checkout' },
        502
      );
    }

    return jsonResponse({
      success: true,
      checkout_url: squadJson.data.checkout_url,
      transaction_ref: squadJson.data.transaction_ref || transactionRef,
      amount_naira: amountKobo / 100,
    });
  } catch (err) {
    console.error('initialize-squad-payment error:', err);
    return jsonResponse({ error: 'Internal server error' }, 500);
  }
}

// ============================================================================
// 2. EDGE FUNCTION: squad-webhook
// Verifies x-squad-encrypted-body HMAC SHA-512 over raw payload bytes and
// invokes service_role RPC credit_wallet_from_squad (strictly idempotent).
// On transient DB/RPC failure, stores raw payload into failed_webhooks for replay.
// ============================================================================
export async function handleSquadWebhook(req: Request): Promise<Response> {
  if (req.method !== 'POST') return jsonResponse({ error: 'Method not allowed' }, 405);

  const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const squadSecretKey = Deno.env.get('SQUAD_SECRET_KEY');

  let rawBody = '';
  let signatureHeader = '';
  let parsedEvent: Record<string, unknown> | null = null;
  let userId = '';
  let transactionRef = '';
  let amountNaira = 0;

  try {
    if (!squadSecretKey || !serviceRoleKey) {
      return jsonResponse({ error: 'Webhook secrets missing' }, 503);
    }

    signatureHeader = (req.headers.get('x-squad-encrypted-body') || '').trim().toLowerCase();
    if (!signatureHeader) {
      return jsonResponse({ error: 'Missing x-squad-encrypted-body signature' }, 401);
    }

    rawBody = await req.text();
    const key = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(squadSecretKey),
      { name: 'HMAC', hash: 'SHA-512' },
      false,
      ['sign']
    );
    const macBuffer = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(rawBody));
    const expectedHex = toHex(macBuffer).toLowerCase();

    if (!constantTimeEqual(signatureHeader, expectedHex)) {
      return jsonResponse({ error: 'Invalid Squad webhook signature' }, 401);
    }

    parsedEvent = JSON.parse(rawBody);
    const body = (parsedEvent?.Body || parsedEvent?.data || parsedEvent) as Record<string, any>;
    const txStatus = String(body?.transaction_status || '').toLowerCase();

    if (txStatus !== 'success') {
      return jsonResponse({ received: true, credited: false, status: txStatus });
    }

    userId = String(body?.meta?.user_id || body?.metadata?.user_id || '').trim();
    transactionRef = String(body?.transaction_ref || '').trim();
    const amountKobo = Number(body?.amount || body?.transaction_amount || 0);
    amountNaira = Math.round((amountKobo / 100) * 100) / 100;

    if (!userId || !transactionRef || !Number.isFinite(amountNaira) || amountNaira < 100) {
      return jsonResponse({ error: 'Invalid webhook transaction payload' }, 400);
    }

    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false },
    });

    const { data, error } = await supabaseAdmin.rpc('credit_wallet_from_squad', {
      p_user_id: userId,
      p_amount: amountNaira,
      p_reference: transactionRef,
    });

    if (error) {
      console.error('credit_wallet_from_squad RPC failed, saving to failed_webhooks:', error);
      await supabaseAdmin.from('failed_webhooks').insert({
        gateway: 'squad_gtco',
        event_type: 'wallet_funding',
        transaction_ref: transactionRef,
        user_id: userId,
        amount_naira: amountNaira,
        raw_payload: parsedEvent || { rawBody },
        signature_header: signatureHeader,
        error_message: error.message || 'credit_wallet_from_squad RPC failure',
        status: 'pending',
      });
      return jsonResponse({ received: true, queued_for_retry: true }, 202);
    }

    return jsonResponse({ received: true, result: data });
  } catch (err: any) {
    console.error('squad-webhook error:', err);
    if (serviceRoleKey && supabaseUrl && rawBody) {
      try {
        const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
          auth: { persistSession: false },
        });
        await supabaseAdmin.from('failed_webhooks').insert({
          gateway: 'squad_gtco',
          event_type: 'wallet_funding',
          transaction_ref: transactionRef || null,
          user_id: userId || null,
          amount_naira: amountNaira >= 100 ? amountNaira : null,
          raw_payload: parsedEvent || { rawBody },
          signature_header: signatureHeader || null,
          error_message: String(err?.message || err || 'Unhandled webhook exception').slice(0, 500),
          status: 'pending',
        });
      } catch (dlqErr) {
        console.error('Failed to persist dead-letter webhook:', dlqErr);
      }
    }
    return jsonResponse({ error: 'Webhook processing failed' }, 500);
  }
}

// ============================================================================
// 2B. EDGE FUNCTION: replay-failed-webhooks
// Replays up to 20 due records from failed_webhooks via service_role RPC.
// ============================================================================
export async function handleReplayFailedWebhooks(req: Request): Promise<Response> {
  if (req.method !== 'POST') return jsonResponse({ error: 'Method not allowed' }, 405);

  const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const authHeader = req.headers.get('Authorization') || '';
  if (!serviceRoleKey || authHeader !== `Bearer ${serviceRoleKey}`) {
    return jsonResponse({ error: 'Forbidden' }, 403);
  }

  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false },
  });

  const { data: dueRows, error } = await supabaseAdmin
    .from('failed_webhooks')
    .select('id')
    .in('status', ['pending', 'retrying'])
    .lte('next_retry_at', new Date().toISOString())
    .order('created_at', { ascending: true })
    .limit(20);

  if (error) {
    return jsonResponse({ error: error.message }, 500);
  }

  const results = [];
  for (const row of dueRows || []) {
    const { data: replayRes } = await supabaseAdmin.rpc('replay_failed_squad_webhook', {
      p_failed_id: row.id,
    });
    results.push({ id: row.id, result: replayRes });
  }

  return jsonResponse({ processed: results.length, results });
}

// ============================================================================
// 3. EDGE FUNCTION: sign-cloudinary-upload
// Verifies JWT + active non-banned profile, validates MIME type & byte size
// (5MB images / 50MB videos), and returns a short-lived Cloudinary signature.
// ============================================================================
const ALLOWED_IMAGE_MIME = new Set(['image/jpeg', 'image/png', 'image/webp']);
const ALLOWED_VIDEO_MIME = new Set(['video/mp4', 'video/quicktime']);
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_VIDEO_BYTES = 50 * 1024 * 1024;

export async function handleSignCloudinaryUpload(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return jsonResponse({ error: 'Method not allowed' }, 405);

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return jsonResponse({ error: 'Authentication required' }, 401);
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
    const cloudName = Deno.env.get('CLOUDINARY_CLOUD_NAME');
    const apiKey = Deno.env.get('CLOUDINARY_API_KEY');
    const apiSecret = Deno.env.get('CLOUDINARY_API_SECRET');

    if (!cloudName || !apiKey || !apiSecret) {
      return jsonResponse({ error: 'Cloudinary credentials are not configured' }, 503);
    }

    const supabaseUserClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });

    const { data: authData, error: authError } = await supabaseUserClient.auth.getUser();
    if (authError || !authData.user) {
      return jsonResponse({ error: 'Invalid or expired session' }, 401);
    }

    const { data: profile, error: profileError } = await supabaseUserClient
      .from('profiles')
      .select('id, is_banned')
      .eq('id', authData.user.id)
      .single();

    if (profileError || !profile || profile.is_banned) {
      return jsonResponse({ error: 'User is suspended from uploading media' }, 403);
    }

    const body = await req.json().catch(() => null);
    const mimeType = String(body?.mimeType || '').trim().toLowerCase();
    const fileSize = Number(body?.fileSize || 0);
    const purpose = String(body?.purpose || 'campus_media').trim().toLowerCase();

    let resourceType: 'image' | 'video';
    let allowedFormats: string;

    if (ALLOWED_IMAGE_MIME.has(mimeType)) {
      if (!Number.isFinite(fileSize) || fileSize <= 0 || fileSize > MAX_IMAGE_BYTES) {
        return jsonResponse({ error: 'Images must be between 1 byte and 5MB' }, 400);
      }
      resourceType = 'image';
      allowedFormats = 'jpg,jpeg,png,webp';
    } else if (ALLOWED_VIDEO_MIME.has(mimeType)) {
      if (!Number.isFinite(fileSize) || fileSize <= 0 || fileSize > MAX_VIDEO_BYTES) {
        return jsonResponse({ error: 'Videos must be between 1 byte and 50MB' }, 400);
      }
      resourceType = 'video';
      allowedFormats = 'mp4,mov';
    } else {
      return jsonResponse(
        { error: 'Unsupported file type. Allowed: JPEG, PNG, WebP (5MB) or MP4, MOV (50MB).' },
        400
      );
    }

    const safePurpose = ['avatar', 'product', 'video', 'ad', 'news', 'dispute'].includes(purpose)
      ? purpose
      : 'campus_media';
    const folder = `gozie-poly/${safePurpose}/${profile.id}`;
    const timestamp = Math.floor(Date.now() / 1000);

    // Cloudinary requires alphabetical sorting of signed parameters + appending apiSecret
    const paramsToSign: Record<string, string | number> = {
      allowed_formats: allowedFormats,
      folder,
      timestamp,
    };

    const signString = Object.keys(paramsToSign)
      .sort()
      .map((k) => `${k}=${paramsToSign[k]}`)
      .join('&') + apiSecret;

    const digest = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(signString));
    const signature = toHex(digest);

    return jsonResponse({
      success: true,
      cloudName,
      apiKey,
      signature,
      timestamp,
      folder,
      allowedFormats,
      resourceType,
      uploadUrl: `https://api.cloudinary.com/v1_1/${cloudName}/${resourceType}/upload`,
    });
  } catch (err) {
    console.error('sign-cloudinary-upload error:', err);
    return jsonResponse({ error: 'Failed to generate upload signature' }, 500);
  }
}

// Standalone Deno entrypoint router (supports deploying single or per-function)
if (import.meta.main) {
  Deno.serve(async (req: Request) => {
    const pathname = new URL(req.url).pathname;
    if (pathname.endsWith('/initialize-squad-payment')) return handleInitializeSquadPayment(req);
    if (pathname.endsWith('/squad-webhook')) return handleSquadWebhook(req);
    if (pathname.endsWith('/replay-failed-webhooks')) return handleReplayFailedWebhooks(req);
    if (pathname.endsWith('/sign-cloudinary-upload')) return handleSignCloudinaryUpload(req);
    return jsonResponse({ error: 'Unknown Edge Function route' }, 404);
  });
}
