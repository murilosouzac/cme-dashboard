-- Versioned, non-destructive schema and least-privilege access for CME history.
-- Existing cme_events rows are preserved. Apply only after donki-sync is deployed
-- and its scheduled workflow has been verified, because browser-side writes are
-- intentionally removed and only the service-role Edge Function may write.

CREATE TABLE IF NOT EXISTS public.cme_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  activity_id text NOT NULL UNIQUE,
  start_time timestamptz NOT NULL,
  source_location text,
  active_region_num integer,
  link text,
  note text,
  catalog text,
  speed numeric,
  half_angle numeric,
  cme_type text,
  fetched_at timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_cme_events_start_time
  ON public.cme_events (start_time DESC);

ALTER TABLE public.cme_events ENABLE ROW LEVEL SECURITY;

-- Remove the audited policies that granted anonymous users broad write access.
DROP POLICY IF EXISTS "Allow anon all" ON public.cme_events;
DROP POLICY IF EXISTS "Allow anon read" ON public.cme_events;
DROP POLICY IF EXISTS "anon_insert" ON public.cme_events;
DROP POLICY IF EXISTS "anon_select" ON public.cme_events;
DROP POLICY IF EXISTS "cme_events_public_read" ON public.cme_events;

-- The dashboard reads public scientific event data. Writes are server-only.
CREATE POLICY cme_events_public_read
  ON public.cme_events
  FOR SELECT
  TO anon, authenticated
  USING (true);

-- donki_cache is an internal backend cache. No anon/authenticated policy is
-- needed; the Edge Function uses SUPABASE_SERVICE_ROLE_KEY and RLS is not forced.
ALTER TABLE public.donki_cache ENABLE ROW LEVEL SECURITY;
