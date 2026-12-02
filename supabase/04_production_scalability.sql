-- ============================================================================
-- Gozie Poly Connect — 04_production_scalability.sql
-- Section 7: Production Scalability, Reliability, Concurrency & Auditability
-- Target: Supabase (PostgreSQL 15+ / Supavisor / pg_cron)
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. SOFT DELETES (deleted_at) ON PRODUCTS, VIDEOS & PROFILES
-- ----------------------------------------------------------------------------
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz;

ALTER TABLE public.videos
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz;

-- Update active views to filter out soft-deleted records
CREATE OR REPLACE VIEW public.flash_drops
WITH (security_invoker = true) AS
SELECT *
FROM public.products
WHERE is_flash_drop = true
  AND is_active = true
  AND deleted_at IS NULL
  AND stock_quantity > 0
  AND expires_at > now();

CREATE OR REPLACE VIEW public.public_profiles
WITH (security_invoker = false) AS
SELECT id, full_name, avatar_url, avatar_public_id
FROM public.profiles
WHERE NOT is_banned
  AND deleted_at IS NULL;

-- Update RLS policies so soft-deleted records are hidden from public feeds
DROP POLICY IF EXISTS profiles_anon_select ON public.profiles;
CREATE POLICY profiles_anon_select ON public.profiles
  FOR SELECT TO anon
  USING (NOT is_banned AND deleted_at IS NULL);

DROP POLICY IF EXISTS profiles_auth_select ON public.profiles;
CREATE POLICY profiles_auth_select ON public.profiles
  FOR SELECT TO authenticated
  USING (
    (auth.uid() = id AND deleted_at IS NULL)
    OR public.get_user_role(auth.uid()) = 'super_admin'
    OR (NOT is_banned AND deleted_at IS NULL)
  );

DROP POLICY IF EXISTS products_anon_select_active ON public.products;
CREATE POLICY products_anon_select_active ON public.products
  FOR SELECT TO anon
  USING (
    is_active = true
    AND deleted_at IS NULL
    AND (NOT is_flash_drop OR expires_at > now())
  );

DROP POLICY IF EXISTS products_auth_select ON public.products;
CREATE POLICY products_auth_select ON public.products
  FOR SELECT TO authenticated
  USING (
    (is_active = true AND deleted_at IS NULL AND (NOT is_flash_drop OR expires_at > now()))
    OR (auth.uid() = seller_id AND deleted_at IS NULL)
    OR public.get_user_role(auth.uid()) IN ('school_admin', 'super_admin')
  );

DROP POLICY IF EXISTS videos_public_select ON public.videos;
CREATE POLICY videos_public_select ON public.videos
  FOR SELECT TO anon, authenticated
  USING (deleted_at IS NULL);

-- Revoke hard DELETE privileges on audited tables so order receipts & evidence stay intact
REVOKE DELETE ON public.products FROM anon, authenticated;
REVOKE DELETE ON public.videos FROM anon, authenticated;
REVOKE DELETE ON public.profiles FROM anon, authenticated;

-- Soft-delete SECURITY DEFINER RPCs
CREATE OR REPLACE FUNCTION public.soft_delete_product(p_product_id uuid)
RETURNS public.products
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller uuid := auth.uid();
  v_role text := public.get_user_role(v_caller);
  v_product public.products;
BEGIN
  IF v_caller IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  UPDATE public.products
  SET deleted_at = now(),
      is_active = false,
      updated_at = now()
  WHERE id = p_product_id
    AND deleted_at IS NULL
    AND (seller_id = v_caller OR v_role IN ('school_admin', 'super_admin'))
  RETURNING * INTO v_product;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Product not found or unauthorized';
  END IF;

  RETURN v_product;
END;
$$;

REVOKE ALL ON FUNCTION public.soft_delete_product(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.soft_delete_product(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.soft_delete_video(p_video_id uuid)
RETURNS public.videos
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller uuid := auth.uid();
  v_role text := public.get_user_role(v_caller);
  v_video public.videos;
BEGIN
  IF v_caller IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  UPDATE public.videos
  SET deleted_at = now()
  WHERE id = p_video_id
    AND deleted_at IS NULL
    AND (uploader_id = v_caller OR v_role IN ('school_admin', 'super_admin'))
  RETURNING * INTO v_video;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Video not found or unauthorized';
  END IF;

  RETURN v_video;
END;
$$;

REVOKE ALL ON FUNCTION public.soft_delete_video(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.soft_delete_video(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.soft_delete_profile(p_target_user_id uuid)
RETURNS public.profiles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller uuid := auth.uid();
  v_role text := public.get_user_role(v_caller);
  v_profile public.profiles;
BEGIN
  IF v_caller IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF v_caller <> p_target_user_id AND v_role <> 'super_admin' THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;

  UPDATE public.profiles
  SET deleted_at = now(),
      is_banned = true,
      updated_at = now()
  WHERE id = p_target_user_id
    AND deleted_at IS NULL
  RETURNING * INTO v_profile;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Profile not found';
  END IF;

  RETURN v_profile;
END;
$$;

REVOKE ALL ON FUNCTION public.soft_delete_profile(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.soft_delete_profile(uuid) TO authenticated;

-- ----------------------------------------------------------------------------
-- 2. COMPOSITE B-TREE INDEXES FOR HIGH-TRAFFIC FILTERS & SORTS
-- ----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_products_active_created
  ON public.products(is_active, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_flash_drops_active_expires
  ON public.products(is_flash_drop, expires_at)
  WHERE is_flash_drop = true;

CREATE INDEX IF NOT EXISTS idx_orders_buyer_status
  ON public.orders(buyer_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_orders_seller_status
  ON public.orders(seller_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_notifications_user_unread
  ON public.notifications(user_id, is_read, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_videos_active_created
  ON public.videos(created_at DESC)
  WHERE deleted_at IS NULL;

-- ----------------------------------------------------------------------------
-- 3. STATUS EXTENSIONS FOR CRON CLEANUP & IDEMPOTENCY KEYS
-- ----------------------------------------------------------------------------
ALTER TABLE public.orders DROP CONSTRAINT IF EXISTS orders_status_check;
ALTER TABLE public.orders
  ADD CONSTRAINT orders_status_check CHECK (
    status IN (
      'pending_payment',
      'paid',
      'preparing',
      'shipped',
      'delivered_by_vendor',
      'completed',
      'disputed',
      'refunded',
      'expired'
    )
  );

ALTER TABLE public.skill_bookings DROP CONSTRAINT IF EXISTS skill_bookings_status_check;
ALTER TABLE public.skill_bookings
  ADD CONSTRAINT skill_bookings_status_check CHECK (
    status IN ('pending_payment', 'paid', 'in_progress', 'completed', 'disputed', 'refunded', 'expired')
  );

ALTER TABLE public.ads DROP CONSTRAINT IF EXISTS ads_status_check;
ALTER TABLE public.ads
  ADD CONSTRAINT ads_status_check CHECK (
    status IN ('pending_approval', 'approved', 'rejected', 'expired', 'completed')
  );

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS idempotency_key uuid;

ALTER TABLE public.skill_bookings
  ADD COLUMN IF NOT EXISTS idempotency_key uuid;

ALTER TABLE public.ads
  ADD COLUMN IF NOT EXISTS idempotency_key uuid;

CREATE UNIQUE INDEX IF NOT EXISTS uq_orders_buyer_idempotency
  ON public.orders(buyer_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_skill_bookings_buyer_idempotency
  ON public.skill_bookings(buyer_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_ads_advertiser_idempotency
  ON public.ads(advertiser_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- ----------------------------------------------------------------------------
-- 4. FAILED WEBHOOKS DEAD-LETTER TABLE & SAFE REPLAY
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.failed_webhooks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  gateway text NOT NULL DEFAULT 'squad_gtco',
  event_type text NOT NULL DEFAULT 'wallet_funding',
  transaction_ref text,
  user_id uuid,
  amount_naira numeric(12,2),
  raw_payload jsonb NOT NULL,
  signature_header text,
  error_message text NOT NULL,
  retry_count integer NOT NULL DEFAULT 0 CHECK (retry_count >= 0),
  max_retries integer NOT NULL DEFAULT 5 CHECK (max_retries >= 1),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'retrying', 'resolved', 'exhausted')),
  next_retry_at timestamptz NOT NULL DEFAULT now() + interval '5 minutes',
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_failed_webhooks_pending
  ON public.failed_webhooks(status, next_retry_at)
  WHERE status IN ('pending', 'retrying');

REVOKE ALL ON public.failed_webhooks FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.failed_webhooks TO authenticated;
ALTER TABLE public.failed_webhooks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS failed_webhooks_super_admin_select ON public.failed_webhooks;
CREATE POLICY failed_webhooks_super_admin_select ON public.failed_webhooks
  FOR SELECT TO authenticated
  USING (public.get_user_role(auth.uid()) = 'super_admin');

CREATE OR REPLACE FUNCTION public.replay_failed_squad_webhook(p_failed_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_row public.failed_webhooks;
  v_res jsonb;
BEGIN
  SELECT * INTO v_row
  FROM public.failed_webhooks
  WHERE id = p_failed_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Dead-letter webhook record not found';
  END IF;

  IF v_row.status = 'resolved' THEN
    RETURN jsonb_build_object('success', true, 'already_resolved', true);
  END IF;

  IF v_row.user_id IS NULL OR v_row.amount_naira IS NULL OR v_row.transaction_ref IS NULL THEN
    UPDATE public.failed_webhooks
    SET status = 'exhausted',
        error_message = 'Missing user_id, amount_naira, or transaction_ref for replay',
        updated_at = now()
    WHERE id = p_failed_id;
    RETURN jsonb_build_object('success', false, 'error', 'Invalid replay metadata');
  END IF;

  v_res := public.credit_wallet_from_squad(v_row.user_id, v_row.amount_naira, v_row.transaction_ref);

  UPDATE public.failed_webhooks
  SET status = 'resolved',
      resolved_at = now(),
      updated_at = now()
  WHERE id = p_failed_id;

  RETURN jsonb_build_object('success', true, 'replayed', true, 'credit_result', v_res);
EXCEPTION
  WHEN OTHERS THEN
    UPDATE public.failed_webhooks
    SET retry_count = retry_count + 1,
        status = CASE WHEN retry_count + 1 >= max_retries THEN 'exhausted' ELSE 'pending' END,
        error_message = left(SQLERRM, 500),
        next_retry_at = now() + make_interval(mins => LEAST(60, (retry_count + 1) * 5)),
        updated_at = now()
    WHERE id = p_failed_id;
    RETURN jsonb_build_object('success', false, 'error', SQLERRM);
END;
$$;

REVOKE ALL ON FUNCTION public.replay_failed_squad_webhook(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.replay_failed_squad_webhook(uuid) TO service_role;

-- ----------------------------------------------------------------------------
-- 5. HIGH-CONCURRENCY LOCK TIMEOUT ('3s') + IDEMPOTENT CHECKOUT / BOOKING / AD RPCs
-- ----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.checkout_satchel_item(uuid, integer, text);

CREATE OR REPLACE FUNCTION public.checkout_satchel_item(
  p_product_id uuid,
  p_quantity integer,
  p_delivery_location text DEFAULT '',
  p_idempotency_key uuid DEFAULT NULL
)
RETURNS public.orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_buyer_id uuid := auth.uid();
  v_buyer public.profiles;
  v_product public.products;
  v_existing public.orders;
  v_unit_price numeric(12,2);
  v_total_amount numeric(12,2);
  v_order_number text;
  v_order public.orders;
BEGIN
  IF v_buyer_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required: Sign in before checking out';
  END IF;

  IF p_idempotency_key IS NULL THEN
    RAISE EXCEPTION 'idempotency_key (UUID) is required for checkout';
  END IF;

  IF NOT public.is_user_active(v_buyer_id) THEN
    RAISE EXCEPTION 'Account suspended';
  END IF;

  IF p_quantity IS NULL OR p_quantity < 1 THEN
    RAISE EXCEPTION 'Quantity must be at least 1';
  END IF;

  -- Idempotency fast-path: return existing order on mobile network retry
  SELECT * INTO v_existing
  FROM public.orders
  WHERE buyer_id = v_buyer_id
    AND idempotency_key = p_idempotency_key
  LIMIT 1;

  IF FOUND THEN
    RETURN v_existing;
  END IF;

  -- Fail gracefully instead of hanging connections during Flash Drop stampedes
  SET LOCAL lock_timeout = '3s';

  SELECT * INTO v_product
  FROM public.products
  WHERE id = p_product_id
    AND deleted_at IS NULL
  FOR UPDATE;

  IF NOT FOUND OR NOT v_product.is_active THEN
    IF EXISTS (SELECT 1 FROM public.skills WHERE id = p_product_id) THEN
      RAISE EXCEPTION 'Skills cannot be purchased via cart. Please chat with the provider to book.';
    END IF;
    RAISE EXCEPTION 'Product not available';
  END IF;

  IF v_product.listing_type != 'product' THEN
    RAISE EXCEPTION 'Skills cannot be purchased via cart. Please chat with the provider to book.';
  END IF;

  IF v_product.seller_id = v_buyer_id THEN
    RAISE EXCEPTION 'Cannot buy your own product';
  END IF;

  IF v_product.is_flash_drop THEN
    IF v_product.expires_at IS NULL OR now() > v_product.expires_at THEN
      RAISE EXCEPTION 'Flash drop expired';
    END IF;
    v_unit_price := v_product.flash_price;
  ELSE
    v_unit_price := v_product.price;
  END IF;

  IF v_product.stock_quantity < p_quantity THEN
    RAISE EXCEPTION 'Out of stock';
  END IF;

  SELECT * INTO v_buyer
  FROM public.profiles
  WHERE id = v_buyer_id
    AND deleted_at IS NULL
  FOR UPDATE;

  v_total_amount := ROUND(v_unit_price * p_quantity, 2);

  IF v_buyer.wallet_balance < v_total_amount THEN
    RAISE EXCEPTION 'Insufficient balance';
  END IF;

  UPDATE public.profiles
  SET wallet_balance = wallet_balance - v_total_amount,
      updated_at = now()
  WHERE id = v_buyer_id;

  UPDATE public.products
  SET stock_quantity = stock_quantity - p_quantity,
      updated_at = now()
  WHERE id = p_product_id;

  v_order_number := 'GPC-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));

  INSERT INTO public.orders (
    order_number,
    buyer_id,
    seller_id,
    product_id,
    quantity,
    unit_price,
    total_amount,
    delivery_location,
    status,
    idempotency_key
  )
  VALUES (
    v_order_number,
    v_buyer_id,
    v_product.seller_id,
    v_product.id,
    p_quantity,
    v_unit_price,
    v_total_amount,
    left(btrim(COALESCE(p_delivery_location, '')), 500),
    'paid',
    p_idempotency_key
  )
  RETURNING * INTO v_order;

  INSERT INTO public.wallet_transactions (
    user_id,
    type,
    category,
    amount,
    reference,
    status,
    metadata
  )
  VALUES (
    v_buyer_id,
    'debit',
    'order_escrow',
    v_total_amount,
    v_order.order_number,
    'success',
    jsonb_build_object('order_id', v_order.id, 'product_id', v_product.id, 'idempotency_key', p_idempotency_key)
  );

  RETURN v_order;
EXCEPTION
  WHEN unique_violation THEN
    SELECT * INTO v_existing
    FROM public.orders
    WHERE buyer_id = v_buyer_id
      AND idempotency_key = p_idempotency_key
    LIMIT 1;
    IF FOUND THEN
      RETURN v_existing;
    END IF;
    RAISE;
  WHEN lock_not_available OR query_canceled THEN
    RAISE EXCEPTION 'High traffic, please retry';
END;
$$;

REVOKE ALL ON FUNCTION public.checkout_satchel_item(uuid, integer, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.checkout_satchel_item(uuid, integer, text, uuid) TO authenticated;

DROP FUNCTION IF EXISTS public.book_skill_slot(uuid, date, text);

CREATE OR REPLACE FUNCTION public.book_skill_slot(
  p_skill_id uuid,
  p_booking_date date,
  p_time_slot text,
  p_idempotency_key uuid DEFAULT NULL
)
RETURNS public.skill_bookings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_buyer_id uuid := auth.uid();
  v_skill public.skills;
  v_buyer public.profiles;
  v_existing public.skill_bookings;
  v_clean_slot text := left(btrim(COALESCE(p_time_slot, '')), 40);
  v_booking public.skill_bookings;
BEGIN
  IF v_buyer_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF p_idempotency_key IS NULL THEN
    RAISE EXCEPTION 'idempotency_key (UUID) is required for skill booking';
  END IF;

  IF NOT public.is_user_active(v_buyer_id) THEN
    RAISE EXCEPTION 'Account suspended';
  END IF;

  IF p_booking_date IS NULL OR p_booking_date < CURRENT_DATE THEN
    RAISE EXCEPTION 'Booking date cannot be in the past';
  END IF;

  IF char_length(v_clean_slot) < 3 THEN
    RAISE EXCEPTION 'Valid time slot is required';
  END IF;

  SELECT * INTO v_existing
  FROM public.skill_bookings
  WHERE buyer_id = v_buyer_id
    AND idempotency_key = p_idempotency_key
  LIMIT 1;

  IF FOUND THEN
    RETURN v_existing;
  END IF;

  SET LOCAL lock_timeout = '3s';

  SELECT * INTO v_skill
  FROM public.skills
  WHERE id = p_skill_id
  FOR UPDATE;

  IF NOT FOUND OR NOT v_skill.is_active THEN
    RAISE EXCEPTION 'Skill listing not available';
  END IF;

  IF v_skill.provider_id = v_buyer_id THEN
    RAISE EXCEPTION 'Cannot book your own skill';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.skill_bookings
    WHERE provider_id = v_skill.provider_id
      AND booking_date = p_booking_date
      AND lower(time_slot) = lower(v_clean_slot)
      AND status IN ('paid', 'in_progress')
  ) THEN
    RAISE EXCEPTION 'Selected time slot is already booked';
  END IF;

  SELECT * INTO v_buyer
  FROM public.profiles
  WHERE id = v_buyer_id
    AND deleted_at IS NULL
  FOR UPDATE;

  IF v_buyer.wallet_balance < v_skill.rate THEN
    RAISE EXCEPTION 'Insufficient balance';
  END IF;

  UPDATE public.profiles
  SET wallet_balance = wallet_balance - v_skill.rate,
      updated_at = now()
  WHERE id = v_buyer_id;

  INSERT INTO public.skill_bookings (
    skill_id,
    buyer_id,
    provider_id,
    booking_date,
    time_slot,
    total_amount,
    status,
    idempotency_key
  )
  VALUES (
    v_skill.id,
    v_buyer_id,
    v_skill.provider_id,
    p_booking_date,
    v_clean_slot,
    v_skill.rate,
    'paid',
    p_idempotency_key
  )
  RETURNING * INTO v_booking;

  INSERT INTO public.wallet_transactions (
    user_id,
    type,
    category,
    amount,
    reference,
    status,
    metadata
  )
  VALUES (
    v_buyer_id,
    'debit',
    'skill_escrow',
    v_skill.rate,
    'SKB-' || v_booking.id::text,
    'success',
    jsonb_build_object('booking_id', v_booking.id, 'skill_id', v_skill.id, 'idempotency_key', p_idempotency_key)
  );

  RETURN v_booking;
EXCEPTION
  WHEN unique_violation THEN
    SELECT * INTO v_existing
    FROM public.skill_bookings
    WHERE buyer_id = v_buyer_id
      AND idempotency_key = p_idempotency_key
    LIMIT 1;
    IF FOUND THEN
      RETURN v_existing;
    END IF;
    RAISE;
  WHEN lock_not_available OR query_canceled THEN
    RAISE EXCEPTION 'High traffic, please retry';
END;
$$;

REVOKE ALL ON FUNCTION public.book_skill_slot(uuid, date, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.book_skill_slot(uuid, date, text, uuid) TO authenticated;

DROP FUNCTION IF EXISTS public.submit_paid_ad(text, text, text, text, text, integer);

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
  v_ad public.ads;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF p_idempotency_key IS NULL THEN
    RAISE EXCEPTION 'idempotency_key (UUID) is required for ad submission';
  END IF;

  IF NOT public.is_user_active(v_uid) THEN
    RAISE EXCEPTION 'Account suspended';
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

  SELECT * INTO v_existing
  FROM public.ads
  WHERE advertiser_id = v_uid
    AND idempotency_key = p_idempotency_key
  LIMIT 1;

  IF FOUND THEN
    RETURN v_existing;
  END IF;

  SET LOCAL lock_timeout = '3s';

  v_total_cost := ROUND(p_duration_days * v_daily_rate, 2);
  v_super_admin_id := public.get_super_admin_id();

  SELECT * INTO v_student
  FROM public.profiles
  WHERE id = v_uid
    AND deleted_at IS NULL
  FOR UPDATE;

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
    p_media_url,
    left(btrim(COALESCE(p_target_link, '')), 500),
    p_duration_days,
    v_total_cost,
    'pending_approval',
    p_idempotency_key
  )
  RETURNING * INTO v_ad;

  INSERT INTO public.wallet_transactions (user_id, type, category, amount, reference, status, metadata)
  VALUES
    (
      v_uid,
      'debit',
      'ad_payment',
      v_total_cost,
      'AD-' || v_ad.id::text,
      'success',
      jsonb_build_object('ad_id', v_ad.id, 'duration_days', p_duration_days, 'idempotency_key', p_idempotency_key)
    ),
    (
      v_super_admin_id,
      'credit',
      'ad_payment',
      v_total_cost,
      'AD-REV-' || v_ad.id::text,
      'success',
      jsonb_build_object('ad_id', v_ad.id, 'advertiser_id', v_uid)
    );

  RETURN v_ad;
EXCEPTION
  WHEN unique_violation THEN
    SELECT * INTO v_existing
    FROM public.ads
    WHERE advertiser_id = v_uid
      AND idempotency_key = p_idempotency_key
    LIMIT 1;
    IF FOUND THEN
      RETURN v_existing;
    END IF;
    RAISE;
  WHEN lock_not_available OR query_canceled THEN
    RAISE EXCEPTION 'High traffic, please retry';
END;
$$;

REVOKE ALL ON FUNCTION public.submit_paid_ad(text, text, text, text, text, integer, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_paid_ad(text, text, text, text, text, integer, uuid) TO authenticated;

-- Also guard escrow release RPCs with 3s lock timeout
CREATE OR REPLACE FUNCTION public.buyer_confirm_delivery(p_order_id uuid)
RETURNS public.orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller uuid := auth.uid();
  v_order public.orders;
  v_super_admin_id uuid;
  v_platform_fee numeric(12,2);
  v_seller_payout numeric(12,2);
BEGIN
  IF v_caller IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SET LOCAL lock_timeout = '3s';

  SELECT * INTO v_order
  FROM public.orders
  WHERE id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found';
  END IF;

  IF v_order.buyer_id <> v_caller THEN
    RAISE EXCEPTION 'Unauthorized: Only the buyer can confirm delivery';
  END IF;

  IF v_order.status NOT IN ('shipped', 'delivered_by_vendor') THEN
    RAISE EXCEPTION 'Invalid order state: order must be shipped or delivered_by_vendor';
  END IF;

  v_platform_fee := ROUND(v_order.total_amount * 0.05, 2);
  v_seller_payout := v_order.total_amount - v_platform_fee;
  v_super_admin_id := public.get_super_admin_id();

  PERFORM 1 FROM public.profiles WHERE id = v_order.seller_id FOR UPDATE;
  PERFORM 1 FROM public.platform_revenue_wallet WHERE id = 1 FOR UPDATE;

  UPDATE public.profiles
  SET wallet_balance = wallet_balance + v_seller_payout,
      updated_at = now()
  WHERE id = v_order.seller_id;

  UPDATE public.platform_revenue_wallet
  SET balance = balance + v_platform_fee,
      total_commissions = total_commissions + v_platform_fee,
      updated_at = now()
  WHERE id = 1;

  UPDATE public.orders
  SET status = 'completed',
      platform_fee = v_platform_fee,
      seller_payout = v_seller_payout,
      updated_at = now()
  WHERE id = p_order_id
  RETURNING * INTO v_order;

  INSERT INTO public.wallet_transactions (user_id, type, category, amount, reference, status, metadata)
  VALUES
    (
      v_order.seller_id,
      'credit',
      'order_payout',
      v_seller_payout,
      v_order.order_number || '-PAYOUT',
      'success',
      jsonb_build_object('order_id', v_order.id, 'commission_deducted', v_platform_fee)
    ),
    (
      v_super_admin_id,
      'credit',
      'platform_commission',
      v_platform_fee,
      v_order.order_number || '-FEE',
      'success',
      jsonb_build_object('order_id', v_order.id, 'rate', 0.05)
    );

  RETURN v_order;
EXCEPTION
  WHEN lock_not_available OR query_canceled THEN
    RAISE EXCEPTION 'High traffic, please retry';
END;
$$;

REVOKE ALL ON FUNCTION public.buyer_confirm_delivery(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.buyer_confirm_delivery(uuid) TO authenticated;

-- ----------------------------------------------------------------------------
-- 6. AUTOMATED BACKGROUND CLEANUP FUNCTIONS & pg_cron SCHEDULES
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.cleanup_expired_flash_drops()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_count integer := 0;
BEGIN
  UPDATE public.products
  SET is_flash_drop = false,
      is_active = false,
      updated_at = now()
  WHERE is_flash_drop = true
    AND deleted_at IS NULL
    AND (is_active = true OR is_flash_drop = true)
    AND expires_at IS NOT NULL
    AND expires_at <= now();

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

CREATE OR REPLACE FUNCTION public.cleanup_stale_unpaid_orders()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_expired_count integer := 0;
  v_rec record;
BEGIN
  -- Expire stale unpaid orders older than 24h and restore reserved product stock
  FOR v_rec IN
    SELECT id, product_id, quantity
    FROM public.orders
    WHERE status = 'pending_payment'
      AND created_at < now() - interval '24 hours'
    FOR UPDATE SKIP LOCKED
  LOOP
    UPDATE public.products
    SET stock_quantity = stock_quantity + v_rec.quantity,
        updated_at = now()
    WHERE id = v_rec.product_id;

    UPDATE public.orders
    SET status = 'expired',
        resolution_note = 'Auto-expired after 24h without payment',
        updated_at = now()
    WHERE id = v_rec.id;

    v_expired_count := v_expired_count + 1;
  END LOOP;

  -- Also expire stale unapproved/unpaid skill bookings older than 24h
  UPDATE public.skill_bookings
  SET status = 'expired',
      updated_at = now()
  WHERE status = 'pending_payment'
    AND created_at < now() - interval '24 hours';

  RETURN v_expired_count;
END;
$$;

CREATE OR REPLACE FUNCTION public.cleanup_expired_ads()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_count integer := 0;
BEGIN
  UPDATE public.ads
  SET status = 'completed',
      updated_at = now()
  WHERE status = 'approved'
    AND ends_at IS NOT NULL
    AND now() > ends_at;

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.cleanup_expired_flash_drops() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.cleanup_stale_unpaid_orders() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.cleanup_expired_ads() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cleanup_expired_flash_drops() TO service_role;
GRANT EXECUTE ON FUNCTION public.cleanup_stale_unpaid_orders() TO service_role;
GRANT EXECUTE ON FUNCTION public.cleanup_expired_ads() TO service_role;

-- Schedule pg_cron jobs safely (every 5m, hourly, and daily)
DO $$
BEGIN
  CREATE EXTENSION IF NOT EXISTS pg_cron;

  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'cron') THEN
    PERFORM cron.unschedule(jobid)
    FROM cron.job
    WHERE jobname IN (
      'gpc-cleanup-expired-flash-drops',
      'gpc-cleanup-stale-unpaid-orders',
      'gpc-cleanup-expired-ads'
    );

    PERFORM cron.schedule(
      'gpc-cleanup-expired-flash-drops',
      '*/5 * * * *',
      'SELECT public.cleanup_expired_flash_drops();'
    );

    PERFORM cron.schedule(
      'gpc-cleanup-stale-unpaid-orders',
      '0 * * * *',
      'SELECT public.cleanup_stale_unpaid_orders();'
    );

    PERFORM cron.schedule(
      'gpc-cleanup-expired-ads',
      '0 0 * * *',
      'SELECT public.cleanup_expired_ads();'
    );
  END IF;
EXCEPTION
  WHEN OTHERS THEN
    RAISE NOTICE 'pg_cron scheduling skipped (%). Enable pg_cron in Supabase Database -> Extensions if needed.', SQLERRM;
END;
$$;

-- Ensure Gozypoly News only exposes bulletins uploaded by School Admin (or Super Admin)
DROP POLICY IF EXISTS school_news_public_select ON public.school_news;
CREATE POLICY school_news_public_select ON public.school_news
  FOR SELECT TO anon, authenticated
  USING (public.get_user_role(author_id) IN ('school_admin', 'super_admin'));

NOTIFY pgrst, 'reload schema';
