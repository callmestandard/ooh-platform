-- ═══════════════════════════════════════════════════════════════════
-- OOH Platform — each media owner decides if buyers see their prices
-- Run in Supabase SQL Editor (Dashboard → SQL Editor → New query)
-- Requires 035, 061, 063. Safe to re-run. Adds only; nothing is deleted.
--
--   • owner_price_choices: one answer per owner (same owner key as owner
--     links and contacts). No row = we have not asked yet, and that means
--     hidden: a price is only ever public after a clear "yes".
--   • board_public_prices(ids): the only way a buyer gets an exact price.
--     Returns nothing for owners who said no or were not asked, for
--     archived boards, and for suspended or rejected owners.
--   • my_price_choice / set_my_price_choice: the owner (or their team
--     admin) reads and changes their own answer.
--   • admin_set_price_choice: our team records what an owner told us.
--   • Merging two owners keeps "yes" only if both said yes.
--
-- An unclaimed owner who later opens an account is asked again: the answer
-- belongs to the owner key, and the account has a new one.
--
-- Rollback: see the end of the file.
-- ═══════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS public.owner_price_choices (
  owner_key   TEXT PRIMARY KEY CHECK (length(owner_key) BETWEEN 1 AND 220),
  show_prices BOOLEAN NOT NULL,
  updated_by  UUID,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE public.owner_price_choices ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS owner_price_choices_admin ON public.owner_price_choices;
CREATE POLICY owner_price_choices_admin ON public.owner_price_choices FOR SELECT USING (public.is_admin());
REVOKE ALL ON public.owner_price_choices FROM anon, authenticated;
GRANT SELECT ON public.owner_price_choices TO authenticated;   -- rows: admins only (policy)

-- The answer also goes in the owner's history.
ALTER TABLE public.owner_events DROP CONSTRAINT IF EXISTS owner_events_event_check;
ALTER TABLE public.owner_events ADD CONSTRAINT owner_events_event_check
  CHECK (event IN ('link_created', 'link_replaced', 'link_revoked', 'link_expiry', 'opened',
                   'availability', 'replied', 'reply_sent', 'reply_dismissed',
                   'correction', 'correction_applied', 'correction_dismissed',
                   'location_report', 'rate', 'reminder_sent', 'reminder_failed', 'status', 'price_choice'));

-- The newest of the owner's rate card (035) and the current rate they sent us (063).
CREATE OR REPLACE FUNCTION public.board_public_prices(p_board_ids UUID[])
RETURNS TABLE (board_id UUID, monthly NUMERIC)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT b.id, x.monthly
    FROM public.boards b
    JOIN public.owner_price_choices c ON c.owner_key = public.board_owner_key(b.id) AND c.show_prices
    CROSS JOIN LATERAL (
      SELECT r.monthly FROM (
        SELECT gross_monthly_rate AS monthly, updated_at FROM public.board_rates WHERE board_rates.board_id = b.id
        UNION ALL
        SELECT rate_monthly, updated_at FROM public.board_owner_rates WHERE board_owner_rates.board_id = b.id
      ) r WHERE r.monthly > 0 ORDER BY r.updated_at DESC LIMIT 1
    ) x
   WHERE b.id = ANY (p_board_ids[1:1000])
     AND b.status <> 'decommissioned'
     AND NOT EXISTS (SELECT 1 FROM public.media_owners m WHERE m.owner_key = c.owner_key AND m.status IN ('suspended', 'rejected'));
$$;

-- {show: true | false | null (not asked), can_change}
CREATE OR REPLACE FUNCTION public.my_price_choice()
RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object(
    'show', (SELECT c.show_prices FROM public.owner_price_choices c WHERE c.owner_key = o.id::text),
    'can_change', public.is_owner_admin(o.id, auth.uid()))
  FROM (SELECT public.owner_company_of(auth.uid()) AS id) o;
$$;

CREATE OR REPLACE FUNCTION public.set_my_price_choice(p_show BOOLEAN)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_owner UUID := public.owner_company_of(auth.uid());
BEGIN
  IF v_owner IS NULL OR NOT public.is_owner_admin(v_owner, auth.uid()) THEN
    RAISE EXCEPTION 'Only the owner can choose who sees their prices' USING ERRCODE = '42501';
  END IF;
  IF p_show IS NULL THEN RAISE EXCEPTION 'Choose yes or no' USING ERRCODE = '22023'; END IF;
  INSERT INTO public.owner_price_choices (owner_key, show_prices, updated_by) VALUES (v_owner::text, p_show, auth.uid())
  ON CONFLICT (owner_key) DO UPDATE SET show_prices = EXCLUDED.show_prices, updated_by = EXCLUDED.updated_by, updated_at = NOW();
  PERFORM public.owner_event(v_owner::text, 'price_choice', NULL, jsonb_build_object('show', p_show, 'by', 'owner'));
END;
$$;

-- p_show NULL = back to "not asked" (hidden).
CREATE OR REPLACE FUNCTION public.admin_set_price_choice(p_owner_key TEXT, p_show BOOLEAN)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'admins only' USING ERRCODE = '42501'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.media_owners WHERE owner_key = p_owner_key)
     AND NOT EXISTS (SELECT 1 FROM public.profiles WHERE id::text = p_owner_key AND role = 'owner') THEN
    RAISE EXCEPTION 'Owner not found' USING ERRCODE = '22023';
  END IF;
  IF p_show IS NULL THEN
    DELETE FROM public.owner_price_choices WHERE owner_key = p_owner_key;
  ELSE
    INSERT INTO public.owner_price_choices (owner_key, show_prices, updated_by) VALUES (p_owner_key, p_show, auth.uid())
    ON CONFLICT (owner_key) DO UPDATE SET show_prices = EXCLUDED.show_prices, updated_by = EXCLUDED.updated_by, updated_at = NOW();
  END IF;
  PERFORM public.owner_event(p_owner_key, 'price_choice', NULL, jsonb_build_object('show', p_show, 'by', 'admin'));
END;
$$;

-- 063, plus the price answer: "no" from either side wins, and "yes" needs both.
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

REVOKE ALL ON FUNCTION public.board_public_prices(UUID[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.board_public_prices(UUID[]) TO anon, authenticated, service_role;
DO $$
DECLARE f TEXT;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.my_price_choice()', 'public.set_my_price_choice(BOOLEAN)',
    'public.admin_set_price_choice(TEXT, BOOLEAN)', 'public.admin_merge_media_owners(UUID, UUID)'
  ] LOOP
    EXECUTE 'REVOKE ALL ON FUNCTION ' || f || ' FROM PUBLIC, anon';
    EXECUTE 'GRANT EXECUTE ON FUNCTION ' || f || ' TO authenticated';
  END LOOP;
END $$;

-- ═══════════════════════════════════════════════════════════════════
-- Rollback (run by hand if needed; every price is hidden again):
--   DROP FUNCTION public.board_public_prices(UUID[]), public.my_price_choice(),
--     public.set_my_price_choice(BOOLEAN), public.admin_set_price_choice(TEXT, BOOLEAN);
--   Re-run the admin_merge_media_owners function from 063, then:
--   DROP TABLE public.owner_price_choices;
-- ═══════════════════════════════════════════════════════════════════
