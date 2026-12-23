# Solar CME Monitor

Practical project exploring scientific data consumption, visualization, and persistence of Coronal Mass Ejection (CME) events using NASA's DONKI API.

[Live Demo](https://solar-cme-monitor.vercel.app/) · [Source Code](https://github.com/murilosouzac/cme-dashboard)

## Scope and Architecture

- The dashboard queries CME, CMEAnalysis, GST storms, and FLR flares from NASA DONKI.
- Only CME history is persisted in `public.cme_events`. GST and FLR are displayed on the dashboard but are not part of the persisted history.
- The frontend reads historical data using the public Supabase key. Data ingestion uses `donki-sync` and the `service_role` key exclusively on the backend; the browser never writes to the database.
- `donki-proxy` queries DONKI, maintains a server-side cache per date range, retries transient failures, and serves stale cached data when all sources fail. Treat `donki_cache` as private only after the ACL/RLS migration has been applied and verified.
- `.github/workflows/sync-cme.yml` supports manual execution and a daily cron schedule at 03:17 UTC. The cron remains disabled until the repository variable `CME_SYNC_ENABLED=true` is configured; manual execution remains available for validation.
- `supabase/config.toml` sets `verify_jwt = true` for both Edge Functions. The ingestion workflow uses a compatible legacy public JWT key as the bearer token and an additional `CME_SYNC_SECRET`; it never uses `service_role`.

## Where Each Language Is Used

- **JavaScript + JSX:** React frontend, components, state management, and API integration.
- **TypeScript:** Deno Edge Functions in `supabase/functions/`.
- **SQL:** Supabase/PostgreSQL schema, indexes, and policies, versioned in `supabase/migrations/`.

## Tech Stack

| Layer | Technology |
| --- | --- |
| Frontend | React, Vite, JavaScript, and JSX |
| Visualization | Recharts |
| Backend/Database | Supabase and PostgreSQL |
| Server-side Functions | Supabase Edge Functions, Deno, and TypeScript |
| Testing | Vitest, Testing Library, and jsdom |
| Deployment | Vercel and GitHub Actions |

## Local Development

Requires Node.js `>=22.18.0` (CI uses the 22.x release line), according to the engines specified by the tools pinned in the lockfile.

```bash
git clone https://github.com/murilosouzac/cme-dashboard.git
cd cme-dashboard
npm ci
cp .env.example .env.local
npm run dev
```

Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in `.env.local`. These values are public in the frontend; the anon key does not replace RLS or database grants. Since browser requests to Edge Functions use `verify_jwt = true`, use a compatible legacy public JWT key for this flow; do not assume that an `sb_publishable_...` key is a JWT bearer token. Never put `service_role`, `NASA_API_KEY`, or `CME_SYNC_SECRET` in `VITE_*` variables.

`NASA_API_KEY` is read server-side by `donki-proxy` and `donki-sync`. Without it, both functions use `DEMO_KEY`, which is subject to NASA's published limits (30 requests per hour and 50 per day per IP). For continuous use, configure a NASA API key in the Edge Functions' server-side secrets.

CI uses `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` as build secrets. If they are not configured, lint, tests, and builds may still pass, but the CI bundle will not validate the history or proxy connection. These are separate from the secrets without the `VITE_` prefix used by the scheduled workflow.

Validation commands:

```bash
npm test
npm run lint
npm run build
git diff --check
deno check --no-lock supabase/functions/donki-proxy/index.ts
deno check --no-lock supabase/functions/donki-sync/index.ts
```

## Safe Deployment Checklist

**Do not run this checklist without the maintainer's approval.** The migration changes remote policies and privileges; `supabase db push` may apply all pending migrations. Always review the target project and dry-run output. The migration does not delete CME records, but it reduces existing `service_role` grants on both tables; verify beforehand that no external integration depends on those broader privileges.

### Common Preflight — Read Only

```bash
supabase login
supabase link --project-ref "$PROJECT_REF"
supabase migration list --remote="$PROJECT_REF"
supabase db push --dry-run --remote="$PROJECT_REF"
```

The dry-run should list only the expected migrations. Stop if there is an unknown migration, migration history mismatch, or incorrect target project. Refer to the [Supabase migrations documentation](https://supabase.com/docs/guides/deployment/database-migrations).

Before running a migration on an existing database, check columns, data types, nullability, defaults, `cme_events.id uuid PRIMARY KEY`, `activity_id text NOT NULL` with a valid non-partial unique index, `donki_cache.cache_key text NOT NULL` with a valid unique index, and the existence of `public.donki_cache`:

```sql
SELECT table_name, column_name, data_type, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name IN ('cme_events', 'donki_cache')
ORDER BY table_name, ordinal_position;

SELECT indexname, indexdef
FROM pg_indexes
WHERE schemaname = 'public'
  AND tablename IN ('cme_events', 'donki_cache')
ORDER BY tablename, indexname;
```

The migration aborts before modifying ACLs if the expected columns, defaults, tables, or unique indexes on `activity_id`/`cache_key` are missing or incompatible. It also stops when encountering unaudited policies or unexpected effective privileges in roles that the PostgREST gateway (`authenticator`) can assume, including custom JWT roles. Internal global roles not exposed through the gateway do not block the migration.

Investigate grants and memberships before attempting another run. Do not automatically deduplicate data.

### A. Upgrading an Existing Project

1. **Prepare secrets and deploy functions without enabling the cron.**

   Configure `CME_SYNC_SECRET` in Supabase and GitHub Actions. Configure `NASA_API_KEY` (recommended) as a server-side Edge Functions secret; both the proxy and sync functions read it. `DASHBOARD_ORIGIN` is optional and allows additional CORS origins.

   `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` must remain exclusively in the Supabase environment.

   After verifying the linked project, deploy:

   ```bash
   supabase functions deploy donki-proxy --project-ref "$PROJECT_REF"
   supabase functions deploy donki-sync --project-ref "$PROJECT_REF"
   ```

   Do not use `--no-verify-jwt`. The sync function requires a JWT accepted by the gateway and the `x-cme-sync-secret` header.

2. **Configure and run the manual test.**

   In GitHub Actions secrets, configure `SUPABASE_URL`, `SUPABASE_ANON_KEY` (a compatible legacy public JWT for `verify_jwt`), and `CME_SYNC_SECRET`, using the same secret configured in Supabase.

   Never configure `SUPABASE_SERVICE_ROLE_KEY` in GitHub Actions.

   The frontend build uses `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` separately.

   ```bash
   gh workflow run sync-cme.yml --ref main
   gh run list --workflow sync-cme.yml --limit 1
   gh run watch <RUN_ID> --exit-status
   ```

   Confirm a successful response, CME records inserted or updated, and no failed batches.

   The synchronization window covers the last 30 days through today (31 inclusive UTC dates). Batches contain up to 100 events, use `activity_id` for idempotent upserts, and do not delete records outside the window.

   The cron remains disabled while `CME_SYNC_ENABLED` is not set to `true`.

3. **Apply the migration only after specific approval.**

   Confirm the migration state again and review the dry-run output.

   The migration `20261222211254_cme_events_and_rls.sql` preserves existing rows, enables RLS on both tables, removes the audited anonymous policies, maintains public `SELECT` access to the historical data, and revokes table/column grants from `PUBLIC`, `anon`, `authenticated`, and `service_role` before granting back only the operations actually used.

   The preflight fails when it detects unknown policies or unexpected effective privileges in roles assumable by `authenticator`; inherited memberships in those roles are also checked.

   ```bash
   supabase migration list --remote="$PROJECT_REF"
   supabase db push --dry-run --remote="$PROJECT_REF"
   # Stop if the dry-run includes anything beyond the approved migrations.
   supabase db push --remote="$PROJECT_REF"
   ```

   The last command requires interactive confirmation.

   Do not test write permissions by attempting to insert, update, delete, or truncate records. Verify effective privileges using SQL instead.

4. **Perform the post-migration checks** described below. Only then enable the cron:

   ```bash
   gh variable set CME_SYNC_ENABLED --body true
   ```

   The `workflow_dispatch` trigger works even without this variable. Monitor the first scheduled run in GitHub Actions.

### B. Bootstrapping a New Project

In a new project without `donki_cache` or historical data tables, it is not possible to test synchronization before creating the tables.

After reviewing the target project and dry-run output, apply the migrations in order (the first creates the cache and the second creates CME tables and installs ACL/RLS).

Configure the secrets, deploy the functions, run the workflow manually, and perform the same post-migration checks.

`supabase db push --remote="$PROJECT_REF"` applies pending migrations by timestamp. Stop if the dry-run includes any unapproved changes.

Enable `CME_SYNC_ENABLED=true` only after the smoke test.

### Post-Migration Checks — Read Only

In the Supabase SQL Editor, or using an authorized read-only client, verify RLS and policies:

```sql
SELECT c.relname, c.relrowsecurity
FROM pg_class AS c
JOIN pg_namespace AS n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relname IN ('cme_events', 'donki_cache')
ORDER BY c.relname;

SELECT tablename, policyname, roles, cmd, qual, with_check
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename IN ('cme_events', 'donki_cache')
ORDER BY tablename, policyname;
```

Expected result:

- RLS enabled on both tables.
- Only the `cme_events_public_read` policy (`SELECT` for `anon` and `authenticated`) on `cme_events`.
- No policies on `donki_cache`.

Check **effective privileges**, including `TRUNCATE` and permissions inherited through role memberships:

```sql
WITH roles(role_name) AS (
  VALUES ('anon'), ('authenticated'), ('service_role')
), tables(table_name) AS (
  VALUES ('cme_events'), ('donki_cache')
)
SELECT role_name, table_name,
       has_table_privilege(role_name, format('public.%I', table_name), 'SELECT') AS can_select,
       has_table_privilege(role_name, format('public.%I', table_name), 'INSERT') AS can_insert,
       has_table_privilege(role_name, format('public.%I', table_name), 'UPDATE') AS can_update,
       has_table_privilege(role_name, format('public.%I', table_name), 'DELETE') AS can_delete,
       has_table_privilege(role_name, format('public.%I', table_name), 'TRUNCATE') AS can_truncate
FROM roles CROSS JOIN tables
ORDER BY role_name, table_name;
```

Expected result:

- `anon` and `authenticated` have only `SELECT` on `cme_events` and no privileges on `donki_cache`.
- `service_role` has `SELECT/INSERT/UPDATE` on CME and `SELECT/INSERT/UPDATE/DELETE` on the cache, without `TRUNCATE`.

Verify that the frontend can still read historical data and that another manual execution successfully updates CME records.

## Limitations and Readiness

- NASA DONKI availability and coverage depend on an external service. NASA documentation lists `startDate`/`endDate` filters for CME and CMEAnalysis but does not document pagination parameters for these endpoints. Therefore, synchronization is limited to 31 inclusive UTC dates. Check the [NASA Open APIs documentation](https://api.nasa.gov/) before expanding the date range or implementing pagination.
- The proxy maintains a 15-minute cache and removes entries older than 7 days through an on-demand routine. The `pg_cron` section in the historical migration is only a commented example; it does not represent an active cron job.
- `donki-proxy` is a public read-only function: CORS restricts browser origins but does not authenticate consumers, and there is currently no per-client rate limiting. The date range is limited to 365 UTC days, but requests with different date ranges can consume the NASA API quota. Before expanding exposure or usage, configure platform-level rate limiting or reduce the limit.
- In case of partial persistence failure, successful batches remain stored, the sync returns HTTP 502, and the workflow visibly fails. Re-running the same date range is safe as long as the unique `activity_id` constraint is present.
- Without secrets and server-side deployment, ingestion will not work. Until the ACL/RLS migration has been applied and verified on the target database, **do not assume** that the tables are protected for client access. Local code changes do not modify the remote database.
- This is an educational and portfolio project. Perform backups/exports according to the maintainer's policy and review the target and dry-run output before any production migration.

## License

Educational and portfolio project.
