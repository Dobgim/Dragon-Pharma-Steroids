-- ============================================================================
-- DRAGON PHARMA — REAL ADMIN AUTHENTICATION (run AFTER supabase_setup.sql)
-- ============================================================================
-- Run this in the Supabase SQL Editor:
--   https://supabase.com/dashboard  ->  your project  ->  SQL Editor  ->  Run
--
-- WHAT THIS DOES
--   * Creates an `admins` allow-list table.
--   * Adds an is_admin() helper that reads the caller's JWT.
--   * Replaces the wide-open "public write" policies with admin-only ones,
--     so the storefront can still read products and place orders, but only a
--     signed-in admin can add/edit/delete anything.
--
-- BEFORE RUNNING: create the admin user first.
--   Dashboard -> Authentication -> Users -> "Add user" -> "Create new user"
--     Email:    info@pepticorepharmalabs.com
--     Password: <pick a strong one, this is now the real admin password>
--     Tick "Auto Confirm User"
-- ----------------------------------------------------------------------------


-- ────────────────────────────────────────────────────────────────────────────
-- 1. ADMIN ALLOW-LIST
-- ────────────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.admins (
  email TEXT PRIMARY KEY,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Add the admin account here. Add more rows for more admins.
INSERT INTO public.admins (email)
VALUES ('info@pepticorepharmalabs.com')
ON CONFLICT (email) DO NOTHING;

ALTER TABLE public.admins ENABLE ROW LEVEL SECURITY;

-- Nobody can read or modify this table from the browser. It is only ever
-- consulted by is_admin(), which runs as SECURITY DEFINER.
DROP POLICY IF EXISTS "admins no client access" ON public.admins;


-- ────────────────────────────────────────────────────────────────────────────
-- 2. is_admin() HELPER
-- ────────────────────────────────────────────────────────────────────────────
-- Returns true only when the request carries a valid logged-in session whose
-- email is in the allow-list. Anonymous visitors always get false.

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.admins a
    WHERE a.email = (SELECT auth.jwt() ->> 'email')
  );
$$ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public;

GRANT EXECUTE ON FUNCTION public.is_admin() TO anon, authenticated;


-- ────────────────────────────────────────────────────────────────────────────
-- 3. PRODUCTS — public may read, only admins may write
-- ────────────────────────────────────────────────────────────────────────────

DROP POLICY IF EXISTS "Allow public write products" ON public.products;
DROP POLICY IF EXISTS "Allow public read products"  ON public.products;

CREATE POLICY "products public read" ON public.products
  FOR SELECT USING (true);

CREATE POLICY "products admin write" ON public.products
  FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());


-- ────────────────────────────────────────────────────────────────────────────
-- 4. VIDEO REVIEWS — public may read, only admins may write
-- ────────────────────────────────────────────────────────────────────────────

DROP POLICY IF EXISTS "Allow public write video_reviews" ON public.video_reviews;
DROP POLICY IF EXISTS "Allow public read video_reviews"  ON public.video_reviews;

CREATE POLICY "video_reviews public read" ON public.video_reviews
  FOR SELECT USING (true);

CREATE POLICY "video_reviews admin write" ON public.video_reviews
  FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());


-- ────────────────────────────────────────────────────────────────────────────
-- 5. ORDERS — anyone may place one, only admins may read or change them
-- ────────────────────────────────────────────────────────────────────────────
-- The old "public read orders" policy exposed every customer's name, address,
-- phone and order total to anyone with the anon key. That is closed here.

DROP POLICY IF EXISTS "Allow public read orders"  ON public.orders;
DROP POLICY IF EXISTS "Allow public write orders" ON public.orders;

CREATE POLICY "orders public insert" ON public.orders
  FOR INSERT WITH CHECK (true);

CREATE POLICY "orders admin read" ON public.orders
  FOR SELECT TO authenticated USING (public.is_admin());

CREATE POLICY "orders admin update" ON public.orders
  FOR UPDATE TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());

CREATE POLICY "orders admin delete" ON public.orders
  FOR DELETE TO authenticated USING (public.is_admin());


-- ────────────────────────────────────────────────────────────────────────────
-- 6. CONTACT MESSAGES — anyone may submit, only admins may read
-- ────────────────────────────────────────────────────────────────────────────

DROP POLICY IF EXISTS "Allow authenticated read contact_messages" ON public.contact_messages;

CREATE POLICY "contact_messages admin read" ON public.contact_messages
  FOR SELECT TO authenticated USING (public.is_admin());


-- ────────────────────────────────────────────────────────────────────────────
-- 7. STORAGE — public may view images/videos, only admins may upload/delete
-- ────────────────────────────────────────────────────────────────────────────

DROP POLICY IF EXISTS "Storage public read"   ON storage.objects;
DROP POLICY IF EXISTS "Storage public insert" ON storage.objects;
DROP POLICY IF EXISTS "Storage public update" ON storage.objects;
DROP POLICY IF EXISTS "Storage public delete" ON storage.objects;

CREATE POLICY "storage public read" ON storage.objects
  FOR SELECT USING (
    bucket_id IN ('product-images', 'lab-test-images', 'video-reviews')
  );

CREATE POLICY "storage admin insert" ON storage.objects
  FOR INSERT TO authenticated WITH CHECK (
    bucket_id IN ('product-images', 'lab-test-images', 'video-reviews')
    AND public.is_admin()
  );

CREATE POLICY "storage admin update" ON storage.objects
  FOR UPDATE TO authenticated USING (
    bucket_id IN ('product-images', 'lab-test-images', 'video-reviews')
    AND public.is_admin()
  );

CREATE POLICY "storage admin delete" ON storage.objects
  FOR DELETE TO authenticated USING (
    bucket_id IN ('product-images', 'lab-test-images', 'video-reviews')
    AND public.is_admin()
  );


-- ────────────────────────────────────────────────────────────────────────────
-- 8. VERIFY
-- ────────────────────────────────────────────────────────────────────────────
-- Confirm the admin user exists and is in the allow-list:

SELECT u.email,
       u.email_confirmed_at IS NOT NULL AS confirmed,
       (a.email IS NOT NULL)            AS is_admin
FROM auth.users u
LEFT JOIN public.admins a ON a.email = u.email
WHERE u.email = 'info@pepticorepharmalabs.com';
