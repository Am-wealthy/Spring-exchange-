-- ============================================================================
-- Gozie Poly Connect — 07_submit_paid_ad_fix.sql
-- Fixes missing `public.submit_paid_ad(..., p_idempotency_key)` in PostgREST
-- schema cache, supports BOTH Cloudinary & Supabase Storage (`campus-media`)
-- HTTPS URLs, ensures `ads.idempotency_key` & `profiles.deleted_at` exist,
-- and refreshes PostgREST schema cache immediately.
-- Safe to run multiple times (idempotent) in Supabase SQL Editor.
-- ============================================================================

-- 1. Ensure prerequisite columns & wallet row exist (safe if older scripts ran partially)
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz;

ALTER TABLE public.ads
  ADD COLUMN IF NOT EXISTS idempotency_key uuid;

INSERT INTO public.platform_revenue_wallet (id, balance, total_commissions, total_ad_revenue)
VALUES (1, 0.00, 0.00, 0.00)
ON CONFLICT (id) DO NOTHING;

-- 2. Ensure `ads` constraints allow both statuses ('completed') and Campus Storage URLs
ALTER TABLE public.ads DROP CONSTRAINT IF EXISTS ads_status_check;
ALTER TABLE public.ads
  ADD CONSTRAINT ads_status_check CHECK (
    status IN ('pending_approval', 'approved', 'rejected', 'expired', 'completed')
  );

DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.ads'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%media_url%'
  LOOP
    EXECUTE format('ALTER TABLE public.ads DROP CONSTRAINT IF EXISTS %I', r.conname);
  END LOOP;
END;
$$;

ALTER TABLE public.ads
  ADD CONSTRAINT ads_media_url_check
  CHECK (
    media_url ~* '^https://(res\.)?cloudinary\.com/'
    OR media_url ~* '^https://[a-z0-9-]+\.supabase\.co/storage/v1/object/public/'
  );

CREATE UNIQUE INDEX IF NOT EXISTS uq_ads_advertiser_idempotency
  ON public.ads(advertiser_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- 3. Drop old 6-arg / 7-arg overloads so PostgREST resolves a single unambiguous RPC
DROP FUNCTION IF EXISTS public.submit_paid_ad(text, text, text, text, text, integer);
DROP FUNCTION IF EXISTS public.submit_paid_ad(text, text, text, text, text, integer, uuid);

-- 4. Recreate 7-parameter submit_paid_ad (with DEFAULT NULL on p_idempotency_key)
CREATE OR REPLACE FUNCTION public.submit_paid_ad(
  p_title text,
  p_caption text,
  p_media_type text,
  p_media_url text,
  p_target_link text,
  p_duration_days integer,
  p_idempotency_key uuid DEFAULT NULL
)
RETURNS public.ads
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_student public.profiles;
  v_existing public.ads;
  v_super_admin_id uuid;
  v_daily_rate numeric(12,2) := 1000.00;
  v_total_cost numeric(12,2);
  v_effective_key uuid := COALESCE(p_idempotency_key, gen_random_uuid());
  v_ad public.ads;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF NOT public.is_user_active(v_uid) THEN
    RAISE EXCEPTION 'Account suspended';
  END IF;

  IF p_title IS NULL OR char_length(btrim(p_title)) < 3 THEN
    RAISE EXCEPTION 'Ad title must be at least 3 characters';
  END IF;

  IF p_duration_days IS NULL OR p_duration_days < 1 OR p_duration_days > 30 THEN
    RAISE EXCEPTION 'Ad duration_days must be between 1 and 30';
  END IF;

  IF p_media_type NOT IN ('image', 'video') THEN
    RAISE EXCEPTION 'media_type must be image or video';
  END IF;

  IF p_media_url IS NULL OR (
    p_media_url !~* '^https://(res\.)?cloudinary\.com/'
    AND p_media_url !~* '^https://[a-z0-9-]+\.supabase\.co/storage/v1/object/public/'
  ) THEN
    RAISE EXCEPTION 'Ad media_url must be a valid Cloudinary or Campus Storage HTTPS URL';
  END IF;

  IF p_idempotency_key IS NOT NULL THEN
    SELECT * INTO v_existing
    FROM public.ads
    WHERE advertiser_id = v_uid
      AND idempotency_key = p_idempotency_key
    LIMIT 1;

    IF FOUND THEN
      RETURN v_existing;
    END IF;
  END IF;

  SET LOCAL lock_timeout = '3s';

  v_total_cost := ROUND(p_duration_days * v_daily_rate, 2);

  SELECT id INTO v_super_admin_id
  FROM public.profiles
  WHERE role = 'super_admin' AND NOT is_banned
  ORDER BY created_at ASC
  LIMIT 1;

  SELECT * INTO v_student
  FROM public.profiles
  WHERE id = v_uid
    AND deleted_at IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Student profile not found';
  END IF;

  IF v_student.wallet_balance < v_total_cost THEN
    RAISE EXCEPTION 'Insufficient balance';
  END IF;

  PERFORM 1 FROM public.platform_revenue_wallet WHERE id = 1 FOR UPDATE;

  UPDATE public.profiles
  SET wallet_balance = wallet_balance - v_total_cost,
      updated_at = now()
  WHERE id = v_uid;

  UPDATE public.platform_revenue_wallet
  SET balance = balance + v_total_cost,
      total_ad_revenue = total_ad_revenue + v_total_cost,
      updated_at = now()
  WHERE id = 1;

  INSERT INTO public.ads (
    advertiser_id,
    title,
    caption,
    media_type,
    media_url,
    target_link,
    duration_days,
    amount_paid,
    status,
    idempotency_key
  )
  VALUES (
    v_uid,
    left(btrim(p_title), 140),
    left(btrim(COALESCE(p_caption, '')), 1000),
    p_media_type,
    btrim(p_media_url),
    left(btrim(COALESCE(p_target_link, '')), 500),
    p_duration_days,
    v_total_cost,
    'pending_approval',
    v_effective_key
  )
  RETURNING * INTO v_ad;

  INSERT INTO public.wallet_transactions (user_id, type, category, amount, reference, status, metadata)
  VALUES (
    v_uid,
    'debit',
    'ad_payment',
    v_total_cost,
    'AD-' || v_ad.id::text,
    'success',
    jsonb_build_object('ad_id', v_ad.id, 'duration_days', p_duration_days, 'idempotency_key', v_effective_key)
  );

  IF v_super_admin_id IS NOT NULL THEN
    INSERT INTO public.wallet_transactions (user_id, type, category, amount, reference, status, metadata)
    VALUES (
      v_super_admin_id,
      'credit',
      'ad_payment',
      v_total_cost,
      'AD-REV-' || v_ad.id::text,
      'success',
      jsonb_build_object('ad_id', v_ad.id, 'advertiser_id', v_uid)
    );
  END IF;

  RETURN v_ad;
EXCEPTION
  WHEN unique_violation THEN
    IF p_idempotency_key IS NOT NULL THEN
      SELECT * INTO v_existing
      FROM public.ads
      WHERE advertiser_id = v_uid
        AND idempotency_key = p_idempotency_key
      LIMIT 1;
      IF FOUND THEN
        RETURN v_existing;
      END IF;
    END IF;
    RAISE;
  WHEN lock_not_available OR query_canceled THEN
    RAISE EXCEPTION 'High traffic, please retry';
END;
$$;

REVOKE ALL ON FUNCTION public.submit_paid_ad(text, text, text, text, text, integer, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_paid_ad(text, text, text, text, text, integer, uuid) TO authenticated;

-- 5. Force PostgREST to reload its schema cache immediately
NOTIFY pgrst, 'reload schema';
