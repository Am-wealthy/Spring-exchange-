-- ============================================================================
-- Gozie Poly Connect — 09_order_24h_auto_release.sql
-- Adds 24-hour buyer inspection & auto-release escrow timestamps to orders:
--   • Seller clicks Delivered -> sets delivered_at = now(), auto_release_at = now() + 24h
--   • Buyer can Confirm Received & Release Escrow immediately OR click Report Issue
--   • If 24 hours pass with no dispute/report issue, release_expired_escrow_orders()
--     automatically pays 95% to seller and 5% platform fee to Supa Admin.
-- Safe to run multiple times (idempotent) in Supabase SQL Editor.
-- ============================================================================

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS delivered_at timestamptz,
  ADD COLUMN IF NOT EXISTS auto_release_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_orders_auto_release
  ON public.orders(status, auto_release_at)
  WHERE status IN ('shipped', 'delivered_by_vendor');

-- Backfill existing delivered_by_vendor / shipped orders that lack timestamps
UPDATE public.orders
SET delivered_at = COALESCE(delivered_at, updated_at),
    auto_release_at = COALESCE(auto_release_at, COALESCE(delivered_at, updated_at) + interval '24 hours')
WHERE status IN ('shipped', 'delivered_by_vendor')
  AND (delivered_at IS NULL OR auto_release_at IS NULL);

DROP FUNCTION IF EXISTS public.vendor_update_order_status(uuid, text);
DROP FUNCTION IF EXISTS public.vendor_update_order_status(uuid, text, text);

CREATE OR REPLACE FUNCTION public.vendor_update_order_status(
  p_order_id uuid,
  p_new_status text,
  p_vendor_note text DEFAULT NULL
)
RETURNS public.orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller uuid := auth.uid();
  v_order public.orders;
  v_clean_note text := NULLIF(left(btrim(COALESCE(p_vendor_note, '')), 500), '');
  v_now timestamptz := now();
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
    (v_order.status IN ('paid', 'pending_payment') AND p_new_status = 'preparing')
    OR (v_order.status IN ('preparing', 'ready_for_pickup') AND p_new_status IN ('shipped', 'delivered_by_vendor'))
    OR (v_order.status = 'shipped' AND p_new_status = 'delivered_by_vendor')
  ) THEN
    RAISE EXCEPTION 'Invalid forward order transition from % to %', v_order.status, p_new_status;
  END IF;

  UPDATE public.orders
  SET status = p_new_status,
      vendor_note = COALESCE(v_clean_note, vendor_note),
      delivered_at = CASE
        WHEN p_new_status IN ('shipped', 'delivered_by_vendor') THEN COALESCE(delivered_at, v_now)
        ELSE delivered_at
      END,
      auto_release_at = CASE
        WHEN p_new_status IN ('shipped', 'delivered_by_vendor') THEN COALESCE(auto_release_at, v_now + interval '24 hours')
        ELSE auto_release_at
      END,
      updated_at = v_now
  WHERE id = p_order_id
  RETURNING * INTO v_order;

  INSERT INTO public.notifications (user_id, kind, title, message, reference_id)
  VALUES (
    v_order.buyer_id,
    'order',
    CASE
      WHEN p_new_status = 'preparing' THEN 'Order Confirmed #' || v_order.order_number
      ELSE 'Order Delivered #' || v_order.order_number
    END,
    COALESCE(
      v_clean_note,
      CASE
        WHEN p_new_status = 'preparing' THEN 'Seller confirmed your order and is preparing it.'
        ELSE 'Order delivered — confirm receipt or report an issue within 24 hours before escrow auto-releases to seller.'
      END
    ),
    v_order.id::text
  );

  RETURN v_order;
END;
$$;

REVOKE ALL ON FUNCTION public.vendor_update_order_status(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vendor_update_order_status(uuid, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.release_expired_escrow_orders(
  p_target_order_id uuid DEFAULT NULL
)
RETURNS SETOF public.orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_order public.orders;
  v_updated public.orders;
  v_super_admin_id uuid;
  v_platform_fee numeric(12,2);
  v_seller_payout numeric(12,2);
BEGIN
  v_super_admin_id := public.get_super_admin_id();

  FOR v_order IN
    SELECT *
    FROM public.orders
    WHERE status IN ('shipped', 'delivered_by_vendor')
      AND (p_target_order_id IS NULL OR id = p_target_order_id)
      AND COALESCE(auto_release_at, COALESCE(delivered_at, updated_at) + interval '24 hours') <= now()
    FOR UPDATE SKIP LOCKED
  LOOP
    v_platform_fee := ROUND(v_order.total_amount * 0.05, 2);
    v_seller_payout := v_order.total_amount - v_platform_fee;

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
        vendor_note = COALESCE(NULLIF(btrim(vendor_note), ''), 'Escrow auto-released after 24-hour delivery window.'),
        updated_at = now()
    WHERE id = v_order.id
    RETURNING * INTO v_updated;

    INSERT INTO public.wallet_transactions (user_id, type, category, amount, reference, status, metadata)
    VALUES
      (
        v_updated.seller_id,
        'credit',
        'order_payout',
        v_seller_payout,
        v_updated.order_number || '-PAYOUT',
        'success',
        jsonb_build_object('order_id', v_updated.id, 'commission_deducted', v_platform_fee, 'auto_released', true)
      ),
      (
        v_super_admin_id,
        'credit',
        'platform_commission',
        v_platform_fee,
        v_updated.order_number || '-FEE',
        'success',
        jsonb_build_object('order_id', v_updated.id, 'rate', 0.05, 'auto_released', true)
      );

    INSERT INTO public.notifications (user_id, kind, title, message, reference_id)
    VALUES
      (
        v_updated.seller_id,
        'wallet',
        'Escrow Auto-Released #' || v_updated.order_number,
        format('24h window ended with no issue reported. ₦%s credited to your wallet.', v_seller_payout),
        v_updated.id::text
      ),
      (
        v_updated.buyer_id,
        'order',
        'Escrow Auto-Released #' || v_updated.order_number,
        'The 24-hour inspection countdown ended with no issue reported, so escrow was released to the seller.',
        v_updated.id::text
      );

    RETURN NEXT v_updated;
  END LOOP;

  RETURN;
END;
$$;

REVOKE ALL ON FUNCTION public.release_expired_escrow_orders(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.release_expired_escrow_orders(uuid) TO service_role;

NOTIFY pgrst, 'reload schema';
