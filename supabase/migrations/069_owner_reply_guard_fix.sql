-- 069: restore two owner-side protections on availability_responses.
-- 034's guard stopped an owner from (a) marking their own reply as accepted and
-- (b) changing a reply once the request was closed. 045 rewrote the guard and
-- returned early for the reply's owner, so both checks were lost. Found by
-- scripts/verify-availability-requests-rls.mjs (2026-12-05).
-- Everything else in 045's version is kept as is. Functions that move a request
-- through its stages set app.request_stage = 'on' and are not affected, nor are
-- admins or the service role.

CREATE OR REPLACE FUNCTION public.guard_availability_response()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL OR public.auth_role() = 'admin'
     OR COALESCE(current_setting('app.request_stage', true), '') = 'on' THEN
    RETURN NEW;
  END IF;

  -- The reply's owner (or their team) may edit it, within limits.
  IF public.owner_company_of(auth.uid()) = OLD.owner_id OR OLD.owner_id = auth.uid() THEN
    IF NEW.accepted_booking_id IS DISTINCT FROM OLD.accepted_booking_id THEN
      RAISE EXCEPTION 'only the buyer can accept a reply' USING ERRCODE = '42501';
    END IF;
    IF NOT public.availability_request_is_open(NEW.request_id) THEN
      RAISE EXCEPTION 'this request is closed' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  -- Anyone else (the buyer) may only record which booking a reply became.
  IF NEW.available IS DISTINCT FROM OLD.available OR NEW.quoted_rate IS DISTINCT FROM OLD.quoted_rate
     OR NEW.note IS DISTINCT FROM OLD.note OR NEW.available_from IS DISTINCT FROM OLD.available_from
     OR NEW.available_to IS DISTINCT FROM OLD.available_to OR NEW.conditions IS DISTINCT FROM OLD.conditions
     OR NEW.owner_id IS DISTINCT FROM OLD.owner_id OR NEW.board_id IS DISTINCT FROM OLD.board_id
     OR NEW.request_id IS DISTINCT FROM OLD.request_id OR NEW.answered_by_admin IS DISTINCT FROM OLD.answered_by_admin THEN
    RAISE EXCEPTION 'only the owner can change their reply' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
