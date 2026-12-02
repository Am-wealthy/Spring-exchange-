-- ============================================================================
-- Gozie Poly Connect — 01_schema_and_rls.sql
-- Zero-Trust PostgreSQL Schema, Signup Triggers, Column Privileges & RLS
-- Target: Supabase (PostgreSQL 15+)
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. PROFILES TABLE (LINKED TO SUPABASE auth.users)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name text NOT NULL DEFAULT 'Campus Student',
  email text NOT NULL UNIQUE,
  avatar_url text,
  avatar_public_id text,
  role text NOT NULL DEFAULT 'student' CHECK (role IN ('student', 'school_admin', 'super_admin')),
  is_banned boolean NOT NULL DEFAULT false,
  wallet_balance numeric(12,2) NOT NULL DEFAULT 0.00 CHECK (wallet_balance >= 0.00),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT profiles_avatar_cloudinary_chk CHECK (
    avatar_url IS NULL OR avatar_url ~ '^https://(res\.)?cloudinary\.com/'
  )
);

CREATE INDEX IF NOT EXISTS idx_profiles_role ON public.profiles(role);
CREATE INDEX IF NOT EXISTS idx_profiles_email ON public.profiles(email);

-- Dedicated Platform Revenue Wallet (5% commissions + 100% student ad fees)
CREATE TABLE IF NOT EXISTS public.platform_revenue_wallet (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  balance numeric(14,2) NOT NULL DEFAULT 0.00 CHECK (balance >= 0.00),
  total_commissions numeric(14,2) NOT NULL DEFAULT 0.00 CHECK (total_commissions >= 0.00),
  total_ad_revenue numeric(14,2) NOT NULL DEFAULT 0.00 CHECK (total_ad_revenue >= 0.00),
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.platform_revenue_wallet (id, balance, total_commissions, total_ad_revenue)
VALUES (1, 0.00, 0.00, 0.00)
ON CONFLICT (id) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 2. AUTH SIGNUP TRIGGER & SECURITY HELPER FUNCTIONS
-- ----------------------------------------------------------------------------
-- Always force new signups to 'student' with 0.00 wallet_balance regardless of client metadata
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_full_name text;
  v_avatar text;
BEGIN
  v_full_name := COALESCE(
    NULLIF(btrim(NEW.raw_user_meta_data->>'full_name'), ''),
    NULLIF(btrim(NEW.raw_user_meta_data->>'name'), ''),
    split_part(COALESCE(NEW.email, 'student@goziepoly.edu.ng'), '@', 1)
  );

  v_avatar := NULLIF(btrim(NEW.raw_user_meta_data->>'avatar_url'), '');
  IF v_avatar IS NOT NULL AND v_avatar !~ '^https://(res\.)?cloudinary\.com/' THEN
    v_avatar := NULL;
  END IF;

  INSERT INTO public.profiles (
    id,
    full_name,
    email,
    avatar_url,
    role,
    is_banned,
    wallet_balance
  )
  VALUES (
    NEW.id,
    left(v_full_name, 120),
    lower(COALESCE(NEW.email, NEW.id::text || '@users.local')),
    v_avatar,
    'student',
    false,
    0.00
  )
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_user();

CREATE OR REPLACE FUNCTION public.get_user_role(p_uid uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT role FROM public.profiles WHERE id = p_uid LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.is_user_active(p_uid uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT COALESCE((SELECT NOT is_banned FROM public.profiles WHERE id = p_uid LIMIT 1), false);
$$;

REVOKE ALL ON FUNCTION public.get_user_role(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_user_role(uuid) TO anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.is_user_active(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_user_active(uuid) TO anon, authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 3. WALLET LEDGER TABLE
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.wallet_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  type text NOT NULL CHECK (type IN ('credit', 'debit')),
  category text NOT NULL CHECK (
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
      'admin_withdrawal'
    )
  ),
  amount numeric(12,2) NOT NULL CHECK (amount > 0.00),
  reference text NOT NULL,
  status text NOT NULL DEFAULT 'success' CHECK (status IN ('pending', 'success', 'failed', 'reversed')),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_wallet_tx_user_created ON public.wallet_transactions(user_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS uq_wallet_tx_squad_funding_ref
  ON public.wallet_transactions(reference)
  WHERE category = 'wallet_funding' AND status = 'success';

-- ----------------------------------------------------------------------------
-- 4. PRODUCTS, FLASH DROPS & SKILLS TABLES
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  seller_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 3 AND 160),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 2000),
  category text NOT NULL DEFAULT 'General',
  price numeric(12,2) NOT NULL CHECK (price > 0.00),
  is_flash_drop boolean NOT NULL DEFAULT false,
  original_price numeric(12,2),
  flash_price numeric(12,2),
  stock_quantity integer NOT NULL CHECK (stock_quantity >= 0),
  duration_minutes integer CHECK (duration_minutes IS NULL OR (duration_minutes BETWEEN 30 AND 180)),
  expires_at timestamptz,
  image_url text,
  zone text NOT NULL DEFAULT 'School Hostel',
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT products_flash_drop_pricing_chk CHECK (
    (NOT is_flash_drop)
    OR (
      flash_price IS NOT NULL
      AND original_price IS NOT NULL
      AND flash_price > 0.00
      AND original_price > flash_price
      AND duration_minutes IS NOT NULL
    )
  )
);

CREATE INDEX IF NOT EXISTS idx_products_seller ON public.products(seller_id);
CREATE INDEX IF NOT EXISTS idx_products_active_flash ON public.products(is_active, is_flash_drop, expires_at);

-- Server-enforced Flash Drop expiration window (prevents client clock/expiry tampering)
CREATE OR REPLACE FUNCTION public.enforce_product_flash_window()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.stock_quantity < 1 AND TG_OP = 'INSERT' THEN
    RAISE EXCEPTION 'Initial stock_quantity must be at least 1';
  END IF;

  IF NEW.is_flash_drop THEN
    IF NEW.duration_minutes IS NULL OR NEW.duration_minutes < 30 OR NEW.duration_minutes > 180 THEN
      RAISE EXCEPTION 'Flash drop duration_minutes must be between 30 and 180';
    END IF;
    IF NEW.original_price IS NULL OR NEW.flash_price IS NULL OR NEW.flash_price <= 0 OR NEW.original_price <= NEW.flash_price THEN
      RAISE EXCEPTION 'Flash drop requires original_price > flash_price > 0';
    END IF;
    NEW.price := NEW.flash_price;
    IF TG_OP = 'INSERT' THEN
      NEW.expires_at := now() + make_interval(mins => NEW.duration_minutes);
    END IF;
  ELSE
    NEW.expires_at := NULL;
    NEW.flash_price := NULL;
    NEW.original_price := NULL;
    NEW.duration_minutes := NULL;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_products_enforce_flash ON public.products;
CREATE TRIGGER trg_products_enforce_flash
  BEFORE INSERT OR UPDATE ON public.products
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_product_flash_window();

-- Dedicated view for active Flash Drops (inherits RLS via security_invoker)
CREATE OR REPLACE VIEW public.flash_drops
WITH (security_invoker = true) AS
SELECT *
FROM public.products
WHERE is_flash_drop = true
  AND is_active = true
  AND stock_quantity > 0
  AND expires_at > now();

CREATE TABLE IF NOT EXISTS public.skills (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 3 AND 160),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 2000),
  category text NOT NULL,
  rate numeric(12,2) NOT NULL CHECK (rate > 0.00),
  zone text NOT NULL DEFAULT 'School Hostel',
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_skills_provider ON public.skills(provider_id);

-- ----------------------------------------------------------------------------
-- 5. ORDERS & SKILL BOOKINGS TABLES
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_number text NOT NULL UNIQUE,
  buyer_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  seller_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
  quantity integer NOT NULL CHECK (quantity >= 1),
  unit_price numeric(12,2) NOT NULL CHECK (unit_price > 0.00),
  total_amount numeric(12,2) NOT NULL CHECK (total_amount > 0.00),
  platform_fee numeric(12,2) NOT NULL DEFAULT 0.00 CHECK (platform_fee >= 0.00),
  seller_payout numeric(12,2) NOT NULL DEFAULT 0.00 CHECK (seller_payout >= 0.00),
  delivery_location text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'paid' CHECK (
    status IN ('paid', 'preparing', 'shipped', 'delivered_by_vendor', 'completed', 'disputed', 'refunded')
  ),
  dispute_reason text,
  dispute_evidence_urls text[] NOT NULL DEFAULT '{}'::text[],
  resolved_by uuid REFERENCES public.profiles(id),
  resolution_note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT orders_no_self_buy_chk CHECK (buyer_id <> seller_id)
);

CREATE INDEX IF NOT EXISTS idx_orders_buyer ON public.orders(buyer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_seller ON public.orders(seller_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_status ON public.orders(status);

CREATE TABLE IF NOT EXISTS public.skill_bookings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  skill_id uuid NOT NULL REFERENCES public.skills(id) ON DELETE RESTRICT,
  buyer_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  provider_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  booking_date date NOT NULL,
  time_slot text NOT NULL CHECK (char_length(btrim(time_slot)) BETWEEN 3 AND 40),
  total_amount numeric(12,2) NOT NULL CHECK (total_amount > 0.00),
  platform_fee numeric(12,2) NOT NULL DEFAULT 0.00,
  provider_payout numeric(12,2) NOT NULL DEFAULT 0.00,
  status text NOT NULL DEFAULT 'paid' CHECK (status IN ('paid', 'in_progress', 'completed', 'disputed', 'refunded')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT skill_bookings_no_self_chk CHECK (buyer_id <> provider_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_skill_bookings_active_slot
  ON public.skill_bookings(provider_id, booking_date, time_slot)
  WHERE status IN ('paid', 'in_progress');

-- ----------------------------------------------------------------------------
-- 6. PAID ADVERTISEMENTS TABLE
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  advertiser_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 3 AND 140),
  caption text NOT NULL DEFAULT '' CHECK (char_length(caption) <= 1000),
  media_type text NOT NULL CHECK (media_type IN ('image', 'video')),
  media_url text NOT NULL CHECK (media_url ~ '^https://(res\.)?cloudinary\.com/'),
  target_link text NOT NULL DEFAULT '',
  duration_days integer NOT NULL CHECK (duration_days BETWEEN 1 AND 30),
  amount_paid numeric(12,2) NOT NULL CHECK (amount_paid > 0.00),
  status text NOT NULL DEFAULT 'pending_approval' CHECK (
    status IN ('pending_approval', 'approved', 'rejected', 'expired')
  ),
  rejection_reason text,
  reviewed_by uuid REFERENCES public.profiles(id),
  starts_at timestamptz,
  ends_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ads_status_window ON public.ads(status, starts_at, ends_at);
CREATE INDEX IF NOT EXISTS idx_ads_advertiser ON public.ads(advertiser_id, created_at DESC);

-- ----------------------------------------------------------------------------
-- 7. CAMPUS SOCIAL VIDEOS, LIKES, COMMENTS, SCHOOL NEWS & NOTIFICATIONS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.videos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  uploader_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 3 AND 160),
  caption text NOT NULL DEFAULT '' CHECK (char_length(caption) <= 1000),
  video_url text NOT NULL CHECK (video_url ~ '^https://(res\.)?cloudinary\.com/'),
  thumbnail_url text,
  like_count integer NOT NULL DEFAULT 0 CHECK (like_count >= 0),
  share_count integer NOT NULL DEFAULT 0 CHECK (share_count >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_videos_created ON public.videos(created_at DESC);

CREATE TABLE IF NOT EXISTS public.video_likes (
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  video_id uuid NOT NULL REFERENCES public.videos(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, video_id)
);

CREATE OR REPLACE FUNCTION public.sync_video_like_count()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    UPDATE public.videos SET like_count = like_count + 1 WHERE id = NEW.video_id;
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    UPDATE public.videos SET like_count = GREATEST(0, like_count - 1) WHERE id = OLD.video_id;
    RETURN OLD;
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_video_likes_sync ON public.video_likes;
CREATE TRIGGER trg_video_likes_sync
  AFTER INSERT OR DELETE ON public.video_likes
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_video_like_count();

CREATE TABLE IF NOT EXISTS public.video_comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  video_id uuid NOT NULL REFERENCES public.videos(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  content text NOT NULL CHECK (char_length(btrim(content)) BETWEEN 1 AND 500),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_video_comments_video ON public.video_comments(video_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.school_news (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  author_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  headline text NOT NULL CHECK (char_length(btrim(headline)) BETWEEN 3 AND 200),
  body text NOT NULL CHECK (char_length(btrim(body)) >= 10),
  category text NOT NULL DEFAULT 'Announcement',
  video_url text CHECK (video_url IS NULL OR video_url ~ '^https://(res\.)?cloudinary\.com/'),
  is_pinned boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_school_news_pinned_created ON public.school_news(is_pinned DESC, created_at DESC);

CREATE TABLE IF NOT EXISTS public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('order', 'skill_booking', 'comment', 'ad', 'news', 'dispute', 'wallet')),
  title text NOT NULL,
  message text NOT NULL,
  reference_id text,
  is_read boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_notifications_user_unread ON public.notifications(user_id, is_read, created_at DESC);

-- ----------------------------------------------------------------------------
-- 8. COLUMN-LEVEL SECURITY & BASE TABLE GRANTS (ZERO-TRUST HARDENING)
-- ----------------------------------------------------------------------------
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated;

-- Public profiles view for Guest & Student UI (exposes ONLY public display fields)
CREATE OR REPLACE VIEW public.public_profiles
WITH (security_invoker = false) AS
SELECT id, full_name, avatar_url, avatar_public_id
FROM public.profiles
WHERE NOT is_banned;

GRANT SELECT ON public.public_profiles TO anon, authenticated;

-- Profiles: anon can read only public display columns; authenticated cannot touch balance/role/ban
GRANT SELECT (id, full_name, avatar_url, avatar_public_id) ON public.profiles TO anon;
GRANT SELECT ON public.profiles TO authenticated;
GRANT UPDATE (full_name, avatar_url, avatar_public_id, updated_at) ON public.profiles TO authenticated;
REVOKE UPDATE (wallet_balance, role, is_banned, email) ON public.profiles FROM authenticated, anon;

-- Platform Revenue Wallet: completely inaccessible to anon/students/school_admin directly
GRANT SELECT ON public.platform_revenue_wallet TO authenticated;

-- Wallet Transactions: strictly read-only for owner/super_admin (writes only via SECURITY DEFINER RPC)
GRANT SELECT ON public.wallet_transactions TO authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.wallet_transactions FROM authenticated, anon;

-- Products & Flash Drops
GRANT SELECT ON public.products TO anon;
GRANT SELECT ON public.flash_drops TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.products TO authenticated;

-- Skills & Skill Bookings
GRANT SELECT ON public.skills TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.skills TO authenticated;
GRANT SELECT ON public.skill_bookings TO authenticated;

-- Orders (all writes exclusively via SECURITY DEFINER RPCs)
GRANT SELECT ON public.orders TO authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.orders FROM authenticated, anon;

-- Ads (submissions/reviews exclusively via SECURITY DEFINER RPCs)
GRANT SELECT ON public.ads TO anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.ads FROM authenticated, anon;

-- Videos, Likes & Comments (lock down server-maintained counters on videos)
GRANT SELECT ON public.videos TO anon;
GRANT SELECT, INSERT, DELETE ON public.videos TO authenticated;
GRANT UPDATE (title, caption, thumbnail_url) ON public.videos TO authenticated;
REVOKE UPDATE (like_count, share_count, uploader_id) ON public.videos FROM authenticated, anon;

GRANT SELECT ON public.video_likes TO anon;
GRANT SELECT, INSERT, DELETE ON public.video_likes TO authenticated;

GRANT SELECT ON public.video_comments TO anon;
GRANT SELECT, INSERT, DELETE ON public.video_comments TO authenticated;

-- School News
GRANT SELECT ON public.school_news TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.school_news TO authenticated;

-- Notifications (authenticated users can only mark is_read)
GRANT SELECT ON public.notifications TO authenticated;
GRANT UPDATE (is_read) ON public.notifications TO authenticated;
REVOKE INSERT, DELETE ON public.notifications FROM authenticated, anon;

-- ----------------------------------------------------------------------------
-- 9. ENABLE ROW LEVEL SECURITY (RLS) & POLICIES ON ALL TABLES
-- ----------------------------------------------------------------------------
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_revenue_wallet ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wallet_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.skills ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.skill_bookings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.videos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.video_likes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.video_comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.school_news ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

-- PROFILES RLS
DROP POLICY IF EXISTS profiles_anon_select ON public.profiles;
CREATE POLICY profiles_anon_select ON public.profiles
  FOR SELECT TO anon
  USING (NOT is_banned);

DROP POLICY IF EXISTS profiles_auth_select ON public.profiles;
CREATE POLICY profiles_auth_select ON public.profiles
  FOR SELECT TO authenticated
  USING (
    auth.uid() = id
    OR public.get_user_role(auth.uid()) = 'super_admin'
    OR NOT is_banned
  );

DROP POLICY IF EXISTS profiles_self_update ON public.profiles;
CREATE POLICY profiles_self_update ON public.profiles
  FOR UPDATE TO authenticated
  USING (auth.uid() = id AND NOT is_banned)
  WITH CHECK (
    auth.uid() = id
    AND NOT is_banned
    AND (avatar_url IS NULL OR avatar_url ~ '^https://(res\.)?cloudinary\.com/')
  );

-- PLATFORM REVENUE WALLET RLS (SupaAdmin ONLY)
DROP POLICY IF EXISTS platform_wallet_super_admin_select ON public.platform_revenue_wallet;
CREATE POLICY platform_wallet_super_admin_select ON public.platform_revenue_wallet
  FOR SELECT TO authenticated
  USING (public.get_user_role(auth.uid()) = 'super_admin');

-- WALLET TRANSACTIONS RLS
DROP POLICY IF EXISTS wallet_tx_select_own ON public.wallet_transactions;
CREATE POLICY wallet_tx_select_own ON public.wallet_transactions
  FOR SELECT TO authenticated
  USING (
    auth.uid() = user_id
    OR public.get_user_role(auth.uid()) = 'super_admin'
  );

-- PRODUCTS RLS
DROP POLICY IF EXISTS products_anon_select_active ON public.products;
CREATE POLICY products_anon_select_active ON public.products
  FOR SELECT TO anon
  USING (
    is_active = true
    AND (NOT is_flash_drop OR expires_at > now())
  );

DROP POLICY IF EXISTS products_auth_select ON public.products;
CREATE POLICY products_auth_select ON public.products
  FOR SELECT TO authenticated
  USING (
    (is_active = true AND (NOT is_flash_drop OR expires_at > now()))
    OR auth.uid() = seller_id
    OR public.get_user_role(auth.uid()) IN ('school_admin', 'super_admin')
  );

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
    auth.uid() = seller_id
    OR public.get_user_role(auth.uid()) = 'super_admin'
  );

-- SKILLS RLS
DROP POLICY IF EXISTS skills_public_select ON public.skills;
CREATE POLICY skills_public_select ON public.skills
  FOR SELECT TO anon, authenticated
  USING (is_active = true OR auth.uid() = provider_id);

DROP POLICY IF EXISTS skills_auth_insert ON public.skills;
CREATE POLICY skills_auth_insert ON public.skills
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = provider_id AND public.is_user_active(auth.uid()));

DROP POLICY IF EXISTS skills_owner_update ON public.skills;
CREATE POLICY skills_owner_update ON public.skills
  FOR UPDATE TO authenticated
  USING (auth.uid() = provider_id AND public.is_user_active(auth.uid()))
  WITH CHECK (auth.uid() = provider_id AND public.is_user_active(auth.uid()));

DROP POLICY IF EXISTS skills_owner_delete ON public.skills;
CREATE POLICY skills_owner_delete ON public.skills
  FOR DELETE TO authenticated
  USING (auth.uid() = provider_id OR public.get_user_role(auth.uid()) = 'super_admin');

-- ORDERS RLS (Split Orders: Buyer Purchases vs. Incoming Vendor Orders + Admins)
DROP POLICY IF EXISTS orders_split_select ON public.orders;
CREATE POLICY orders_split_select ON public.orders
  FOR SELECT TO authenticated
  USING (
    auth.uid() = buyer_id
    OR auth.uid() = seller_id
    OR public.get_user_role(auth.uid()) IN ('school_admin', 'super_admin')
  );

-- SKILL BOOKINGS RLS
DROP POLICY IF EXISTS skill_bookings_split_select ON public.skill_bookings;
CREATE POLICY skill_bookings_split_select ON public.skill_bookings
  FOR SELECT TO authenticated
  USING (
    auth.uid() = buyer_id
    OR auth.uid() = provider_id
    OR public.get_user_role(auth.uid()) IN ('school_admin', 'super_admin')
  );

-- ADS RLS (Anon sees ONLY approved & active window ads)
DROP POLICY IF EXISTS ads_anon_select_approved ON public.ads;
CREATE POLICY ads_anon_select_approved ON public.ads
  FOR SELECT TO anon
  USING (
    status = 'approved'
    AND starts_at IS NOT NULL
    AND ends_at IS NOT NULL
    AND now() BETWEEN starts_at AND ends_at
  );

DROP POLICY IF EXISTS ads_auth_select ON public.ads;
CREATE POLICY ads_auth_select ON public.ads
  FOR SELECT TO authenticated
  USING (
    (status = 'approved' AND starts_at IS NOT NULL AND ends_at IS NOT NULL AND now() BETWEEN starts_at AND ends_at)
    OR auth.uid() = advertiser_id
    OR public.get_user_role(auth.uid()) = 'super_admin'
  );

-- VIDEOS, LIKES, COMMENTS RLS
DROP POLICY IF EXISTS videos_public_select ON public.videos;
CREATE POLICY videos_public_select ON public.videos
  FOR SELECT TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS videos_auth_insert ON public.videos;
CREATE POLICY videos_auth_insert ON public.videos
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = uploader_id AND public.is_user_active(auth.uid()));

DROP POLICY IF EXISTS videos_owner_update ON public.videos;
CREATE POLICY videos_owner_update ON public.videos
  FOR UPDATE TO authenticated
  USING (auth.uid() = uploader_id AND public.is_user_active(auth.uid()))
  WITH CHECK (auth.uid() = uploader_id AND public.is_user_active(auth.uid()));

DROP POLICY IF EXISTS videos_owner_or_admin_delete ON public.videos;
CREATE POLICY videos_owner_or_admin_delete ON public.videos
  FOR DELETE TO authenticated
  USING (
    auth.uid() = uploader_id
    OR public.get_user_role(auth.uid()) IN ('school_admin', 'super_admin')
  );

DROP POLICY IF EXISTS video_likes_public_select ON public.video_likes;
CREATE POLICY video_likes_public_select ON public.video_likes
  FOR SELECT TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS video_likes_auth_insert ON public.video_likes;
CREATE POLICY video_likes_auth_insert ON public.video_likes
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id AND public.is_user_active(auth.uid()));

DROP POLICY IF EXISTS video_likes_auth_delete ON public.video_likes;
CREATE POLICY video_likes_auth_delete ON public.video_likes
  FOR DELETE TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS video_comments_public_select ON public.video_comments;
CREATE POLICY video_comments_public_select ON public.video_comments
  FOR SELECT TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS video_comments_auth_insert ON public.video_comments;
CREATE POLICY video_comments_auth_insert ON public.video_comments
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id AND public.is_user_active(auth.uid()));

DROP POLICY IF EXISTS video_comments_delete_authorized ON public.video_comments;
CREATE POLICY video_comments_delete_authorized ON public.video_comments
  FOR DELETE TO authenticated
  USING (
    auth.uid() = user_id
    OR EXISTS (
      SELECT 1 FROM public.videos v
      WHERE v.id = video_comments.video_id AND v.uploader_id = auth.uid()
    )
    OR public.get_user_role(auth.uid()) IN ('school_admin', 'super_admin')
  );

-- SCHOOL NEWS RLS (Public Read, School Admin / SupaAdmin Write)
DROP POLICY IF EXISTS school_news_public_select ON public.school_news;
CREATE POLICY school_news_public_select ON public.school_news
  FOR SELECT TO anon, authenticated
  USING (true);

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

-- NOTIFICATIONS RLS
DROP POLICY IF EXISTS notifications_own_select ON public.notifications;
CREATE POLICY notifications_own_select ON public.notifications
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS notifications_own_mark_read ON public.notifications;
CREATE POLICY notifications_own_mark_read ON public.notifications
  FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);
