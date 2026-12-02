-- ============================================================================
-- Gozie Poly Connect — 08_vendor_order_message.sql
-- Adds `vendor_note` to `public.orders` and updates `vendor_update_order_status`
-- so sellers can confirm orders with a message, advance directly to
-- `delivered_by_vendor`, and notify the buyer immediately.
-- Safe to run multiple times (idempotent) in Supabase SQL Editor.
-- ============================================================================

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS vendor_note text;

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
      updated_at = now()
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
        ELSE 'Seller marked your order as delivered. Confirm receipt or open a dispute.'
      END
    ),
    v_order.id::text
  );

  RETURN v_order;
END;
$$;

REVOKE ALL ON FUNCTION public.vendor_update_order_status(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vendor_update_order_status(uuid, text, text) TO authenticated;

NOTIFY pgrst, 'reload schema';
