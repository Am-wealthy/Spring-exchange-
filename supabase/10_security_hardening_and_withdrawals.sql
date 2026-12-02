-- ============================================================================
-- Gozie Poly Connect — 10_security_hardening_and_withdrawals.sql
-- Consolidated Security & Reliability Hardening:
--   1. Restrict public.profiles SELECT to owner / school_admin / super_admin
--   2. Prevent videos.like_count / share_count forging on INSERT
--   3. Harden ads.target_link against unsafe URL schemes / HTML injection
--   4. Atomic Squad order verification & replay-proof payment_reference RPC
--   5. Migrate hybrid skill chat storage from local JSON into Supabase + Realtime
--   6. Schedule release_expired_escrow_orders() in pg_cron (every 5 minutes)
--   7. Vendor bank withdrawal ledger & atomic two-phase debit/reversal RPCs
-- Safe to run multiple times (idempotent) in Supabase SQL Editor.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. PROFILES PII LOCKDOWN (Hide email & wallet_balance from other students)
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS profiles_anon_select ON public.profiles;
REVOKE ALL ON public.profiles FROM anon;

DROP POLICY IF EXISTS profiles_auth_select ON public.profiles;
CREATE POLICY profiles_auth_select ON public.profiles
  FOR SELECT TO authenticated
  USING (
    (auth.uid() = id AND deleted_at IS NULL)
    OR public.get_user_role(auth.uid()) IN ('school_admin', 'super_admin')
  );

-- Public display directory remains accessible for marketplace cards & chat headers
CREATE OR REPLACE VIEW public.public_profiles
WITH (security_invoker = false) AS
SELECT id, full_name, avatar_url, avatar_public_id
FROM public.profiles
WHERE NOT is_banned
  AND deleted_at IS NULL;

GRANT SELECT ON public.public_profiles TO anon, authenticated;

-- ----------------------------------------------------------------------------
-- 2. PREVENT VIDEOS COUNTER FORGERY ON INSERT
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enforce_videos_initial_counters()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.like_count := 0;
  NEW.share_count := 0;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_videos_zero_counters ON public.videos;
CREATE TRIGGER trg_videos_zero_counters
  BEFORE INSERT ON public.videos
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_videos_initial_counters();

-- ----------------------------------------------------------------------------
-- 3. ADS.TARGET_LINK SCHEME SAFETY CHECK
-- ----------------------------------------------------------------------------
UPDATE public.ads
SET target_link = ''
WHERE target_link ~* '^\s*(javascript|vbscript|data|http):'
   OR target_link ~ '[<>]';

ALTER TABLE public.ads DROP CONSTRAINT IF EXISTS ads_target_link_safe_chk;
ALTER TABLE public.ads
  ADD CONSTRAINT ads_target_link_safe_chk CHECK (
    target_link !~* '^\s*(javascript|vbscript|data|http):'
    AND target_link !~ '[<>]'
  );

-- ----------------------------------------------------------------------------
-- 4. SQUAD PAYMENT REFERENCE REPLAY GUARD & SERVER-VERIFIED ORDER RPC
-- ----------------------------------------------------------------------------
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS payment_reference text;

CREATE UNIQUE INDEX IF NOT EXISTS uq_orders_payment_reference
  ON public.orders(payment_reference)
  WHERE payment_reference IS NOT NULL;

CREATE OR REPLACE FUNCTION public.record_verified_squad_order(
  p_buyer_id uuid,
  p_product_id uuid,
  p_quantity integer,
  p_delivery_location text,
  p_order_number text,
  p_transaction_ref text,
  p_verified_amount_naira numeric
)
RETURNS public.orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_clean_ref text := btrim(COALESCE(p_transaction_ref, ''));
  v_clean_order_no text := NULLIF(btrim(COALESCE(p_order_number, '')), '');
  v_existing public.orders;
  v_product public.products;
  v_unit_price numeric(12,2);
  v_total_amount numeric(12,2);
  v_platform_fee numeric(12,2);
  v_seller_payout numeric(12,2);
  v_order public.orders;
BEGIN
  IF p_buyer_id IS NULL THEN
    RAISE EXCEPTION 'Buyer ID is required';
  END IF;

  IF v_clean_ref = '' THEN
    RAISE EXCEPTION 'Verified Squad transaction_ref is required';
  END IF;

  IF p_quantity IS NULL OR p_quantity < 1 OR p_quantity > 50 THEN
    RAISE EXCEPTION 'Quantity must be between 1 and 50';
  END IF;

  -- Replay/Idempotency check on transaction_ref
  SELECT * INTO v_existing
  FROM public.orders
  WHERE payment_reference = v_clean_ref
  LIMIT 1;

  IF FOUND THEN
    IF v_existing.buyer_id <> p_buyer_id THEN
      RAISE EXCEPTION 'Squad transaction reference belongs to another account';
    END IF;
    RETURN v_existing;
  END IF;

  IF NOT public.is_user_active(p_buyer_id) THEN
    RAISE EXCEPTION 'Account suspended';
  END IF;

  SET LOCAL lock_timeout = '3s';

  SELECT * INTO v_product
  FROM public.products
  WHERE id = p_product_id
    AND deleted_at IS NULL
  FOR UPDATE;

  IF NOT FOUND OR NOT v_product.is_active THEN
    RAISE EXCEPTION 'Product not available';
  END IF;

  IF v_product.listing_type <> 'product' THEN
    RAISE EXCEPTION 'Skills cannot be purchased via product checkout';
  END IF;

  IF v_product.seller_id = p_buyer_id THEN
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
    RAISE EXCEPTION 'Insufficient product stock';
  END IF;

  v_total_amount := ROUND(v_unit_price * p_quantity, 2);
  IF p_verified_amount_naira IS NULL OR p_verified_amount_naira + 0.01 < v_total_amount THEN
    RAISE EXCEPTION 'Verified Squad payment amount (₦%) is less than order total (₦%)',
      COALESCE(p_verified_amount_naira, 0), v_total_amount;
  END IF;

  UPDATE public.products
  SET stock_quantity = stock_quantity - p_quantity,
      updated_at = now()
  WHERE id = p_product_id;

  v_platform_fee := ROUND(v_total_amount * 0.05, 2);
  v_seller_payout := v_total_amount - v_platform_fee;

  IF v_clean_order_no IS NULL THEN
    v_clean_order_no := 'GPC-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
  END IF;

  INSERT INTO public.orders (
    order_number,
    buyer_id,
    seller_id,
    product_id,
    listing_type,
    quantity,
    unit_price,
    total_amount,
    platform_fee,
    seller_payout,
    delivery_location,
    status,
    payment_reference,
    resolution_note
  )
  VALUES (
    v_clean_order_no,
    p_buyer_id,
    v_product.seller_id,
    v_product.id,
    'product',
    p_quantity,
    v_unit_price,
    v_total_amount,
    v_platform_fee,
    v_seller_payout,
    left(btrim(COALESCE(p_delivery_location, '')), 500),
    'paid',
    v_clean_ref,
    'Squad Ref: ' || v_clean_ref
  )
  RETURNING * INTO v_order;

  INSERT INTO public.notifications (user_id, kind, title, message, reference_id)
  VALUES (
    v_product.seller_id,
    'order',
    'New Squad Order #' || v_order.order_number,
    format('%sx %s — Deliver to: %s', p_quantity, v_product.title, left(btrim(COALESCE(p_delivery_location, '')), 200)),
    v_order.id::text
  );

  RETURN v_order;
EXCEPTION
  WHEN unique_violation THEN
    SELECT * INTO v_existing
    FROM public.orders
    WHERE payment_reference = v_clean_ref
    LIMIT 1;
    IF FOUND AND v_existing.buyer_id = p_buyer_id THEN
      RETURN v_existing;
    END IF;
    RAISE;
  WHEN lock_not_available OR query_canceled THEN
    RAISE EXCEPTION 'High traffic, please retry';
END;
$$;

REVOKE ALL ON FUNCTION public.record_verified_squad_order(uuid, uuid, integer, text, text, text, numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_verified_squad_order(uuid, uuid, integer, text, text, text, numeric) TO service_role;

-- ----------------------------------------------------------------------------
-- 5. SUPABASE PERSISTENCE FOR HYBRID SKILL CHATS + REALTIME PUBLICATION
--    (Replaces ephemeral .data/skill-chats.json with Postgres + Realtime)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.hybrid_skill_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_message_id text,
  room_id text NOT NULL CHECK (char_length(btrim(room_id)) BETWEEN 3 AND 240),
  listing_id text NOT NULL CHECK (char_length(btrim(listing_id)) BETWEEN 1 AND 128),
  listing_title text NOT NULL DEFAULT 'Campus Skill',
  sender_user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  sender_key text NOT NULL,
  sender_name text NOT NULL DEFAULT 'Campus Student',
  sender_avatar_url text,
  recipient_key text NOT NULL,
  recipient_name text NOT NULL DEFAULT 'Skill Provider',
  message_type text NOT NULL DEFAULT 'text' CHECK (message_type IN ('text', 'offer')),
  offer_id text,
  offer_payload jsonb,
  content text NOT NULL CHECK (char_length(btrim(content)) BETWEEN 1 AND 1200),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_hybrid_skill_messages_room
  ON public.hybrid_skill_messages(room_id, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_hybrid_skill_messages_sender
  ON public.hybrid_skill_messages(sender_key, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_hybrid_skill_messages_recipient
  ON public.hybrid_skill_messages(recipient_key, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_hybrid_skill_messages_offer
  ON public.hybrid_skill_messages(room_id, offer_id)
  WHERE offer_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_hybrid_skill_messages_client_id
  ON public.hybrid_skill_messages(room_id, client_message_id)
  WHERE client_message_id IS NOT NULL;

REVOKE ALL ON public.hybrid_skill_messages FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.hybrid_skill_messages TO authenticated;
ALTER TABLE public.hybrid_skill_messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS hybrid_skill_messages_participant_select ON public.hybrid_skill_messages;
CREATE POLICY hybrid_skill_messages_participant_select ON public.hybrid_skill_messages
  FOR SELECT TO authenticated
  USING (
    sender_user_id = auth.uid()
    OR lower(sender_key) = lower(COALESCE(auth.jwt()->>'email', ''))
    OR lower(recipient_key) = lower(COALESCE(auth.jwt()->>'email', ''))
  );

-- Ensure core realtime tables are published for Supabase Realtime listeners
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.skill_chats;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.skill_messages;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.skill_offers;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.orders;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
  END IF;
END;
$$;

-- ----------------------------------------------------------------------------
-- 6. EXPAND WALLET TRANSACTION CATEGORIES & CREATE VENDOR WITHDRAWALS
-- ----------------------------------------------------------------------------
ALTER TABLE public.wallet_transactions DROP CONSTRAINT IF EXISTS wallet_transactions_category_check;
ALTER TABLE public.wallet_transactions
  ADD CONSTRAINT wallet_transactions_category_check CHECK (
    category IN (
      'wallet_funding',
      'order_escrow',
      'order_payout',
      'order_refund',
      'platform_commission',
      'skill_escrow',
      'skill_payout',
      'ad_payment',
      'ad_refund',
      'admin_withdrawal',
      'vendor_withdrawal',
      'withdrawal_reversal'
    )
  );

CREATE TABLE IF NOT EXISTS public.vendor_withdrawals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  amount numeric(12,2) NOT NULL CHECK (amount >= 500.00 AND amount <= 5000000.00),
  bank_code text NOT NULL CHECK (bank_code ~ '^[0-9]{3,10}$'),
  bank_name text NOT NULL CHECK (char_length(btrim(bank_name)) BETWEEN 2 AND 120),
  account_number text NOT NULL CHECK (account_number ~ '^[0-9]{10}$'),
  account_name text NOT NULL CHECK (char_length(btrim(account_name)) BETWEEN 2 AND 140),
  transaction_reference text NOT NULL UNIQUE,
  squad_transfer_ref text,
  status text NOT NULL DEFAULT 'processing' CHECK (status IN ('processing', 'completed', 'failed', 'reversed')),
  failure_reason text,
  idempotency_key uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_vendor_withdrawals_user_created
  ON public.vendor_withdrawals(user_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS uq_vendor_withdrawals_user_idempotency
  ON public.vendor_withdrawals(user_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

REVOKE ALL ON public.vendor_withdrawals FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.vendor_withdrawals TO authenticated;
ALTER TABLE public.vendor_withdrawals ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS vendor_withdrawals_own_select ON public.vendor_withdrawals;
CREATE POLICY vendor_withdrawals_own_select ON public.vendor_withdrawals
  FOR SELECT TO authenticated
  USING (
    auth.uid() = user_id
    OR public.get_user_role(auth.uid()) = 'super_admin'
  );

-- Phase 1 RPC: Atomically lock user wallet, verify balance, deduct funds, create processing withdrawal
CREATE OR REPLACE FUNCTION public.request_vendor_withdrawal(
  p_user_id uuid,
  p_amount numeric,
  p_bank_code text,
  p_bank_name text,
  p_account_number text,
  p_account_name text,
  p_transaction_reference text,
  p_idempotency_key uuid DEFAULT NULL
)
RETURNS public.vendor_withdrawals
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_existing public.vendor_withdrawals;
  v_profile public.profiles;
  v_withdrawal public.vendor_withdrawals;
  v_clean_amount numeric(12,2) := ROUND(COALESCE(p_amount, 0), 2);
  v_clean_ref text := btrim(COALESCE(p_transaction_reference, ''));
BEGIN
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'User ID is required';
  END IF;

  IF v_clean_amount < 500.00 OR v_clean_amount > 5000000.00 THEN
    RAISE EXCEPTION 'Withdrawal amount must be between ₦500 and ₦5,000,000';
  END IF;

  IF v_clean_ref = '' THEN
    RAISE EXCEPTION 'Unique transaction reference is required';
  END IF;

  IF p_idempotency_key IS NOT NULL THEN
    SELECT * INTO v_existing
    FROM public.vendor_withdrawals
    WHERE user_id = p_user_id
      AND idempotency_key = p_idempotency_key
    LIMIT 1;
    IF FOUND THEN
      RETURN v_existing;
    END IF;
  END IF;

  SET LOCAL lock_timeout = '3s';

  SELECT * INTO v_profile
  FROM public.profiles
  WHERE id = p_user_id
    AND deleted_at IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Wallet profile not found';
  END IF;

  IF v_profile.is_banned THEN
    RAISE EXCEPTION 'Account suspended';
  END IF;

  IF v_profile.wallet_balance < v_clean_amount THEN
    RAISE EXCEPTION 'Insufficient wallet balance (available: ₦%)', v_profile.wallet_balance;
  END IF;

  UPDATE public.profiles
  SET wallet_balance = wallet_balance - v_clean_amount,
      updated_at = now()
  WHERE id = p_user_id;

  INSERT INTO public.vendor_withdrawals (
    user_id,
    amount,
    bank_code,
    bank_name,
    account_number,
    account_name,
    transaction_reference,
    status,
    idempotency_key
  )
  VALUES (
    p_user_id,
    v_clean_amount,
    btrim(p_bank_code),
    left(btrim(p_bank_name), 120),
    btrim(p_account_number),
    left(btrim(p_account_name), 140),
    v_clean_ref,
    'processing',
    p_idempotency_key
  )
  RETURNING * INTO v_withdrawal;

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
    'debit',
    'vendor_withdrawal',
    v_clean_amount,
    v_clean_ref,
    'pending',
    jsonb_build_object(
      'withdrawal_id', v_withdrawal.id,
      'bank_code', v_withdrawal.bank_code,
      'bank_name', v_withdrawal.bank_name,
      'account_number', v_withdrawal.account_number,
      'account_name', v_withdrawal.account_name
    )
  );

  RETURN v_withdrawal;
EXCEPTION
  WHEN unique_violation THEN
    IF p_idempotency_key IS NOT NULL THEN
      SELECT * INTO v_existing
      FROM public.vendor_withdrawals
      WHERE user_id = p_user_id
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

REVOKE ALL ON FUNCTION public.request_vendor_withdrawal(uuid, numeric, text, text, text, text, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.request_vendor_withdrawal(uuid, numeric, text, text, text, text, text, uuid) TO service_role;

-- Phase 2 RPC: Finalize completed payout OR atomically reverse/refund wallet on Squad Transfer failure
CREATE OR REPLACE FUNCTION public.finalize_vendor_withdrawal(
  p_withdrawal_id uuid,
  p_success boolean,
  p_squad_transfer_ref text DEFAULT NULL,
  p_failure_reason text DEFAULT NULL
)
RETURNS public.vendor_withdrawals
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_w public.vendor_withdrawals;
BEGIN
  SET LOCAL lock_timeout = '3s';

  SELECT * INTO v_w
  FROM public.vendor_withdrawals
  WHERE id = p_withdrawal_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Withdrawal record not found';
  END IF;

  -- Idempotency guard so retries never double-refund or mutate settled payouts
  IF v_w.status IN ('completed', 'reversed', 'failed') THEN
    RETURN v_w;
  END IF;

  IF p_success THEN
    UPDATE public.vendor_withdrawals
    SET status = 'completed',
        squad_transfer_ref = NULLIF(btrim(COALESCE(p_squad_transfer_ref, '')), ''),
        updated_at = now()
    WHERE id = p_withdrawal_id
    RETURNING * INTO v_w;

    UPDATE public.wallet_transactions
    SET status = 'success'
    WHERE user_id = v_w.user_id
      AND reference = v_w.transaction_reference
      AND category = 'vendor_withdrawal';

    INSERT INTO public.notifications (user_id, kind, title, message, reference_id)
    VALUES (
      v_w.user_id,
      'wallet',
      'Bank Withdrawal Sent',
      format('₦%s has been transferred to %s (%s • %s).', v_w.amount, v_w.account_name, v_w.bank_name, v_w.account_number),
      v_w.transaction_reference
    );
  ELSE
    PERFORM 1 FROM public.profiles WHERE id = v_w.user_id FOR UPDATE;

    UPDATE public.profiles
    SET wallet_balance = wallet_balance + v_w.amount,
        updated_at = now()
    WHERE id = v_w.user_id;

    UPDATE public.vendor_withdrawals
    SET status = 'reversed',
        failure_reason = left(btrim(COALESCE(p_failure_reason, 'Bank transfer rejected')), 400),
        updated_at = now()
    WHERE id = p_withdrawal_id
    RETURNING * INTO v_w;

    UPDATE public.wallet_transactions
    SET status = 'failed'
    WHERE user_id = v_w.user_id
      AND reference = v_w.transaction_reference
      AND category = 'vendor_withdrawal';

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
      v_w.user_id,
      'credit',
      'withdrawal_reversal',
      v_w.amount,
      v_w.transaction_reference || '-REV',
      'success',
      jsonb_build_object(
        'withdrawal_id', v_w.id,
        'reason', v_w.failure_reason
      )
    );

    INSERT INTO public.notifications (user_id, kind, title, message, reference_id)
    VALUES (
      v_w.user_id,
      'wallet',
      'Withdrawal Reversed to Wallet',
      format('₦%s bank transfer failed (%s) and was automatically refunded to your wallet.', v_w.amount, v_w.failure_reason),
      v_w.transaction_reference
    );
  END IF;

  RETURN v_w;
END;
$$;

REVOKE ALL ON FUNCTION public.finalize_vendor_withdrawal(uuid, boolean, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finalize_vendor_withdrawal(uuid, boolean, text, text) TO service_role;

-- ----------------------------------------------------------------------------
-- 7. SCHEDULE release_expired_escrow_orders() IN pg_cron (EVERY 5 MINUTES)
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'cron') THEN
    PERFORM cron.unschedule(jobid)
    FROM cron.job
    WHERE jobname = 'gpc-release-expired-escrow';

    PERFORM cron.schedule(
      'gpc-release-expired-escrow',
      '*/5 * * * *',
      'SELECT public.release_expired_escrow_orders();'
    );
  END IF;
EXCEPTION
  WHEN OTHERS THEN
    RAISE NOTICE 'pg_cron escrow release schedule skipped (%). Enable pg_cron in Supabase Database -> Extensions if needed.', SQLERRM;
END;
$$;

NOTIFY pgrst, 'reload schema';
