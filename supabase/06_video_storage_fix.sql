-- ============================================================================
-- Gozie Poly Connect — 06_video_storage_fix.sql
-- Allows Supabase Storage (`campus-media`) HTTPS URLs alongside Cloudinary
-- across videos, school_news, ads, and profiles, and configures 50MB bucket.
-- Safe to run multiple times (idempotent) in Supabase SQL Editor.
-- ============================================================================

-- 1. Update public.videos.video_url CHECK constraint (was Cloudinary-only)
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.videos'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%video_url%'
  LOOP
    EXECUTE format('ALTER TABLE public.videos DROP CONSTRAINT IF EXISTS %I', r.conname);
  END LOOP;
END;
$$;

ALTER TABLE public.videos
  ADD CONSTRAINT videos_video_url_check
  CHECK (
    video_url ~ '^https://(res\.)?cloudinary\.com/'
    OR video_url ~ '^https://[a-z0-9-]+\.supabase\.co/storage/v1/object/public/'
  );

-- 2. Update public.school_news.video_url CHECK constraint
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.school_news'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%video_url%'
  LOOP
    EXECUTE format('ALTER TABLE public.school_news DROP CONSTRAINT IF EXISTS %I', r.conname);
  END LOOP;
END;
$$;

ALTER TABLE public.school_news
  ADD CONSTRAINT school_news_video_url_check
  CHECK (
    video_url IS NULL
    OR video_url ~ '^https://(res\.)?cloudinary\.com/'
    OR video_url ~ '^https://[a-z0-9-]+\.supabase\.co/storage/v1/object/public/'
  );

-- 3. Update public.ads.media_url CHECK constraint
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
    media_url ~ '^https://(res\.)?cloudinary\.com/'
    OR media_url ~ '^https://[a-z0-9-]+\.supabase\.co/storage/v1/object/public/'
  );

-- 4. Update public.profiles.avatar_url CHECK constraint & RLS WITH CHECK policy
ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_avatar_cloudinary_chk;
ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_avatar_cloudinary_chk
  CHECK (
    avatar_url IS NULL
    OR avatar_url ~ '^https://(res\.)?cloudinary\.com/'
    OR avatar_url ~ '^https://[a-z0-9-]+\.supabase\.co/storage/v1/object/public/'
  );

DROP POLICY IF EXISTS profiles_self_update ON public.profiles;
CREATE POLICY profiles_self_update ON public.profiles
  FOR UPDATE TO authenticated
  USING (auth.uid() = id AND NOT is_banned)
  WITH CHECK (
    auth.uid() = id
    AND NOT is_banned
    AND (
      avatar_url IS NULL
      OR avatar_url ~ '^https://(res\.)?cloudinary\.com/'
      OR avatar_url ~ '^https://[a-z0-9-]+\.supabase\.co/storage/v1/object/public/'
    )
  );

-- 5. Ensure campus-media bucket is public and supports up to 50MB videos
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'campus-media',
  'campus-media',
  true,
  52428800,
  ARRAY[
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/gif',
    'video/mp4',
    'video/quicktime',
    'video/webm',
    'video/x-m4v',
    'video/3gpp'
  ]
)
ON CONFLICT (id) DO UPDATE SET
  public = true,
  file_size_limit = 52428800,
  allowed_mime_types = EXCLUDED.allowed_mime_types;
