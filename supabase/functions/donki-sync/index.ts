/**
 * Scheduled, server-to-server CME ingestion.
 * Requires a valid Supabase JWT plus the server-only CME_SYNC_SECRET header.
 */
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { normalizeCMEEvents } from '../../../src/utils/normalizeCMEEvents.js'

const NASA_BASE = 'https://api.nasa.gov/DONKI'
const REQUEST_TIMEOUT_MS = 10_000
const MAX_RETRIES = 1
const MAX_RETRY_DELAY_MS = 5_000
const MAX_SYNC_RANGE_DAYS = 31
const UPSERT_BATCH_SIZE = 100
const DAY_MS = 86_400_000

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  })
}

function validDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const parsed = new Date(`${value}T00:00:00.000Z`)
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
}

function secretsEqual(left: string, right: string): boolean {
  if (left.length !== right.length) return false
  let difference = 0
  for (let index = 0; index < left.length; index += 1) {
    difference |= left.charCodeAt(index) ^ right.charCodeAt(index)
  }
  return difference === 0
}

function retryDelay(response: Response, attempt: number): number | null {
  const retryAfter = response.headers.get('Retry-After')
  if (retryAfter) {
    const seconds = Number(retryAfter)
    const dateDelay = Number.isFinite(seconds)
      ? seconds * 1000
      : Date.parse(retryAfter) - Date.now()
    if (Number.isFinite(dateDelay) && dateDelay >= 0) {
      return dateDelay <= MAX_RETRY_DELAY_MS ? dateDelay : null
    }
  }
  return Math.min(500 * (2 ** attempt), MAX_RETRY_DELAY_MS)
}

const sleep = (milliseconds: number) => new Promise((resolve) => setTimeout(resolve, milliseconds))

async function fetchDonki(endpoint: 'CME' | 'CMEAnalysis', startDate: string, endDate: string): Promise<unknown[]> {
  const apiKey = Deno.env.get('NASA_API_KEY') || 'DEMO_KEY'
  const params = new URLSearchParams({ startDate, endDate, api_key: apiKey })
  if (endpoint === 'CMEAnalysis') params.set('mostAccurateOnly', 'true')

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt += 1) {
    let response: Response
    try {
      response = await fetch(`${NASA_BASE}/${endpoint}?${params}`, {
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      })
    } catch (error) {
      if (attempt < MAX_RETRIES) {
        await sleep(500 * (attempt + 1))
        continue
      }
      const reason = error instanceof Error && error.name === 'TimeoutError' ? 'timed out' : 'network failure'
      throw new Error(`${endpoint} NASA request ${reason}`)
    }

    if (response.ok) {
      const payload: unknown = await response.json()
      if (!Array.isArray(payload)) throw new Error(`${endpoint} NASA response was invalid`)
      return payload
    }

    const retryable = response.status === 429 || response.status >= 500
    if (retryable && attempt < MAX_RETRIES) {
      const delay = retryDelay(response, attempt)
      if (delay !== null) {
        await sleep(delay)
        continue
      }
    }
    throw new Error(`${endpoint} NASA request failed (HTTP ${response.status})`)
  }

  throw new Error(`${endpoint} NASA request failed`)
}

Deno.serve(async (request: Request) => {
  const requestId = crypto.randomUUID()
  const startedAt = Date.now()
  if (request.method !== 'POST') return json({ error: 'Method not allowed', requestId }, 405)

  const configuredSecret = Deno.env.get('CME_SYNC_SECRET')
  const suppliedSecret = request.headers.get('x-cme-sync-secret')
  if (!configuredSecret) return json({ error: 'Sync endpoint is not configured', requestId }, 503)
  if (!suppliedSecret || !secretsEqual(configuredSecret, suppliedSecret)) {
    return json({ error: 'Unauthorized', requestId }, 401)
  }

  const declaredLength = Number(request.headers.get('content-length') ?? 0)
  if (declaredLength > 2048) return json({ error: 'Request body is too large', requestId }, 413)

  let body: unknown
  try {
    const rawBody = await request.text()
    if (new TextEncoder().encode(rawBody).byteLength > 2048) {
      return json({ error: 'Request body is too large', requestId }, 413)
    }
    body = JSON.parse(rawBody)
  } catch {
    return json({ error: 'Request body must be valid JSON', requestId }, 400)
  }

  const startDate = (body as Record<string, unknown>)?.startDate
  const endDate = (body as Record<string, unknown>)?.endDate
  if (!validDate(startDate) || !validDate(endDate) || startDate > endDate) {
    return json({ error: 'startDate and endDate must be valid ordered YYYY-MM-DD dates', requestId }, 400)
  }
  const daySpan = (Date.parse(`${endDate}T00:00:00.000Z`) - Date.parse(`${startDate}T00:00:00.000Z`)) / DAY_MS
  if (daySpan > MAX_SYNC_RANGE_DAYS) {
    return json({ error: `Sync range must not exceed ${MAX_SYNC_RANGE_DAYS} days`, requestId }, 400)
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!supabaseUrl || !serviceRoleKey) {
    console.error(JSON.stringify({ event: 'cme_sync_misconfigured', requestId }))
    return json({ error: 'Sync endpoint is not configured', requestId }, 500)
  }

  try {
    const [cme, analyses] = await Promise.all([
      fetchDonki('CME', startDate, endDate),
      fetchDonki('CMEAnalysis', startDate, endDate),
    ])
    const rows = normalizeCMEEvents(cme, analyses)
    const supabase = createClient(supabaseUrl, serviceRoleKey)
    let persisted = 0
    let failedBatches = 0

    for (let offset = 0; offset < rows.length; offset += UPSERT_BATCH_SIZE) {
      const batch = rows.slice(offset, offset + UPSERT_BATCH_SIZE)
      const { error } = await supabase
        .from('cme_events')
        .upsert(batch, { onConflict: 'activity_id' })
      if (error) {
        failedBatches += 1
        console.error(JSON.stringify({
          event: 'cme_sync_batch_failed',
          requestId,
          batch: Math.floor(offset / UPSERT_BATCH_SIZE) + 1,
          count: batch.length,
          message: error.message,
        }))
      } else {
        persisted += batch.length
      }
    }

    const result = {
      requestId,
      received: cme.length,
      valid: rows.length,
      ignored: cme.length - rows.length,
      persisted,
      failedBatches,
      durationMs: Date.now() - startedAt,
    }
    console.info(JSON.stringify({ event: 'cme_sync_complete', ...result }))
    return json({ ...result, status: failedBatches ? 'partial' : 'success' }, failedBatches ? 502 : 200)
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unexpected sync failure'
    console.error(JSON.stringify({ event: 'cme_sync_failed', requestId, durationMs: Date.now() - startedAt, message }))
    return json({ error: 'NASA DONKI sync failed', requestId }, 502)
  }
})
