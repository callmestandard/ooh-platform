-- 068: a record of every board import (owner or admin).
-- 1. import_batches: who imported, for which owner, from which file, how many
--    rows were added / updated / not saved, and why each failed row failed.
--    Owners can download the failed rows later and retry them.
-- 2. boards.import_batch_id: which import created a board, so an import can be
--    reviewed or rolled back (admin only) without touching other boards.
-- Only the server (service role, /api/import-boards) writes these rows; owners
-- and their team may read their own company's history, admins read all.
-- Adds a table and one nullable column; no existing data changes.

CREATE TABLE IF NOT EXISTS public.import_batches (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id      UUID REFERENCES public.profiles(id) ON DELETE SET NULL,  -- owner company; null = owner without an account (admin import)
  owner_name    TEXT,                                                    -- admin import for an owner without an account
  created_by    UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  by_admin      BOOLEAN NOT NULL DEFAULT FALSE,
  source        TEXT,                                                    -- admin's note, e.g. "Sule Outdoor deck, Oct 2026"
  file_name     TEXT,
  file_kind     TEXT,                                                    -- spreadsheet | deck | form
  status        TEXT NOT NULL DEFAULT 'in_progress',
  total_rows    INTEGER NOT NULL DEFAULT 0,
  inserted      INTEGER NOT NULL DEFAULT 0,
  updated       INTEGER NOT NULL DEFAULT 0,
  failed        INTEGER NOT NULL DEFAULT 0,
  failed_rows   JSONB NOT NULL DEFAULT '[]'::jsonb,                      -- [{row_no, name, city, reason}], capped by the server
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at   TIMESTAMPTZ,
  rolled_back_at TIMESTAMPTZ,
  rolled_back_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  CONSTRAINT import_batches_status_check CHECK (status IN ('in_progress', 'completed', 'partial', 'failed', 'cancelled', 'rolled_back')),
  CONSTRAINT import_batches_kind_check   CHECK (file_kind IS NULL OR file_kind IN ('spreadsheet', 'deck', 'form')),
  CONSTRAINT import_batches_counts_check CHECK (total_rows >= 0 AND inserted >= 0 AND updated >= 0 AND failed >= 0),
  CONSTRAINT import_batches_text_len     CHECK (length(coalesce(source, '')) <= 200 AND length(coalesce(file_name, '')) <= 255 AND length(coalesce(owner_name, '')) <= 200)
);

CREATE INDEX IF NOT EXISTS import_batches_owner_idx   ON public.import_batches (owner_id, created_at DESC);
CREATE INDEX IF NOT EXISTS import_batches_creator_idx ON public.import_batches (created_by, created_at DESC);

ALTER TABLE public.boards ADD COLUMN IF NOT EXISTS import_batch_id UUID REFERENCES public.import_batches(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS boards_import_batch_idx ON public.boards (import_batch_id) WHERE import_batch_id IS NOT NULL;
-- Not granted to anon or authenticated: board columns are granted one by one
-- (060), and which import created a board is internal.

ALTER TABLE public.import_batches ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS import_batches_select ON public.import_batches;
CREATE POLICY import_batches_select ON public.import_batches FOR SELECT TO authenticated USING (
  created_by = (SELECT auth.uid())
  OR (owner_id IS NOT NULL AND owner_id = (SELECT public.owner_company_of((SELECT auth.uid())))
      AND public.is_owner_admin(owner_id, (SELECT auth.uid())))
  OR (SELECT public.is_admin())
);
-- No insert/update/delete policies: only the service role writes.

REVOKE ALL ON public.import_batches FROM anon;
GRANT SELECT ON public.import_batches TO authenticated;
