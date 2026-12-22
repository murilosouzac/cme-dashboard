-- Versioned, non-destructive schema and least-privilege access for CME history.
-- Apply after the earlier donki_cache migration. Existing cme_events rows are
-- preserved. For an existing project, verify server-side sync before applying
-- these access-control changes; for a fresh project, apply this before ingesting.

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

-- Fail before changing ACLs if an existing project does not match the schema
-- consumed by the frontend/functions, lacks cache constraints, has unexpected
-- policies/effective grants, or is missing required conflict keys.
DO $$
BEGIN
  IF to_regclass('public.donki_cache') IS NULL THEN
    RAISE EXCEPTION 'public.donki_cache is missing; apply migration 20260707_donki_cache first';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM (VALUES
      ('cme_events', 'id', 'uuid', 'NO', true),
      ('cme_events', 'activity_id', 'text', 'NO', false),
      ('cme_events', 'start_time', 'timestamp with time zone', 'NO', false),
      ('cme_events', 'source_location', 'text', 'YES', false),
      ('cme_events', 'active_region_num', 'integer', 'YES', false),
      ('cme_events', 'link', 'text', 'YES', false),
      ('cme_events', 'note', 'text', 'YES', false),
      ('cme_events', 'catalog', 'text', 'YES', false),
      ('cme_events', 'speed', 'numeric', 'YES', false),
      ('cme_events', 'half_angle', 'numeric', 'YES', false),
      ('cme_events', 'cme_type', 'text', 'YES', false),
      ('cme_events', 'fetched_at', 'timestamp with time zone', 'YES', true),
      ('donki_cache', 'cache_key', 'text', 'NO', false),
      ('donki_cache', 'payload', 'jsonb', 'NO', false),
      ('donki_cache', 'fetched_at', 'timestamp with time zone', 'NO', true)
    ) AS expected(table_name, column_name, data_type, is_nullable, needs_default)
    LEFT JOIN information_schema.columns AS actual
      ON actual.table_schema = 'public'
     AND actual.table_name = expected.table_name
     AND actual.column_name = expected.column_name
    WHERE actual.column_name IS NULL
       OR actual.data_type <> expected.data_type
       OR actual.is_nullable <> expected.is_nullable
       OR (expected.needs_default AND actual.column_default IS NULL)
  ) THEN
    RAISE EXCEPTION 'Existing CME/cache schema does not match this migration; inspect columns, types, nullability and defaults before retrying';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_index AS index_info
    JOIN pg_attribute AS column_info
      ON column_info.attrelid = index_info.indrelid
     AND column_info.attname = 'id'
     AND column_info.attnum = index_info.indkey[0]
    WHERE index_info.indrelid = 'public.cme_events'::regclass
      AND index_info.indisprimary
      AND index_info.indisvalid
      AND index_info.indimmediate
      AND index_info.indnkeyatts = 1
      AND column_info.atttypid = 'uuid'::regtype
      AND column_info.attnotnull
  ) THEN
    RAISE EXCEPTION 'public.cme_events.id must be a valid immediate single-column UUID primary key';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_index AS index_info
    JOIN pg_attribute AS column_info
      ON column_info.attrelid = index_info.indrelid
     AND column_info.attname = 'activity_id'
     AND column_info.attnum = index_info.indkey[0]
    WHERE index_info.indrelid = 'public.cme_events'::regclass
      AND index_info.indisunique
      AND index_info.indisvalid
      AND index_info.indimmediate
      AND index_info.indpred IS NULL
      AND index_info.indnkeyatts = 1
      AND column_info.atttypid = 'text'::regtype
      AND column_info.attnotnull
  ) THEN
    RAISE EXCEPTION 'public.cme_events.activity_id must have a valid, non-partial unique index and be NOT NULL';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_index AS index_info
    JOIN pg_attribute AS column_info
      ON column_info.attrelid = index_info.indrelid
     AND column_info.attname = 'cache_key'
     AND column_info.attnum = index_info.indkey[0]
    WHERE index_info.indrelid = 'public.donki_cache'::regclass
      AND index_info.indisunique
      AND index_info.indisvalid
      AND index_info.indimmediate
      AND index_info.indpred IS NULL
      AND index_info.indnkeyatts = 1
      AND column_info.atttypid = 'text'::regtype
      AND column_info.attnotnull
  ) THEN
    RAISE EXCEPTION 'public.donki_cache.cache_key must have a valid, non-partial unique index and be NOT NULL';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename IN ('cme_events', 'donki_cache')
      AND NOT (
        tablename = 'cme_events'
        AND policyname IN (
          'Allow anon all', 'Allow anon read', 'anon_insert', 'anon_select',
          'cme_events_public_read'
        )
      )
  ) THEN
    RAISE EXCEPTION 'Unexpected RLS policies exist on CME/cache tables; inspect and explicitly approve them before retrying';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_roles AS candidate
    JOIN pg_class AS target
      ON target.relnamespace = 'public'::regnamespace
     AND target.relname IN ('cme_events', 'donki_cache')
    WHERE candidate.rolname NOT IN ('anon', 'authenticated', 'service_role')
      AND (
        candidate.rolname = 'authenticator'
        OR pg_has_role('authenticator', candidate.oid, 'SET')
      )
      AND NOT candidate.rolsuper
      AND candidate.oid <> target.relowner
      AND (
        has_table_privilege(candidate.rolname, target.oid, 'INSERT')
        OR has_table_privilege(candidate.rolname, target.oid, 'UPDATE')
        OR has_table_privilege(candidate.rolname, target.oid, 'DELETE')
        OR has_table_privilege(candidate.rolname, target.oid, 'TRUNCATE')
        OR has_table_privilege(candidate.rolname, target.oid, 'REFERENCES')
        OR has_table_privilege(candidate.rolname, target.oid, 'TRIGGER')
        OR (
          target.relname = 'donki_cache'
          AND has_table_privilege(candidate.rolname, target.oid, 'SELECT')
        )
        OR EXISTS (
          SELECT 1
          FROM pg_attribute AS column_info
          WHERE column_info.attrelid = target.oid
            AND column_info.attnum > 0
            AND NOT column_info.attisdropped
            AND (
              has_column_privilege(candidate.rolname, target.oid, column_info.attnum, 'INSERT')
              OR has_column_privilege(candidate.rolname, target.oid, column_info.attnum, 'UPDATE')
              OR has_column_privilege(candidate.rolname, target.oid, column_info.attnum, 'REFERENCES')
              OR (
                target.relname = 'donki_cache'
                AND has_column_privilege(candidate.rolname, target.oid, column_info.attnum, 'SELECT')
              )
            )
        )
      )
    ) THEN
      RAISE EXCEPTION 'Unexpected effective table privileges exist for roles assumable through PostgREST; inspect grants and role memberships before retrying';
  END IF;
END
$$;

ALTER TABLE public.cme_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.donki_cache ENABLE ROW LEVEL SECURITY;

-- Remove prior table rights, including TRUNCATE and legacy service_role grants,
-- before granting only the operations used by the app. Table-level REVOKE also
-- removes any matching column-level grants.
REVOKE ALL PRIVILEGES ON TABLE public.cme_events
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL PRIVILEGES ON TABLE public.donki_cache
  FROM PUBLIC, anon, authenticated, service_role;

-- Remove the audited anonymous policies and the policy name owned by this
-- migration, then recreate the single intended client policy below.
DROP POLICY IF EXISTS "Allow anon all" ON public.cme_events;
DROP POLICY IF EXISTS "Allow anon read" ON public.cme_events;
DROP POLICY IF EXISTS "anon_insert" ON public.cme_events;
DROP POLICY IF EXISTS "anon_select" ON public.cme_events;
DROP POLICY IF EXISTS "cme_events_public_read" ON public.cme_events;

-- Public scientific history remains readable; clients cannot write either table.
CREATE POLICY cme_events_public_read
  ON public.cme_events
  FOR SELECT
  TO anon, authenticated
  USING (true);

GRANT SELECT ON TABLE public.cme_events TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.cme_events TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.donki_cache TO service_role;

-- Verify effective rights after grants, including role memberships and column ACLs.
DO $$
BEGIN
  IF NOT has_table_privilege('anon', 'public.cme_events', 'SELECT')
     OR NOT has_table_privilege('authenticated', 'public.cme_events', 'SELECT') THEN
    RAISE EXCEPTION 'Public CME history SELECT must remain available to anon and authenticated';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM (VALUES ('anon'), ('authenticated')) AS client(role_name)
    WHERE has_table_privilege(client.role_name, 'public.cme_events', 'INSERT')
       OR has_table_privilege(client.role_name, 'public.cme_events', 'UPDATE')
       OR has_table_privilege(client.role_name, 'public.cme_events', 'DELETE')
       OR has_table_privilege(client.role_name, 'public.cme_events', 'TRUNCATE')
       OR has_table_privilege(client.role_name, 'public.cme_events', 'REFERENCES')
       OR has_table_privilege(client.role_name, 'public.cme_events', 'TRIGGER')
       OR has_table_privilege(client.role_name, 'public.donki_cache', 'SELECT')
       OR has_table_privilege(client.role_name, 'public.donki_cache', 'INSERT')
       OR has_table_privilege(client.role_name, 'public.donki_cache', 'UPDATE')
       OR has_table_privilege(client.role_name, 'public.donki_cache', 'DELETE')
       OR has_table_privilege(client.role_name, 'public.donki_cache', 'TRUNCATE')
       OR has_table_privilege(client.role_name, 'public.donki_cache', 'REFERENCES')
       OR has_table_privilege(client.role_name, 'public.donki_cache', 'TRIGGER')
       OR EXISTS (
         SELECT 1
         FROM pg_class AS target
         JOIN pg_attribute AS column_info ON column_info.attrelid = target.oid
         WHERE target.relnamespace = 'public'::regnamespace
           AND target.relname IN ('cme_events', 'donki_cache')
           AND column_info.attnum > 0
           AND NOT column_info.attisdropped
           AND (
             has_column_privilege(client.role_name, target.oid, column_info.attnum, 'INSERT')
             OR has_column_privilege(client.role_name, target.oid, column_info.attnum, 'UPDATE')
             OR has_column_privilege(client.role_name, target.oid, column_info.attnum, 'REFERENCES')
             OR (
               target.relname = 'donki_cache'
               AND has_column_privilege(client.role_name, target.oid, column_info.attnum, 'SELECT')
             )
           )
       )
  ) THEN
    RAISE EXCEPTION 'Client roles retain write access or cache access through grants or memberships';
  END IF;

  IF has_table_privilege('service_role', 'public.cme_events', 'DELETE')
     OR has_table_privilege('service_role', 'public.cme_events', 'TRUNCATE')
     OR has_table_privilege('service_role', 'public.cme_events', 'REFERENCES')
     OR has_table_privilege('service_role', 'public.cme_events', 'TRIGGER')
     OR has_table_privilege('service_role', 'public.donki_cache', 'TRUNCATE')
     OR has_table_privilege('service_role', 'public.donki_cache', 'REFERENCES')
     OR has_table_privilege('service_role', 'public.donki_cache', 'TRIGGER') THEN
    RAISE EXCEPTION 'service_role retains privileges beyond the operations required by the app';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_roles AS candidate
    JOIN pg_class AS target
      ON target.relnamespace = 'public'::regnamespace
     AND target.relname IN ('cme_events', 'donki_cache')
    WHERE candidate.rolname NOT IN ('anon', 'authenticated', 'service_role')
      AND (
        candidate.rolname = 'authenticator'
        OR pg_has_role('authenticator', candidate.oid, 'SET')
      )
      AND NOT candidate.rolsuper
      AND candidate.oid <> target.relowner
      AND (
        has_table_privilege(candidate.rolname, target.oid, 'INSERT')
        OR has_table_privilege(candidate.rolname, target.oid, 'UPDATE')
        OR has_table_privilege(candidate.rolname, target.oid, 'DELETE')
        OR has_table_privilege(candidate.rolname, target.oid, 'TRUNCATE')
        OR has_table_privilege(candidate.rolname, target.oid, 'REFERENCES')
        OR has_table_privilege(candidate.rolname, target.oid, 'TRIGGER')
        OR (
          target.relname = 'donki_cache'
          AND has_table_privilege(candidate.rolname, target.oid, 'SELECT')
        )
      )
    ) THEN
      RAISE EXCEPTION 'Roles assumable through PostgREST retain unexpected effective privileges on CME/cache tables';
  END IF;
END
$$;
