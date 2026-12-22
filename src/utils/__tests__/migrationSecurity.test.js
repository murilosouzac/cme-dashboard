import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const testDirectory = dirname(fileURLToPath(import.meta.url))
const migration = readFileSync(
  resolve(testDirectory, '../../../supabase/migrations/20261222211254_cme_events_and_rls.sql'),
  'utf8'
)

describe('CME and cache access migration', () => {
  it('fails safely if the cache prerequisite or unique CME conflict key is missing', () => {
    expect(migration).toMatch(/to_regclass\('public\.donki_cache'\) IS NULL/i)
    expect(migration).toMatch(/information_schema\.columns/i)
    expect(migration).toMatch(/index_info\.indisprimary/i)
    expect(migration).toMatch(/column_info\.attname = 'id'/i)
    expect(migration).toMatch(/index_info\.indisunique/i)
    expect(migration).toMatch(/index_info\.indimmediate/i)
    expect(migration).toMatch(/index_info\.indnkeyatts = 1/i)
    expect(migration).toMatch(/column_info\.attname = 'activity_id'/i)
  })

  it('requires a unique cache key and fails closed on unexpected policies or role privileges', () => {
    expect(migration).toMatch(/index_info\.indrelid = 'public\.donki_cache'::regclass/i)
    expect(migration).toMatch(/column_info\.attname = 'cache_key'/i)
    expect(migration).toMatch(/FROM pg_policies/i)
    expect(migration).toMatch(/Unexpected RLS policies exist/i)
    expect(migration).toMatch(/has_table_privilege\(candidate\.rolname, target\.oid, 'INSERT'\)/i)
    expect(migration).toMatch(/has_column_privilege\(candidate\.rolname, target\.oid, column_info\.attnum, 'UPDATE'\)/i)
    expect(migration.match(/pg_has_role\('authenticator', candidate\.oid, 'SET'\)/gi)).toHaveLength(2)
    expect(migration).toMatch(/Client roles retain write access or cache access through grants or memberships/i)
    expect(migration).toMatch(/Roles assumable through PostgREST retain unexpected effective privileges/i)
  })

  it('revokes table privileges, including prior service-role grants, from client roles', () => {
    expect(migration).toMatch(
      /REVOKE ALL PRIVILEGES ON TABLE public\.cme_events\s+FROM PUBLIC, anon, authenticated, service_role;/i
    )
    expect(migration).toMatch(
      /REVOKE ALL PRIVILEGES ON TABLE public\.donki_cache\s+FROM PUBLIC, anon, authenticated, service_role;/i
    )
  })

  it('preserves only public history reads and grants backend operations required by the app', () => {
    expect(migration).toMatch(
      /CREATE POLICY cme_events_public_read\s+ON public\.cme_events\s+FOR SELECT\s+TO anon, authenticated\s+USING \(true\);/i
    )
    expect(migration).toMatch(/GRANT SELECT ON TABLE public\.cme_events TO anon, authenticated;/i)
    expect(migration).toMatch(/GRANT SELECT, INSERT, UPDATE ON TABLE public\.cme_events TO service_role;/i)
    expect(migration).toMatch(
      /GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public\.donki_cache TO service_role;/i
    )
    expect(migration).not.toMatch(/GRANT\s+ALL\b/i)
    expect(migration).not.toMatch(
      /GRANT\s+(?:INSERT|UPDATE|DELETE|TRUNCATE)\s+ON TABLE public\.(?:cme_events|donki_cache) TO (?:PUBLIC|anon|authenticated)\b/i
    )
  })
})
