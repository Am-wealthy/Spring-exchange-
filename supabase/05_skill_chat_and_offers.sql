-- ============================================================================
-- Gozie Poly Connect — 05_skill_chat_and_offers.sql
-- Skill Cart Lock, Private 1-on-1 Skill Chat, Booking Offer Cards & 5% Escrow
-- Target: Supabase (PostgreSQL 15+)
-- Safe to run multiple times (idempotent) in Supabase SQL Editor.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. STRICT listing_type CHECK & SOFT-DELETE COLUMNS ON LISTINGS & PROFILES
-- ----------------------------------------------------------------------------
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz;

ALTER TABLE public.videos
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz;

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS listing_type text;

UPDATE public.products
SET listing_type = 'product'
WHERE listing_type IS NULL;

ALTER TABLE public.products
  ALTER COLUMN listing_type SET DEFAULT 'product',
  ALTER COLUMN listing_type SET NOT NULL;

ALTER TABLE public.products DROP CONSTRAINT IF EXISTS products_listing_type_check;
ALTER TABLE public.products
  ADD CONSTRAINT products_listing_type_check
  CHECK (listing_type IN ('product', 'skill'));

ALTER TABLE public.skills
  ADD COLUMN IF NOT EXISTS listing_type text;

UPDATE public.skills
SET listing_type = 'skill'
WHERE listing_type IS NULL;

ALTER TABLE public.skills
  ALTER COLUMN listing_type SET DEFAULT 'skill',
  ALTER COLUMN listing_type SET NOT NULL;

ALTER TABLE public.skills DROP CONSTRAINT IF EXISTS skills_listing_type_check;
ALTER TABLE public.skills
  ADD CONSTRAINT skills_listing_type_check
  CHECK (listing_type IN ('product', 'skill'));

-- ----------------------------------------------------------------------------
-- 2. CART ITEMS TRIGGER GUARD (IF public.cart_items TABLE EXISTS)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.prevent_skill_in_cart()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_row jsonb := to_jsonb(NEW);
  v_item_id uuid;
  v_row_type text := lower(COALESCE(v_row->>'listing_type', ''));
  v_product_type text;
BEGIN
  IF v_row_type = 'skill' THEN
    RAISE EXCEPTION 'Skills cannot be purchased via cart. Please chat with the provider to book.';
  END IF;

  v_item_id := COALESCE(
    NULLIF(v_row->>'product_id', '')::uuid,
    NULLIF(v_row->>'listing_id', '')::uuid
  );

  IF v_item_id IS NOT NULL THEN
    SELECT p.listing_type INTO v_product_type
    FROM public.products p
    WHERE p.id = v_item_id;

    IF v_product_type = 'skill' OR EXISTS (SELECT 1 FROM public.skills s WHERE s.id = v_item_id) THEN
      RAISE EXCEPTION 'Skills cannot be purchased via cart. Please chat with the provider to book.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DO $$
BEGIN
  IF to_regclass('public.cart_items') IS NOT NULL THEN
    EXECUTE 'DROP TRIGGER IF EXISTS trg_cart_items_block_skills ON public.cart_items';
    EXECUTE 'CREATE TRIGGER trg_cart_items_block_skills BEFORE INSERT OR UPDATE ON public.cart_items FOR EACH ROW EXECUTE FUNCTION public.prevent_skill_in_cart()';
  END IF;
END;
$$;

-- ----------------------------------------------------------------------------
-- 3. EXTEND public.orders SO SKILL OFFERS USE THE UNIFIED ESCROW & DELIVERY FLOW
-- ----------------------------------------------------------------------------
ALTER TABLE public.orders
  ALTER COLUMN product_id DROP NOT NULL;

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS skill_id uuid REFERENCES public.skills(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS offer_id uuid,
  ADD COLUMN IF NOT EXISTS listing_type text NOT NULL DEFAULT 'product';

ALTER TABLE public.orders DROP CONSTRAINT IF EXISTS orders_listing_type_check;
ALTER TABLE public.orders
  ADD CONSTRAINT orders_listing_type_check
  CHECK (listing_type IN ('product', 'skill'));

-- ----------------------------------------------------------------------------
-- 4. CHECKOUT LOCK ON checkout_satchel_item (BLOCKS SKILLS AT TOP OF RPC)
-- ----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.checkout_satchel_item(uuid, integer, text);
DROP FUNCTION IF EXISTS public.checkout_satchel_item(uuid, integer, text, uuid);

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
  v_effective_key uuid := COALESCE(p_idempotency_key, gen_random_uuid());
BEGIN
  IF v_buyer_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required: Sign in before checking out';
  END IF;

  IF NOT public.is_user_active(v_buyer_id) THEN
    RAISE EXCEPTION 'Account suspended';
  END IF;

  IF p_quantity IS NULL OR p_quantity < 1 THEN
    RAISE EXCEPTION 'Quantity must be at least 1';
  END IF;

  -- Idempotency fast-path: return existing order on mobile network retry
  IF p_idempotency_key IS NOT NULL THEN
    SELECT * INTO v_existing
    FROM public.orders
    WHERE buyer_id = v_buyer_id
      AND idempotency_key = p_idempotency_key
    LIMIT 1;

    IF FOUND THEN
      RETURN v_existing;
    END IF;
  END IF;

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

  -- Explicit security guard blocking skills from satchel/cart checkout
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
    listing_type,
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
    'product',
    p_quantity,
    v_unit_price,
    v_total_amount,
    left(btrim(COALESCE(p_delivery_location, '')), 500),
    'paid',
    v_effective_key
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
    jsonb_build_object('order_id', v_order.id, 'product_id', v_product.id, 'idempotency_key', v_effective_key)
  );

  RETURN v_order;
EXCEPTION
  WHEN unique_violation THEN
    IF p_idempotency_key IS NOT NULL THEN
      SELECT * INTO v_existing
      FROM public.orders
      WHERE buyer_id = v_buyer_id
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

REVOKE ALL ON FUNCTION public.checkout_satchel_item(uuid, integer, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.checkout_satchel_item(uuid, integer, text, uuid) TO authenticated;

-- ----------------------------------------------------------------------------
-- 5. PRIVATE skill_chats, skill_messages & skill_offers TABLES + STRICT RLS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.skill_chats (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  skill_id uuid NOT NULL REFERENCES public.skills(id) ON DELETE CASCADE,
  buyer_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  provider_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT skill_chats_no_self_chat_chk CHECK (buyer_id <> provider_id),
  CONSTRAINT skill_chats_unique_pair UNIQUE (skill_id, buyer_id, provider_id)
);

CREATE INDEX IF NOT EXISTS idx_skill_chats_buyer ON public.skill_chats(buyer_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_skill_chats_provider ON public.skill_chats(provider_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_skill_chats_skill ON public.skill_chats(skill_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS public.skill_offers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chat_id uuid NOT NULL REFERENCES public.skill_chats(id) ON DELETE CASCADE,
  skill_id uuid NOT NULL REFERENCES public.skills(id) ON DELETE CASCADE,
  buyer_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  provider_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  agreed_price numeric(12,2) NOT NULL CHECK (agreed_price > 0.00),
  scheduled_date timestamptz NOT NULL,
  description text NOT NULL CHECK (char_length(btrim(description)) BETWEEN 3 AND 1000),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined', 'cancelled', 'expired')),
  order_id uuid REFERENCES public.orders(id) ON DELETE SET NULL,
  booking_id uuid REFERENCES public.skill_bookings(id) ON DELETE SET NULL,
  paid_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT skill_offers_no_self_chk CHECK (buyer_id <> provider_id)
);

CREATE INDEX IF NOT EXISTS idx_skill_offers_chat ON public.skill_offers(chat_id, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_skill_offers_buyer ON public.skill_offers(buyer_id, status);
CREATE INDEX IF NOT EXISTS idx_skill_offers_provider ON public.skill_offers(provider_id, status);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'orders_offer_id_fkey'
  ) THEN
    ALTER TABLE public.orders
      ADD CONSTRAINT orders_offer_id_fkey
      FOREIGN KEY (offer_id) REFERENCES public.skill_offers(id) ON DELETE SET NULL;
  END IF;
END;
$$;

CREATE TABLE IF NOT EXISTS public.skill_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chat_id uuid NOT NULL REFERENCES public.skill_chats(id) ON DELETE CASCADE,
  sender_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  buyer_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  provider_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  message_type text NOT NULL DEFAULT 'text' CHECK (message_type IN ('text', 'offer')),
  content text NOT NULL DEFAULT '' CHECK (char_length(content) <= 2000),
  offer_id uuid REFERENCES public.skill_offers(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_skill_messages_chat_created ON public.skill_messages(chat_id, created_at ASC);

-- Sync chat participants & bump updated_at automatically on message insert
CREATE OR REPLACE FUNCTION public.sync_skill_message_chat()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_chat public.skill_chats;
BEGIN
  SELECT * INTO v_chat FROM public.skill_chats WHERE id = NEW.chat_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Skill chat thread not found';
  END IF;

  NEW.buyer_id := v_chat.buyer_id;
  NEW.provider_id := v_chat.provider_id;

  IF NEW.sender_id <> v_chat.buyer_id AND NEW.sender_id <> v_chat.provider_id THEN
    RAISE EXCEPTION 'Unauthorized: sender must belong to this skill chat';
  END IF;

  UPDATE public.skill_chats
  SET updated_at = now()
  WHERE id = NEW.chat_id;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_skill_message_chat ON public.skill_messages;
CREATE TRIGGER trg_sync_skill_message_chat
  BEFORE INSERT ON public.skill_messages
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_skill_message_chat();

-- Enable RLS & Grants
ALTER TABLE public.skill_chats ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.skill_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.skill_offers ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.skill_chats FROM PUBLIC, anon;
REVOKE ALL ON public.skill_messages FROM PUBLIC, anon;
REVOKE ALL ON public.skill_offers FROM PUBLIC, anon;

GRANT SELECT, INSERT ON public.skill_chats TO authenticated;
GRANT SELECT, INSERT ON public.skill_messages TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.skill_offers TO authenticated;

-- Strict RLS: skill_chats (SELECT & INSERT strictly buyer_id or provider_id)
DROP POLICY IF EXISTS skill_chats_participant_select ON public.skill_chats;
CREATE POLICY skill_chats_participant_select ON public.skill_chats
  FOR SELECT TO authenticated
  USING (auth.uid() = buyer_id OR auth.uid() = provider_id);

DROP POLICY IF EXISTS skill_chats_participant_insert ON public.skill_chats;
CREATE POLICY skill_chats_participant_insert ON public.skill_chats
  FOR INSERT TO authenticated
  WITH CHECK (
    (auth.uid() = buyer_id OR auth.uid() = provider_id)
    AND buyer_id <> provider_id
    AND public.is_user_active(auth.uid())
    AND EXISTS (
      SELECT 1 FROM public.skills s
      WHERE s.id = skill_chats.skill_id
        AND s.provider_id = skill_chats.provider_id
    )
  );

-- Strict RLS: skill_messages (SELECT & INSERT strictly buyer_id or provider_id)
DROP POLICY IF EXISTS skill_messages_participant_select ON public.skill_messages;
CREATE POLICY skill_messages_participant_select ON public.skill_messages
  FOR SELECT TO authenticated
  USING (
    auth.uid() = buyer_id
    OR auth.uid() = provider_id
    OR EXISTS (
      SELECT 1 FROM public.skill_chats sc
      WHERE sc.id = skill_messages.chat_id
        AND (sc.buyer_id = auth.uid() OR sc.provider_id = auth.uid())
    )
  );

DROP POLICY IF EXISTS skill_messages_participant_insert ON public.skill_messages;
CREATE POLICY skill_messages_participant_insert ON public.skill_messages
  FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = sender_id
    AND (auth.uid() = buyer_id OR auth.uid() = provider_id)
    AND public.is_user_active(auth.uid())
    AND EXISTS (
      SELECT 1 FROM public.skill_chats sc
      WHERE sc.id = skill_messages.chat_id
        AND sc.buyer_id = skill_messages.buyer_id
        AND sc.provider_id = skill_messages.provider_id
        AND (sc.buyer_id = auth.uid() OR sc.provider_id = auth.uid())
    )
  );

-- Strict RLS: skill_offers (Only provider inserts pending offer; only participants select; pay goes via RPC)
DROP POLICY IF EXISTS skill_offers_participant_select ON public.skill_offers;
CREATE POLICY skill_offers_participant_select ON public.skill_offers
  FOR SELECT TO authenticated
  USING (auth.uid() = buyer_id OR auth.uid() = provider_id);

DROP POLICY IF EXISTS skill_offers_provider_insert ON public.skill_offers;
CREATE POLICY skill_offers_provider_insert ON public.skill_offers
  FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = provider_id
    AND buyer_id <> provider_id
    AND status = 'pending'
    AND agreed_price > 0.00
    AND public.is_user_active(auth.uid())
    AND EXISTS (
      SELECT 1 FROM public.skill_chats sc
      WHERE sc.id = skill_offers.chat_id
        AND sc.skill_id = skill_offers.skill_id
        AND sc.buyer_id = skill_offers.buyer_id
        AND sc.provider_id = auth.uid()
    )
  );

-- Allow buyer to decline or provider to cancel a pending offer only (never direct 'accepted')
DROP POLICY IF EXISTS skill_offers_participant_cancel_decline ON public.skill_offers;
CREATE POLICY skill_offers_participant_cancel_decline ON public.skill_offers
  FOR UPDATE TO authenticated
  USING (
    status = 'pending'
    AND (auth.uid() = buyer_id OR auth.uid() = provider_id)
  )
  WITH CHECK (
    (auth.uid() = buyer_id AND status = 'declined')
    OR (auth.uid() = provider_id AND status = 'cancelled')
  );

-- ----------------------------------------------------------------------------
-- 6. SECURITY DEFINER RPC: pay_skill_offer(p_offer_id uuid)
--    1. Locks buyer profile (FOR UPDATE) & verifies wallet_balance >= agreed_price
--    2. Deducts agreed_price into escrow & records wallet_transaction
--    3. Creates order (status = 'paid') & skill_booking, marks offer 'accepted'
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.pay_skill_offer(p_offer_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller uuid := auth.uid();
  v_offer public.skill_offers;
  v_buyer public.profiles;
  v_skill public.skills;
  v_order public.orders;
  v_booking public.skill_bookings;
  v_order_number text;
  v_booking_date date;
  v_time_slot text;
BEGIN
  IF v_caller IS NULL THEN
    RAISE EXCEPTION 'Authentication required: Sign in before paying for a skill offer';
  END IF;

  IF NOT public.is_user_active(v_caller) THEN
    RAISE EXCEPTION 'Account suspended';
  END IF;

  SET LOCAL lock_timeout = '3s';

  -- Lock the offer row first
  SELECT * INTO v_offer
  FROM public.skill_offers
  WHERE id = p_offer_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Booking offer not found';
  END IF;

  IF v_offer.buyer_id <> v_caller THEN
    RAISE EXCEPTION 'Unauthorized: Only the buyer on this chat can accept and pay this offer';
  END IF;

  IF v_offer.status <> 'pending' THEN
    RAISE EXCEPTION 'Offer is no longer pending (current status: %)', v_offer.status;
  END IF;

  IF v_offer.agreed_price <= 0 THEN
    RAISE EXCEPTION 'Invalid offer price';
  END IF;

  SELECT * INTO v_skill
  FROM public.skills
  WHERE id = v_offer.skill_id;

  -- Lock buyer profile FOR UPDATE and verify wallet_balance >= offer.agreed_price
  SELECT * INTO v_buyer
  FROM public.profiles
  WHERE id = v_offer.buyer_id
    AND deleted_at IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Buyer profile not found';
  END IF;

  IF v_buyer.wallet_balance < v_offer.agreed_price THEN
    RAISE EXCEPTION 'Insufficient balance';
  END IF;

  -- Deduct agreed_price from buyer wallet into Campus Escrow
  UPDATE public.profiles
  SET wallet_balance = wallet_balance - v_offer.agreed_price,
      updated_at = now()
  WHERE id = v_offer.buyer_id
  RETURNING * INTO v_buyer;

  v_order_number := 'SKO-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
  v_booking_date := GREATEST(CURRENT_DATE, (v_offer.scheduled_date AT TIME ZONE 'UTC')::date);
  v_time_slot := left(
    to_char(v_offer.scheduled_date, 'HH24:MI') || ' Offer #' || upper(substr(v_offer.id::text, 1, 4)),
    40
  );

  -- Create unified escrow order (status = 'paid') so buyer_confirm_delivery handles 95/5 release
  INSERT INTO public.orders (
    order_number,
    buyer_id,
    seller_id,
    product_id,
    skill_id,
    offer_id,
    listing_type,
    quantity,
    unit_price,
    total_amount,
    delivery_location,
    status
  )
  VALUES (
    v_order_number,
    v_offer.buyer_id,
    v_offer.provider_id,
    NULL,
    v_offer.skill_id,
    v_offer.id,
    'skill',
    1,
    v_offer.agreed_price,
    v_offer.agreed_price,
    left(format(
      'Skill Offer (%s): %s',
      to_char(v_offer.scheduled_date, 'Mon DD, YYYY HH24:MI'),
      v_offer.description
    ), 500),
    'paid'
  )
  RETURNING * INTO v_order;

  -- Create matching skill_bookings record (status = 'paid')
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
    v_offer.skill_id,
    v_offer.buyer_id,
    v_offer.provider_id,
    v_booking_date,
    v_time_slot,
    v_offer.agreed_price,
    'paid'
  )
  RETURNING * INTO v_booking;

  -- Mark offer as accepted and link order/booking
  UPDATE public.skill_offers
  SET status = 'accepted',
      order_id = v_order.id,
      booking_id = v_booking.id,
      paid_at = now(),
      updated_at = now()
  WHERE id = v_offer.id;

  -- Record escrow debit transaction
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
    v_offer.buyer_id,
    'debit',
    'skill_escrow',
    v_offer.agreed_price,
    v_order.order_number,
    'success',
    jsonb_build_object(
      'offer_id', v_offer.id,
      'order_id', v_order.id,
      'booking_id', v_booking.id,
      'skill_id', v_offer.skill_id,
      'provider_id', v_offer.provider_id
    )
  );

  -- Notify provider that booking offer was accepted and funded into escrow
  INSERT INTO public.notifications (user_id, kind, title, message, reference_id)
  VALUES (
    v_offer.provider_id,
    'skill_booking',
    'Booking Offer Accepted & Paid #' || v_order.order_number,
    format('₦%s for "%s" is now held in Campus Escrow.', v_offer.agreed_price, COALESCE(v_skill.title, 'Skill Service')),
    v_order.id::text
  );

  RETURN jsonb_build_object(
    'success', true,
    'offer_id', v_offer.id,
    'order_id', v_order.id,
    'order_number', v_order.order_number,
    'booking_id', v_booking.id,
    'amount_paid', v_offer.agreed_price,
    'new_balance', v_buyer.wallet_balance,
    'status', 'accepted'
  );
EXCEPTION
  WHEN lock_not_available OR query_canceled THEN
    RAISE EXCEPTION 'High traffic, please retry';
END;
$$;

REVOKE ALL ON FUNCTION public.pay_skill_offer(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pay_skill_offer(uuid) TO authenticated;

-- ----------------------------------------------------------------------------
-- 7. UPDATE buyer_confirm_delivery TO RELEASE 95% TO PROVIDER & 5% TO SUPAADMIN
--    (Supports both Products AND Paid Skill Offer Bookings)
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
  v_offer public.skill_offers;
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

  IF v_order.listing_type = 'skill' THEN
    IF v_order.status NOT IN ('paid', 'preparing', 'shipped', 'delivered_by_vendor') THEN
      RAISE EXCEPTION 'Invalid skill booking state: cannot confirm delivery in status %', v_order.status;
    END IF;
  ELSE
    IF v_order.status NOT IN ('shipped', 'delivered_by_vendor') THEN
      RAISE EXCEPTION 'Invalid order state: order must be shipped or delivered_by_vendor';
    END IF;
  END IF;

  v_platform_fee := ROUND(v_order.total_amount * 0.05, 2);
  v_seller_payout := v_order.total_amount - v_platform_fee;
  v_super_admin_id := public.get_super_admin_id();

  -- Lock provider/seller & SupaAdmin revenue wallet in deterministic order
  PERFORM 1 FROM public.profiles WHERE id = v_order.seller_id FOR UPDATE;
  PERFORM 1 FROM public.platform_revenue_wallet WHERE id = 1 FOR UPDATE;

  -- Release 95% to the skill provider / vendor
  UPDATE public.profiles
  SET wallet_balance = wallet_balance + v_seller_payout,
      updated_at = now()
  WHERE id = v_order.seller_id;

  -- Release 5% to SupaAdmin platform revenue wallet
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

  -- Sync linked skill_bookings row if this order came from pay_skill_offer
  IF v_order.offer_id IS NOT NULL THEN
    SELECT * INTO v_offer FROM public.skill_offers WHERE id = v_order.offer_id;
    IF FOUND AND v_offer.booking_id IS NOT NULL THEN
      UPDATE public.skill_bookings
      SET status = 'completed',
          platform_fee = v_platform_fee,
          provider_payout = v_seller_payout,
          updated_at = now()
      WHERE id = v_offer.booking_id;
    END IF;
  END IF;

  INSERT INTO public.wallet_transactions (user_id, type, category, amount, reference, status, metadata)
  VALUES
    (
      v_order.seller_id,
      'credit',
      'order_payout',
      v_seller_payout,
      v_order.order_number || '-PAYOUT',
      'success',
      jsonb_build_object('order_id', v_order.id, 'listing_type', v_order.listing_type, 'commission_deducted', v_platform_fee)
    ),
    (
      v_super_admin_id,
      'credit',
      'platform_commission',
      v_platform_fee,
      v_order.order_number || '-FEE',
      'success',
      jsonb_build_object('order_id', v_order.id, 'listing_type', v_order.listing_type, 'rate', 0.05)
    );

  INSERT INTO public.notifications (user_id, kind, title, message, reference_id)
  VALUES (
    v_order.seller_id,
    'commission',
    'Escrow Released #' || v_order.order_number,
    format('₦%s (95%% payout) has been credited to your wallet (₦%s 5%% platform fee settled).', v_seller_payout, v_platform_fee),
    v_order.id::text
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
-- 8. REALTIME PUBLICATION & NOTIFICATION TRIGGERS FOR SKILL CHAT & OFFERS
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.notify_on_skill_message()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_recipient_id uuid;
  v_sender_name text;
  v_chat public.skill_chats;
BEGIN
  SELECT * INTO v_chat FROM public.skill_chats WHERE id = NEW.chat_id;
  IF NOT FOUND THEN
    RETURN NEW;
  END IF;

  v_recipient_id := CASE WHEN NEW.sender_id = v_chat.buyer_id THEN v_chat.provider_id ELSE v_chat.buyer_id END;
  SELECT full_name INTO v_sender_name FROM public.profiles WHERE id = NEW.sender_id;

  INSERT INTO public.notifications (user_id, kind, title, message, reference_id)
  VALUES (
    v_recipient_id,
    'skill_booking',
    format('Skill Chat from %s', COALESCE(v_sender_name, 'Campus Student')),
    left(NEW.content, 140),
    v_chat.skill_id::text
  );

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_skill_message ON public.skill_messages;
CREATE TRIGGER trg_notify_skill_message
  AFTER INSERT ON public.skill_messages
  FOR EACH ROW
  EXECUTE FUNCTION public.notify_on_skill_message();

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.skill_messages;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.skill_offers;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
  END IF;
END;
$$;
