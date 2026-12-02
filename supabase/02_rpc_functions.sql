-- ============================================================================
-- Gozie Poly Connect — 02_rpc_functions.sql
-- SECURITY DEFINER RPC Functions, Escrow 5% Split, Disputes, Ads, Shares & Triggers
-- Target: Supabase (PostgreSQL 15+)
-- ============================================================================

-- ----------------------------------------------------------------------------
-- INTERNAL HELPER: Resolve Super Admin owner account
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_super_admin_id()
RETURNS uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_admin_id uuid;
BEGIN
  SELECT id INTO v_admin_id
  FROM public.profiles
  WHERE role = 'super_admin' AND NOT is_banned
  ORDER BY created_at ASC
  LIMIT 1;

  IF v_admin_id IS NULL THEN
    RAISE EXCEPTION 'Platform super_admin account is not configured';
  END IF;

  RETURN v_admin_id;
END;
$$;

REVOKE ALL ON FUNCTION public.get_super_admin_id() FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- SECTION 1: TWO-TIER ADMIN ROLE MANAGEMENT (SupaAdmin ONLY)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.manage_school_admin_role(
  p_target_user_id uuid,
  p_new_role text,
  p_is_banned boolean DEFAULT false
)
RETURNS public.profiles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller uuid := auth.uid();
  v_updated public.profiles;
BEGIN
  IF v_caller IS NULL OR public.get_user_role(v_caller) <> 'super_admin' THEN
    RAISE EXCEPTION 'Forbidden: Only super_admin can appoint or suspend admins';
  END IF;

  IF p_target_user_id = v_caller THEN
    RAISE EXCEPTION 'Cannot demote or ban the active super_admin account';
  END IF;

  IF p_new_role NOT IN ('student', 'school_admin') THEN
    RAISE EXCEPTION 'Invalid target role: must be student or school_admin';
  END IF;

  UPDATE public.profiles
  SET role = p_new_role,
      is_banned = COALESCE(p_is_banned, false),
      updated_at = now()
  WHERE id = p_target_user_id
  RETURNING * INTO v_updated;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target user profile not found';
  END IF;

  RETURN v_updated;
END;
$$;

REVOKE ALL ON FUNCTION public.manage_school_admin_role(uuid, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.manage_school_admin_role(uuid, text, boolean) TO authenticated;

-- ----------------------------------------------------------------------------
-- SECTION 2: SQUAD WALLET FUNDING RPC (Service Role ONLY - Called by Webhook)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.credit_wallet_from_squad(
  p_user_id uuid,
  p_amount numeric,
  p_reference text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_buyer public.profiles;
  v_clean_ref text := btrim(COALESCE(p_reference, ''));
BEGIN
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'User ID is required';
  END IF;

  IF p_amount IS NULL OR p_amount < 100.00 THEN
    RAISE EXCEPTION 'Minimum wallet funding amount is 100 NGN';
  END IF;

  IF v_clean_ref = '' THEN
    RAISE EXCEPTION 'Transaction reference is required';
  END IF;

  -- Idempotency check BEFORE locking/crediting (prevents Squad retry double-credits)
  IF EXISTS (
    SELECT 1
    FROM public.wallet_transactions
    WHERE reference = v_clean_ref
      AND category = 'wallet_funding'
      AND status = 'success'
  ) THEN
    RETURN jsonb_build_object(
      'success', true,
      'idempotent', true,
      'reference', v_clean_ref,
      'message', 'Transaction already processed'
    );
  END IF;

  SELECT * INTO v_buyer
  FROM public.profiles
  WHERE id = p_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target wallet user not found';
  END IF;

  -- Re-check after lock to defeat parallel webhook race conditions
  IF EXISTS (
    SELECT 1
    FROM public.wallet_transactions
    WHERE reference = v_clean_ref
      AND category = 'wallet_funding'
      AND status = 'success'
  ) THEN
    RETURN jsonb_build_object(
      'success', true,
      'idempotent', true,
      'reference', v_clean_ref
    );
  END IF;

  UPDATE public.profiles
  SET wallet_balance = wallet_balance + ROUND(p_amount, 2),
      updated_at = now()
  WHERE id = p_user_id
  RETURNING * INTO v_buyer;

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
    p_user_id,
    'credit',
    'wallet_funding',
    ROUND(p_amount, 2),
    v_clean_ref,
    'success',
    jsonb_build_object('gateway', 'squad_gtco')
  );

  INSERT INTO public.notifications (user_id, kind, title, message, reference_id)
  VALUES (
    p_user_id,
    'wallet',
    'Wallet Funded via Squad',
    format('₦%s has been credited to your Gozie Poly wallet.', ROUND(p_amount, 2)),
    v_clean_ref
  );

  RETURN jsonb_build_object(
    'success', true,
    'idempotent', false,
    'new_balance', v_buyer.wallet_balance,
    'reference', v_clean_ref
  );
END;
$$;

-- CRITICAL: Only service_role (verified squad-webhook Edge Function) may invoke this RPC
REVOKE ALL ON FUNCTION public.credit_wallet_from_squad(uuid, numeric, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.credit_wallet_from_squad(uuid, numeric, text) TO service_role;

-- ----------------------------------------------------------------------------
-- SECTION 4A: ATOMIC CAMPUS SATCHEL CHECKOUT (ESCROW LOCK)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.checkout_satchel_item(
  p_product_id uuid,
  p_quantity integer,
  p_delivery_location text DEFAULT ''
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
  v_unit_price numeric(12,2);
  v_total_amount numeric(12,2);
  v_order_number text;
  v_order public.orders;
BEGIN
  IF v_buyer_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required: Sign in with Google before checking out';
  END IF;

  IF NOT public.is_user_active(v_buyer_id) THEN
    RAISE EXCEPTION 'Account suspended';
  END IF;

  IF p_quantity IS NULL OR p_quantity < 1 THEN
    RAISE EXCEPTION 'Quantity must be at least 1';
  END IF;

  -- Lock product row first (consistent lock ordering prevents deadlocks)
  SELECT * INTO v_product
  FROM public.products
  WHERE id = p_product_id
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

  -- Lock buyer profile row
  SELECT * INTO v_buyer
  FROM public.profiles
  WHERE id = v_buyer_id
  FOR UPDATE;

  v_total_amount := ROUND(v_unit_price * p_quantity, 2);

  IF v_buyer.wallet_balance < v_total_amount THEN
    RAISE EXCEPTION 'Insufficient balance';
  END IF;

  -- Deduct buyer balance into escrow and decrement product stock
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
    status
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
    'paid'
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
    jsonb_build_object('order_id', v_order.id, 'product_id', v_product.id)
  );

  RETURN v_order;
END;
$$;

REVOKE ALL ON FUNCTION public.checkout_satchel_item(uuid, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.checkout_satchel_item(uuid, integer, text) TO authenticated;

-- ----------------------------------------------------------------------------
-- SECTION 4B: ATOMIC SKILL SLOT BOOKING (NO DOUBLE BOOKINGS)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.book_skill_slot(
  p_skill_id uuid,
  p_booking_date date,
  p_time_slot text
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
  v_clean_slot text := left(btrim(COALESCE(p_time_slot, '')), 40);
  v_booking public.skill_bookings;
BEGIN
  IF v_buyer_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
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

  -- Check overlapping active booking for the same provider & slot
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
    status
  )
  VALUES (
    v_skill.id,
    v_buyer_id,
    v_skill.provider_id,
    p_booking_date,
    v_clean_slot,
    v_skill.rate,
    'paid'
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
    jsonb_build_object('booking_id', v_booking.id, 'skill_id', v_skill.id)
  );

  RETURN v_booking;
END;
$$;

REVOKE ALL ON FUNCTION public.book_skill_slot(uuid, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.book_skill_slot(uuid, date, text) TO authenticated;

-- ----------------------------------------------------------------------------
-- SECTION 4C: SPLIT ORDER VENDOR STATUS UPDATE (FORWARD ONLY, BLOCKS COMPLETE)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.vendor_update_order_status(
  p_order_id uuid,
  p_new_status text
)
RETURNS public.orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller uuid := auth.uid();
  v_order public.orders;
BEGIN
  IF v_caller IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF p_new_status NOT IN ('preparing', 'shipped', 'delivered_by_vendor') THEN
    RAISE EXCEPTION 'Vendors may only advance status to preparing, shipped, or delivered_by_vendor';
  END IF;

  SELECT * INTO v_order
  FROM public.orders
  WHERE id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found';
  END IF;

  IF v_order.seller_id <> v_caller THEN
    RAISE EXCEPTION 'Unauthorized: Only the order seller can update fulfillment status';
  END IF;

  IF NOT (
    (v_order.status = 'paid' AND p_new_status = 'preparing')
    OR (v_order.status = 'preparing' AND p_new_status = 'shipped')
    OR (v_order.status = 'shipped' AND p_new_status = 'delivered_by_vendor')
  ) THEN
    RAISE EXCEPTION 'Invalid forward order transition from % to %', v_order.status, p_new_status;
  END IF;

  UPDATE public.orders
  SET status = p_new_status,
      updated_at = now()
  WHERE id = p_order_id
  RETURNING * INTO v_order;

  RETURN v_order;
END;
$$;

REVOKE ALL ON FUNCTION public.vendor_update_order_status(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vendor_update_order_status(uuid, text) TO authenticated;

-- ----------------------------------------------------------------------------
-- SECTION 4D: BUYER CONFIRM DELIVERY & 5% SUPER_ADMIN COMMISSION ESCROW SPLIT
-- ----------------------------------------------------------------------------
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

  -- Lock seller & platform revenue wallet in deterministic order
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
END;
$$;

REVOKE ALL ON FUNCTION public.buyer_confirm_delivery(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.buyer_confirm_delivery(uuid) TO authenticated;

-- ----------------------------------------------------------------------------
-- SECTION 4E: ORDER DISPUTE FLAGGING & ADMIN RESOLUTION
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.flag_order_dispute(
  p_order_id uuid,
  p_reason text,
  p_evidence_urls text[] DEFAULT '{}'::text[]
)
RETURNS public.orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller uuid := auth.uid();
  v_order public.orders;
  v_clean_reason text := left(btrim(COALESCE(p_reason, '')), 1000);
  v_url text;
BEGIN
  IF v_caller IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF char_length(v_clean_reason) < 5 THEN
    RAISE EXCEPTION 'Dispute reason must be at least 5 characters';
  END IF;

  IF p_evidence_urls IS NOT NULL THEN
    FOREACH v_url IN ARRAY p_evidence_urls LOOP
      IF v_url !~ '^https://(res\.)?cloudinary\.com/' THEN
        RAISE EXCEPTION 'Dispute evidence URLs must be verified HTTPS Cloudinary uploads';
      END IF;
    END LOOP;
  END IF;

  SELECT * INTO v_order
  FROM public.orders
  WHERE id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found';
  END IF;

  IF v_caller <> v_order.buyer_id AND v_caller <> v_order.seller_id THEN
    RAISE EXCEPTION 'Unauthorized: Only buyer or seller can dispute this order';
  END IF;

  IF v_order.status NOT IN ('paid', 'preparing', 'shipped', 'delivered_by_vendor') THEN
    RAISE EXCEPTION 'Cannot dispute order in status %', v_order.status;
  END IF;

  UPDATE public.orders
  SET status = 'disputed',
      dispute_reason = v_clean_reason,
      dispute_evidence_urls = COALESCE(p_evidence_urls, '{}'::text[]),
      updated_at = now()
  WHERE id = p_order_id
  RETURNING * INTO v_order;

  RETURN v_order;
END;
$$;

REVOKE ALL ON FUNCTION public.flag_order_dispute(uuid, text, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.flag_order_dispute(uuid, text, text[]) TO authenticated;

CREATE OR REPLACE FUNCTION public.resolve_order_dispute(
  p_order_id uuid,
  p_resolution text,
  p_note text DEFAULT ''
)
RETURNS public.orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller uuid := auth.uid();
  v_caller_role text;
  v_order public.orders;
  v_super_admin_id uuid;
  v_platform_fee numeric(12,2);
  v_seller_payout numeric(12,2);
BEGIN
  v_caller_role := public.get_user_role(v_caller);
  IF v_caller IS NULL OR v_caller_role NOT IN ('school_admin', 'super_admin') THEN
    RAISE EXCEPTION 'Forbidden: Only school_admin or super_admin can resolve disputes';
  END IF;

  IF p_resolution NOT IN ('refund_buyer', 'release_to_seller') THEN
    RAISE EXCEPTION 'Invalid resolution: must be refund_buyer or release_to_seller';
  END IF;

  SELECT * INTO v_order
  FROM public.orders
  WHERE id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found';
  END IF;

  IF v_order.status <> 'disputed' THEN
    RAISE EXCEPTION 'Order is not currently disputed';
  END IF;

  IF p_resolution = 'refund_buyer' THEN
    PERFORM 1 FROM public.profiles WHERE id = v_order.buyer_id FOR UPDATE;

    UPDATE public.profiles
    SET wallet_balance = wallet_balance + v_order.total_amount,
        updated_at = now()
    WHERE id = v_order.buyer_id;

    UPDATE public.orders
    SET status = 'refunded',
        resolved_by = v_caller,
        resolution_note = left(btrim(COALESCE(p_note, 'Refunded after dispute review')), 500),
        updated_at = now()
    WHERE id = p_order_id
    RETURNING * INTO v_order;

    INSERT INTO public.wallet_transactions (user_id, type, category, amount, reference, status, metadata)
    VALUES (
      v_order.buyer_id,
      'credit',
      'order_refund',
      v_order.total_amount,
      v_order.order_number || '-REFUND',
      'success',
      jsonb_build_object('order_id', v_order.id, 'resolved_by', v_caller)
    );
  ELSE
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
        resolved_by = v_caller,
        resolution_note = left(btrim(COALESCE(p_note, 'Escrow released to seller')), 500),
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
        jsonb_build_object('order_id', v_order.id, 'resolved_by', v_caller)
      ),
      (
        v_super_admin_id,
        'credit',
        'platform_commission',
        v_platform_fee,
        v_order.order_number || '-FEE',
        'success',
        jsonb_build_object('order_id', v_order.id, 'resolved_by', v_caller)
      );
  END IF;

  RETURN v_order;
END;
$$;

REVOKE ALL ON FUNCTION public.resolve_order_dispute(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resolve_order_dispute(uuid, text, text) TO authenticated;

-- ----------------------------------------------------------------------------
-- SECTION 5: STUDENT PAID ADVERTISEMENTS & SUPAADMIN MODERATION
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.submit_paid_ad(
  p_title text,
  p_caption text,
  p_media_type text,
  p_media_url text,
  p_target_link text,
  p_duration_days integer
)
RETURNS public.ads
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_student public.profiles;
  v_super_admin_id uuid;
  v_daily_rate numeric(12,2) := 1000.00;
  v_total_cost numeric(12,2);
  v_ad public.ads;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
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

  v_total_cost := ROUND(p_duration_days * v_daily_rate, 2);
  v_super_admin_id := public.get_super_admin_id();

  SELECT * INTO v_student
  FROM public.profiles
  WHERE id = v_uid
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
    status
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
    'pending_approval'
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
      jsonb_build_object('ad_id', v_ad.id, 'duration_days', p_duration_days)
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
END;
$$;

REVOKE ALL ON FUNCTION public.submit_paid_ad(text, text, text, text, text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_paid_ad(text, text, text, text, text, integer) TO authenticated;

CREATE OR REPLACE FUNCTION public.review_student_ad(
  p_ad_id uuid,
  p_decision text,
  p_rejection_reason text DEFAULT NULL
)
RETURNS public.ads
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller uuid := auth.uid();
  v_ad public.ads;
BEGIN
  IF v_caller IS NULL OR public.get_user_role(v_caller) <> 'super_admin' THEN
    RAISE EXCEPTION 'Forbidden: Only super_admin can approve or reject student ads';
  END IF;

  IF p_decision NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'Decision must be approved or rejected';
  END IF;

  SELECT * INTO v_ad
  FROM public.ads
  WHERE id = p_ad_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Advertisement not found';
  END IF;

  IF v_ad.status <> 'pending_approval' THEN
    RAISE EXCEPTION 'Advertisement has already been reviewed';
  END IF;

  IF p_decision = 'approved' THEN
    UPDATE public.ads
    SET status = 'approved',
        reviewed_by = v_caller,
        starts_at = now(),
        ends_at = now() + make_interval(days => v_ad.duration_days),
        updated_at = now()
    WHERE id = p_ad_id
    RETURNING * INTO v_ad;
  ELSE
    PERFORM 1 FROM public.platform_revenue_wallet WHERE id = 1 FOR UPDATE;
    PERFORM 1 FROM public.profiles WHERE id = v_ad.advertiser_id FOR UPDATE;

    UPDATE public.platform_revenue_wallet
    SET balance = GREATEST(0.00, balance - v_ad.amount_paid),
        total_ad_revenue = GREATEST(0.00, total_ad_revenue - v_ad.amount_paid),
        updated_at = now()
    WHERE id = 1;

    UPDATE public.profiles
    SET wallet_balance = wallet_balance + v_ad.amount_paid,
        updated_at = now()
    WHERE id = v_ad.advertiser_id;

    UPDATE public.ads
    SET status = 'rejected',
        reviewed_by = v_caller,
        rejection_reason = left(btrim(COALESCE(p_rejection_reason, 'Policy violation')), 300),
        updated_at = now()
    WHERE id = p_ad_id
    RETURNING * INTO v_ad;

    INSERT INTO public.wallet_transactions (user_id, type, category, amount, reference, status, metadata)
    VALUES (
      v_ad.advertiser_id,
      'credit',
      'ad_refund',
      v_ad.amount_paid,
      'AD-REFUND-' || v_ad.id::text,
      'success',
      jsonb_build_object('ad_id', v_ad.id, 'reason', v_ad.rejection_reason)
    );
  END IF;

  RETURN v_ad;
END;
$$;

REVOKE ALL ON FUNCTION public.review_student_ad(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.review_student_ad(uuid, text, text) TO authenticated;

-- ----------------------------------------------------------------------------
-- SECTION 6A: ATOMIC VIDEO SHARE INCREMENT RPC
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.increment_video_share(p_video_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller uuid := auth.uid();
  v_new_count integer;
BEGIN
  IF v_caller IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF NOT public.is_user_active(v_caller) THEN
    RAISE EXCEPTION 'Account suspended';
  END IF;

  UPDATE public.videos
  SET share_count = share_count + 1
  WHERE id = p_video_id
  RETURNING share_count INTO v_new_count;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Video not found';
  END IF;

  RETURN v_new_count;
END;
$$;

REVOKE ALL ON FUNCTION public.increment_video_share(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.increment_video_share(uuid) TO authenticated;

-- ----------------------------------------------------------------------------
-- SECTION 6B: AUTOMATIC DATABASE NOTIFICATION TRIGGERS
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.notify_on_order_created()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  INSERT INTO public.notifications (user_id, kind, title, message, reference_id)
  VALUES (
    NEW.seller_id,
    'order',
    'New Campus Order #' || NEW.order_number,
    format('You received a new paid order worth ₦%s.', NEW.total_amount),
    NEW.id::text
  );
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_order_created ON public.orders;
CREATE TRIGGER trg_notify_order_created
  AFTER INSERT ON public.orders
  FOR EACH ROW
  EXECUTE FUNCTION public.notify_on_order_created();

CREATE OR REPLACE FUNCTION public.notify_on_skill_booking_created()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  INSERT INTO public.notifications (user_id, kind, title, message, reference_id)
  VALUES (
    NEW.provider_id,
    'skill_booking',
    'New Skill Booking',
    format('Booked for %s (%s) — ₦%s held in escrow.', NEW.booking_date, NEW.time_slot, NEW.total_amount),
    NEW.id::text
  );
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_skill_booking_created ON public.skill_bookings;
CREATE TRIGGER trg_notify_skill_booking_created
  AFTER INSERT ON public.skill_bookings
  FOR EACH ROW
  EXECUTE FUNCTION public.notify_on_skill_booking_created();

CREATE OR REPLACE FUNCTION public.notify_on_video_comment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_video public.videos;
BEGIN
  SELECT * INTO v_video FROM public.videos WHERE id = NEW.video_id;
  IF FOUND AND v_video.uploader_id <> NEW.user_id THEN
    INSERT INTO public.notifications (user_id, kind, title, message, reference_id)
    VALUES (
      v_video.uploader_id,
      'comment',
      'New Comment on Your Video',
      left(NEW.content, 120),
      NEW.video_id::text
    );
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_video_comment ON public.video_comments;
CREATE TRIGGER trg_notify_video_comment
  AFTER INSERT ON public.video_comments
  FOR EACH ROW
  EXECUTE FUNCTION public.notify_on_video_comment();

CREATE OR REPLACE FUNCTION public.notify_on_ad_status_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF OLD.status IS DISTINCT FROM NEW.status AND NEW.status IN ('approved', 'rejected') THEN
    INSERT INTO public.notifications (user_id, kind, title, message, reference_id)
    VALUES (
      NEW.advertiser_id,
      'ad',
      CASE WHEN NEW.status = 'approved' THEN 'Campaign Approved & Live' ELSE 'Campaign Rejected & Refunded' END,
      CASE
        WHEN NEW.status = 'approved' THEN format('Your ad "%s" is now live for %s days.', NEW.title, NEW.duration_days)
        ELSE format('Your ad "%s" was rejected (%s). ₦%s refunded to your wallet.', NEW.title, COALESCE(NEW.rejection_reason, 'Policy'), NEW.amount_paid)
      END,
      NEW.id::text
    );
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_ad_status ON public.ads;
CREATE TRIGGER trg_notify_ad_status
  AFTER UPDATE ON public.ads
  FOR EACH ROW
  EXECUTE FUNCTION public.notify_on_ad_status_change();

CREATE OR REPLACE FUNCTION public.notify_on_school_news_created()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  INSERT INTO public.notifications (user_id, kind, title, message, reference_id)
  SELECT
    p.id,
    'news',
    'School News: ' || left(NEW.headline, 80),
    left(NEW.body, 140),
    NEW.id::text
  FROM public.profiles p
  WHERE p.role = 'student' AND NOT p.is_banned;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_school_news ON public.school_news;
CREATE TRIGGER trg_notify_school_news
  AFTER INSERT ON public.school_news
  FOR EACH ROW
  EXECUTE FUNCTION public.notify_on_school_news_created();
