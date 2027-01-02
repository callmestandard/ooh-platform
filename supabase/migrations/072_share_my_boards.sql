-- ═══════════════════════════════════════════════════════════════════
-- OOH Platform — media owners share their boards under their own brand
-- Run in Supabase SQL Editor (Dashboard → SQL Editor → New query)
-- Requires 035, 063, 071. Safe to re-run. Adds only; nothing is deleted.
--
--   • owner_brands: name, logo, colour and contact shown on an owner's
--     shared page and PDF. One row per owner key (same key as 063/071), so
--     it also works for owners without a login.
--   • owner_inventory_links: the links. "all" and "city" links follow the
--     owner's boards as they change; "boards" links hold a fixed list.
--   • owner_inventory_requests: what buyers send from a link.
--   • owner_inventory_boards / owner_inventory_prices / inventory_link_opened:
--     used by the server only.
--
-- Browsers can't read or write any of this directly: everything goes through
-- /api/inventory, which checks who is asking.
--
-- Rollback: see the end of the file.
-- ═══════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS public.owner_brands (
  owner_key  TEXT PRIMARY KEY CHECK (length(owner_key) BETWEEN 1 AND 220),
  name       TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  logo_url   TEXT CHECK (logo_url IS NULL OR logo_url LIKE 'https://%/storage/v1/object/public/agency-logos/owners/%'),
  color      TEXT NOT NULL DEFAULT '#1B4F8A' CHECK (color ~ '^#[0-9A-Fa-f]{6}$'),
  phone      TEXT CHECK (length(phone) <= 40),
  email      TEXT CHECK (length(email) <= 160),
  website    TEXT CHECK (length(website) <= 200),
  updated_by UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.owner_inventory_links (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  token          TEXT NOT NULL UNIQUE DEFAULT encode(extensions.gen_random_bytes(16), 'hex'),
  owner_key      TEXT NOT NULL CHECK (length(owner_key) BETWEEN 1 AND 220),
  title          TEXT CHECK (length(title) <= 120),
  scope          TEXT NOT NULL CHECK (scope IN ('all', 'city', 'boards')),
  city           TEXT,
  board_ids      UUID[],
  show_prices    BOOLEAN NOT NULL DEFAULT false,
  -- Made by our team, not the owner: prices also need the owner's "yes" (071).
  by_admin       BOOLEAN NOT NULL DEFAULT false,
  created_by     UUID,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  revoked_at     TIMESTAMPTZ,
  open_count     INTEGER NOT NULL DEFAULT 0,
  last_opened_at TIMESTAMPTZ,
  CHECK (scope <> 'city' OR city IS NOT NULL),
  CHECK (scope <> 'boards' OR COALESCE(cardinality(board_ids), 0) BETWEEN 1 AND 500)
);
CREATE INDEX IF NOT EXISTS owner_inventory_links_owner_idx ON public.owner_inventory_links (owner_key, created_at DESC);

CREATE TABLE IF NOT EXISTS public.owner_inventory_requests (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  link_id    UUID NOT NULL REFERENCES public.owner_inventory_links(id) ON DELETE CASCADE,
  owner_key  TEXT NOT NULL,
  board_id   UUID REFERENCES public.boards(id) ON DELETE SET NULL,
  board_name TEXT,
  name       TEXT NOT NULL,
  company    TEXT,
  contact    TEXT NOT NULL,
  message    TEXT,
  status     TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'handled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS owner_inventory_requests_owner_idx ON public.owner_inventory_requests (owner_key, created_at DESC);
CREATE INDEX IF NOT EXISTS owner_inventory_requests_link_idx ON public.owner_inventory_requests (link_id);

DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['owner_brands', 'owner_inventory_links', 'owner_inventory_requests'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', t);
    EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
  END LOOP;
END $$;

-- An owner's boards that can be shared; none for suspended or rejected owners.
CREATE OR REPLACE FUNCTION public.owner_inventory_boards(p_owner_key TEXT)
RETURNS SETOF UUID LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT b.id FROM public.boards b
   WHERE b.status <> 'decommissioned' AND public.board_owner_key(b.id) = p_owner_key
     AND NOT EXISTS (SELECT 1 FROM public.media_owners m
                      WHERE (m.owner_key = p_owner_key OR m.account_id::text = p_owner_key) AND m.status IN ('suspended', 'rejected'));
$$;

-- Same price as board_public_prices (071), without asking whether the owner
-- shows prices to everyone. The server calls it only when a link shows prices.
CREATE OR REPLACE FUNCTION public.owner_inventory_prices(p_board_ids UUID[])
RETURNS TABLE (board_id UUID, monthly NUMERIC)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT i.id, x.monthly FROM unnest(p_board_ids) AS i(id)
   CROSS JOIN LATERAL (
     SELECT r.monthly FROM (
       SELECT gross_monthly_rate AS monthly, updated_at FROM public.board_rates WHERE board_rates.board_id = i.id
       UNION ALL
       SELECT rate_monthly, updated_at FROM public.board_owner_rates WHERE board_owner_rates.board_id = i.id
     ) r WHERE r.monthly > 0 ORDER BY r.updated_at DESC LIMIT 1
   ) x;
$$;

CREATE OR REPLACE FUNCTION public.inventory_link_opened(p_token TEXT)
RETURNS VOID LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE public.owner_inventory_links SET open_count = open_count + 1, last_opened_at = NOW()
   WHERE token = p_token AND revoked_at IS NULL;
$$;

-- 071, plus the shared links, their requests and the brand (the kept owner's brand wins).
CREATE OR REPLACE FUNCTION public.admin_merge_media_owners(p_keep UUID, p_drop UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE k public.media_owners%ROWTYPE; d public.media_owners%ROWTYPE;
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'admins only' USING ERRCODE = '42501'; END IF;
  IF p_keep = p_drop THEN RAISE EXCEPTION 'Pick two different owners' USING ERRCODE = '22023'; END IF;
  SELECT * INTO k FROM public.media_owners WHERE id = p_keep FOR UPDATE;
  SELECT * INTO d FROM public.media_owners WHERE id = p_drop FOR UPDATE;
  IF k.id IS NULL OR d.id IS NULL THEN RAISE EXCEPTION 'Owner not found' USING ERRCODE = '22023'; END IF;

  UPDATE public.boards SET media_owner_id = k.id WHERE media_owner_id = d.id;
  UPDATE public.board_owner_names n SET owner_name = k.name FROM public.boards b WHERE b.id = n.board_id AND b.media_owner_id = k.id;
  UPDATE public.owner_sales_contacts SET owner_key = k.owner_key WHERE owner_key = d.owner_key;
  UPDATE public.owner_link_replies   SET owner_key = k.owner_key WHERE owner_key = d.owner_key;
  UPDATE public.owner_board_edits    SET owner_key = k.owner_key WHERE owner_key = d.owner_key;
  UPDATE public.owner_events         SET owner_key = k.owner_key WHERE owner_key = d.owner_key;
  UPDATE public.board_owner_rates    SET owner_key = k.owner_key WHERE owner_key = d.owner_key;
  IF EXISTS (SELECT 1 FROM public.owner_price_choices WHERE owner_key IN (k.owner_key, d.owner_key) AND NOT show_prices) THEN
    INSERT INTO public.owner_price_choices (owner_key, show_prices, updated_by) VALUES (k.owner_key, false, auth.uid())
    ON CONFLICT (owner_key) DO UPDATE SET show_prices = false, updated_by = auth.uid(), updated_at = NOW();
  ELSIF NOT EXISTS (SELECT 1 FROM public.owner_price_choices WHERE owner_key = d.owner_key) THEN
    DELETE FROM public.owner_price_choices WHERE owner_key = k.owner_key;   -- the other owner was never asked
  END IF;
  DELETE FROM public.owner_price_choices WHERE owner_key = d.owner_key;
  UPDATE public.owner_inventory_links    SET owner_key = k.owner_key WHERE owner_key = d.owner_key;
  UPDATE public.owner_inventory_requests SET owner_key = k.owner_key WHERE owner_key = d.owner_key;
  IF EXISTS (SELECT 1 FROM public.owner_brands WHERE owner_key = k.owner_key) THEN
    DELETE FROM public.owner_brands WHERE owner_key = d.owner_key;
  ELSE
    UPDATE public.owner_brands SET owner_key = k.owner_key WHERE owner_key = d.owner_key;
  END IF;
  IF EXISTS (SELECT 1 FROM public.owner_links WHERE owner_key = k.owner_key) THEN
    UPDATE public.owner_links SET revoked_at = COALESCE(revoked_at, NOW()) WHERE owner_key = d.owner_key;
    DELETE FROM public.owner_links WHERE owner_key = d.owner_key;
  ELSE
    UPDATE public.owner_links SET owner_key = k.owner_key, owner_name = k.name WHERE owner_key = d.owner_key;
  END IF;
  UPDATE public.media_owners SET
    legal_name = COALESCE(k.legal_name, d.legal_name), rc_number = COALESCE(k.rc_number, d.rc_number),
    address = COALESCE(k.address, d.address), website = COALESCE(k.website, d.website),
    account_id = COALESCE(k.account_id, d.account_id),
    notes = NULLIF(concat_ws(E'\n', k.notes, d.notes), ''), updated_at = NOW()
   WHERE id = k.id;
  DELETE FROM public.media_owners WHERE id = d.id;
  PERFORM public.owner_event(k.owner_key, 'status', NULL, jsonb_build_object('merged', d.name));
END;
$$;

DO $$
DECLARE f TEXT;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.owner_inventory_boards(TEXT)', 'public.owner_inventory_prices(UUID[])', 'public.inventory_link_opened(TEXT)'
  ] LOOP
    EXECUTE 'REVOKE ALL ON FUNCTION ' || f || ' FROM PUBLIC, anon, authenticated';
    EXECUTE 'GRANT EXECUTE ON FUNCTION ' || f || ' TO service_role';
  END LOOP;
  EXECUTE 'REVOKE ALL ON FUNCTION public.admin_merge_media_owners(UUID, UUID) FROM PUBLIC, anon';
  EXECUTE 'GRANT EXECUTE ON FUNCTION public.admin_merge_media_owners(UUID, UUID) TO authenticated';
END $$;

NOTIFY pgrst, 'reload schema';

-- ═══════════════════════════════════════════════════════════════════
-- Rollback (run by hand if needed; every shared link stops working):
--   Re-run the admin_merge_media_owners function from 071, then:
--   DROP FUNCTION public.owner_inventory_boards(TEXT), public.owner_inventory_prices(UUID[]),
--     public.inventory_link_opened(TEXT);
--   DROP TABLE public.owner_inventory_requests, public.owner_inventory_links, public.owner_brands;
-- ═══════════════════════════════════════════════════════════════════
