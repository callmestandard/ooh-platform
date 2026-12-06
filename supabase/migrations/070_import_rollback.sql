-- 070: undo an import.
-- Rules agreed with the product owner (2026-12-05):
--   1. Only the person who ran the import, or a platform admin, can undo it.
--   2. Within 7 days of the import starting.
--   3. Deletes only boards that import CREATED (boards.import_batch_id, which is
--      stamped on new boards only) and that have not been used since.
--   4. Used boards are kept and listed with the reason.
--   5. Boards the import UPDATED are not touched (their old values were not kept).
-- "Used" = any booking, buyer request or reply, owner price, quotation line,
-- proposal, share link or share-link request, claim, make-good, agent listing
-- or reseller authorisation. Owner-side details (rate card, brand, owner name,
-- intelligence, audience, booked dates, pending edits) go with the board, as
-- they did when it was created. Analytics rows keep their history (SET NULL).
-- A board blocked by any other link is kept too ("linked to other records").
--
-- Called only by /api/import-boards (service role), which deletes the deleted
-- boards' uploaded photos afterwards. Adds one function and two nullable
-- columns; changes no existing data.

-- What an undo did, so the history can show it.
ALTER TABLE public.import_batches ADD COLUMN IF NOT EXISTS rollback_deleted INTEGER;
ALTER TABLE public.import_batches ADD COLUMN IF NOT EXISTS rollback_kept    JSONB;  -- [{id, name, city, reason}]

CREATE OR REPLACE FUNCTION public.rollback_import(p_batch UUID, p_actor UUID)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_batch   public.import_batches%ROWTYPE;
  v_admin   BOOLEAN;
  v_board   RECORD;
  v_reason  TEXT;
  v_deleted INTEGER := 0;
  v_kept    JSONB := '[]'::jsonb;
  v_photos  TEXT[] := '{}';
BEGIN
  IF p_batch IS NULL OR p_actor IS NULL THEN
    RAISE EXCEPTION 'unknown import' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_batch FROM public.import_batches WHERE id = p_batch FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'unknown import' USING ERRCODE = 'P0002';
  END IF;

  SELECT COALESCE(role = 'admin', FALSE) INTO v_admin FROM public.profiles WHERE id = p_actor;
  IF v_batch.created_by <> p_actor AND NOT COALESCE(v_admin, FALSE) THEN
    RAISE EXCEPTION 'only the person who ran this import, or our team, can undo it' USING ERRCODE = '42501';
  END IF;
  IF v_batch.status = 'rolled_back' THEN
    RAISE EXCEPTION 'this import has already been undone' USING ERRCODE = '55000';
  END IF;
  IF v_batch.created_at < NOW() - INTERVAL '7 days' THEN
    RAISE EXCEPTION 'imports can only be undone within 7 days' USING ERRCODE = '55000';
  END IF;
  -- An import still running may be adding boards right now.
  IF v_batch.status = 'in_progress' AND v_batch.created_at > NOW() - INTERVAL '1 hour' THEN
    RAISE EXCEPTION 'this import is still running' USING ERRCODE = '55000';
  END IF;

  FOR v_board IN
    SELECT id, name, city, photo_urls FROM public.boards WHERE import_batch_id = p_batch ORDER BY created_at, id
  LOOP
    v_reason := CASE
      WHEN EXISTS (SELECT 1 FROM public.bookings WHERE board_id = v_board.id) THEN 'it has a booking or campaign'
      WHEN EXISTS (SELECT 1 FROM public.availability_requests WHERE board_id = v_board.id)
        OR EXISTS (SELECT 1 FROM public.availability_responses WHERE board_id = v_board.id)
        OR EXISTS (SELECT 1 FROM public.request_owner_prices WHERE board_id = v_board.id) THEN 'a buyer has asked about it'
      WHEN EXISTS (SELECT 1 FROM public.quotation_lines WHERE board_id = v_board.id)
        OR EXISTS (SELECT 1 FROM public.proposals WHERE v_board.id = ANY (board_ids)) THEN 'it is in a quotation or proposal'
      WHEN EXISTS (SELECT 1 FROM public.board_share_links WHERE v_board.id = ANY (board_ids))
        OR EXISTS (SELECT 1 FROM public.share_link_requests WHERE board_id = v_board.id) THEN 'it is in a shared link'
      WHEN EXISTS (SELECT 1 FROM public.board_claims WHERE board_id = v_board.id) THEN 'someone has claimed it'
      WHEN EXISTS (SELECT 1 FROM public.makegoods WHERE replacement_board_id = v_board.id) THEN 'it is a make-good replacement'
      WHEN EXISTS (SELECT 1 FROM public.listings WHERE board_id = v_board.id)
        OR EXISTS (SELECT 1 FROM public.board_authorizations WHERE board_id = v_board.id) THEN 'an agent lists it'
      ELSE NULL
    END;

    IF v_reason IS NULL THEN
      BEGIN
        DELETE FROM public.boards WHERE id = v_board.id;
        v_deleted := v_deleted + 1;
        v_photos := v_photos || COALESCE(v_board.photo_urls, '{}');
      EXCEPTION
        WHEN foreign_key_violation OR restrict_violation THEN
          v_reason := 'it is linked to other records';
        WHEN OTHERS THEN
          -- e.g. a protective trigger on a linked table: keep the board, carry on
          v_reason := 'it could not be deleted safely';
          RAISE WARNING 'rollback_import: board % kept: %', v_board.id, SQLERRM;
      END;
    END IF;

    IF v_reason IS NOT NULL THEN
      v_kept := v_kept || jsonb_build_object('id', v_board.id, 'name', v_board.name, 'city', v_board.city, 'reason', v_reason);
    END IF;
  END LOOP;

  UPDATE public.import_batches
     SET status = 'rolled_back', rolled_back_at = NOW(), rolled_back_by = p_actor,
         rollback_deleted = v_deleted, rollback_kept = v_kept,
         finished_at = COALESCE(finished_at, NOW())
   WHERE id = p_batch;

  -- Photos the route may delete: those of deleted boards that no remaining board uses.
  SELECT COALESCE(array_agg(DISTINCT u), '{}') INTO v_photos
    FROM unnest(v_photos) u
   WHERE NOT EXISTS (SELECT 1 FROM public.boards b WHERE u = ANY (b.photo_urls));

  RETURN jsonb_build_object('deleted', v_deleted, 'kept', v_kept, 'photos', to_jsonb(v_photos));
END;
$$;

REVOKE ALL ON FUNCTION public.rollback_import(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rollback_import(UUID, UUID) TO service_role;
