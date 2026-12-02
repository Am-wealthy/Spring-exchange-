-- ============================================================================
-- Gozie Poly Connect — 11_performance_and_rbac_hardening.sql
-- Production Database Performance Indexes, Strict RBAC & Wallet Lockdown
-- Safe to run multiple times (idempotent) in Supabase SQL Editor.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. COMPOSITE INDEXES FOR FAST 12-ITEM PAGINATION (.range() QUERIES)
-- ----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_products_active_feed_created
  ON public.products(is_active, is_flash_drop, created_at DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_skills_active_created
  ON public.skills(is_active, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_videos_feed_created
  ON public.videos(created_at DESC);

CREATE INDEX IF NOT EXISTS idx_school_news_feed_pinned_created
  ON public.school_news(is_pinned DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_orders_buyer_created
  ON public.orders(buyer_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_orders_seller_created
  ON public.orders(seller_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_notifications_user_created
  ON public.notifications(user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_video_likes_user_video
  ON public.video_likes(user_id, video_id);

-- ----------------------------------------------------------------------------
-- 2. IDEMPOTENCY KEY UNIQUENESS FOR ORDERS & PAID ADS
-- ----------------------------------------------------------------------------
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS idempotency_key text;

CREATE UNIQUE INDEX IF NOT EXISTS uq_orders_buyer_idempotency
  ON public.orders(buyer_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

ALTER TABLE public.ads
  ADD COLUMN IF NOT EXISTS idempotency_key text;

CREATE UNIQUE INDEX IF NOT EXISTS uq_ads_advertiser_idempotency
  ON public.ads(advertiser_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- ----------------------------------------------------------------------------
-- 3. WALLET & LEDGER ZERO-TRUST LOCKDOWN (SERVER / SECURITY DEFINER ONLY)
-- ----------------------------------------------------------------------------
REVOKE UPDATE (wallet_balance, role, is_banned, email) ON public.profiles FROM authenticated, anon;
REVOKE INSERT, UPDATE, DELETE ON public.wallet_transactions FROM authenticated, anon;
REVOKE INSERT, UPDATE, DELETE ON public.orders FROM authenticated, anon;
REVOKE INSERT, UPDATE, DELETE ON public.platform_revenue_wallet FROM authenticated, anon;

-- Ensure vendor_withdrawals table cannot be modified by clients directly
DO $$
BEGIN
  IF to_regclass('public.vendor_withdrawals') IS NOT NULL THEN
    EXECUTE 'ALTER TABLE public.vendor_withdrawals ENABLE ROW LEVEL SECURITY';
    EXECUTE 'REVOKE INSERT, UPDATE, DELETE ON public.vendor_withdrawals FROM authenticated, anon';
    EXECUTE 'GRANT SELECT ON public.vendor_withdrawals TO authenticated';
    EXECUTE 'DROP POLICY IF EXISTS vendor_withdrawals_owner_or_super_select ON public.vendor_withdrawals';
    EXECUTE $policy$
      CREATE POLICY vendor_withdrawals_owner_or_super_select ON public.vendor_withdrawals
        FOR SELECT TO authenticated
        USING (
          auth.uid() = user_id
          OR public.get_user_role(auth.uid()) = 'super_admin'
        )
    $policy$;
  END IF;
END
$$;

-- ----------------------------------------------------------------------------
-- 4. STRICT RBAC & OWNER-ONLY MUTATIONS FOR PRODUCTS, SKILLS & VIDEOS
-- ----------------------------------------------------------------------------
-- Products: active students can ONLY insert/update/delete their own products (or super_admin delete)
DROP POLICY IF EXISTS products_auth_insert ON public.products;
CREATE POLICY products_auth_insert ON public.products
  FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = seller_id
    AND public.is_user_active(auth.uid())
  );

DROP POLICY IF EXISTS products_owner_update ON public.products;
CREATE POLICY products_owner_update ON public.products
  FOR UPDATE TO authenticated
  USING (auth.uid() = seller_id AND public.is_user_active(auth.uid()))
  WITH CHECK (auth.uid() = seller_id AND public.is_user_active(auth.uid()));

DROP POLICY IF EXISTS products_owner_or_admin_delete ON public.products;
CREATE POLICY products_owner_or_admin_delete ON public.products
  FOR DELETE TO authenticated
  USING (
    (auth.uid() = seller_id AND public.is_user_active(auth.uid()))
    OR public.get_user_role(auth.uid()) = 'super_admin'
  );

-- Skills: active students can ONLY insert/update/delete their own skill listings
DROP POLICY IF EXISTS skills_auth_insert ON public.skills;
CREATE POLICY skills_auth_insert ON public.skills
  FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = provider_id
    AND public.is_user_active(auth.uid())
  );

DROP POLICY IF EXISTS skills_owner_update ON public.skills;
CREATE POLICY skills_owner_update ON public.skills
  FOR UPDATE TO authenticated
  USING (auth.uid() = provider_id AND public.is_user_active(auth.uid()))
  WITH CHECK (auth.uid() = provider_id AND public.is_user_active(auth.uid()));

DROP POLICY IF EXISTS skills_owner_delete ON public.skills;
CREATE POLICY skills_owner_delete ON public.skills
  FOR DELETE TO authenticated
  USING (
    (auth.uid() = provider_id AND public.is_user_active(auth.uid()))
    OR public.get_user_role(auth.uid()) = 'super_admin'
  );

-- Videos: active students can ONLY insert/update/delete their own videos (admins may moderate delete)
DROP POLICY IF EXISTS videos_auth_insert ON public.videos;
CREATE POLICY videos_auth_insert ON public.videos
  FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = uploader_id
    AND public.is_user_active(auth.uid())
  );

DROP POLICY IF EXISTS videos_owner_update ON public.videos;
CREATE POLICY videos_owner_update ON public.videos
  FOR UPDATE TO authenticated
  USING (auth.uid() = uploader_id AND public.is_user_active(auth.uid()))
  WITH CHECK (auth.uid() = uploader_id AND public.is_user_active(auth.uid()));

DROP POLICY IF EXISTS videos_owner_or_admin_delete ON public.videos;
CREATE POLICY videos_owner_or_admin_delete ON public.videos
  FOR DELETE TO authenticated
  USING (
    (auth.uid() = uploader_id AND public.is_user_active(auth.uid()))
    OR public.get_user_role(auth.uid()) IN ('school_admin', 'super_admin')
  );

-- School News: strictly School Admin or Supa Admin write access
DROP POLICY IF EXISTS school_news_admin_insert ON public.school_news;
CREATE POLICY school_news_admin_insert ON public.school_news
  FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = author_id
    AND public.get_user_role(auth.uid()) IN ('school_admin', 'super_admin')
    AND public.is_user_active(auth.uid())
  );

DROP POLICY IF EXISTS school_news_admin_update ON public.school_news;
CREATE POLICY school_news_admin_update ON public.school_news
  FOR UPDATE TO authenticated
  USING (public.get_user_role(auth.uid()) IN ('school_admin', 'super_admin'))
  WITH CHECK (public.get_user_role(auth.uid()) IN ('school_admin', 'super_admin'));

DROP POLICY IF EXISTS school_news_admin_delete ON public.school_news;
CREATE POLICY school_news_admin_delete ON public.school_news
  FOR DELETE TO authenticated
  USING (public.get_user_role(auth.uid()) IN ('school_admin', 'super_admin'));
