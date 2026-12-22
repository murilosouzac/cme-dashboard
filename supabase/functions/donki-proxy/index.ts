/** Secure NASA DONKI proxy with validated dates and a private server-side cache. */
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const NASA_BASE = 'https://api.nasa.gov/DONKI'
const CACHE_TTL_MS = 15 * 60 * 1000
const CACHE_RETENTION_MS = 7 * 24 * 60 * 60 * 1000
const REQUEST_TIMEOUT_MS = 10_000
const MAX_RETRIES = 1
const MAX_RETRY_DELAY_MS = 5_000
const MAX_RANGE_DATES = 365
const DATASETS = ['cme', 'cmeAnalysis', 'gst', 'flr'] as const
const DAY_MS = 86_400_000

type Dataset = typeof DATASETS[number]
type DonkiPayload = Record<Dataset, unknown[]>

const BASE_CORS_HEADERS = {
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Vary': 'Origin',
}
const BUILTIN_ORIGINS = new Set([
  'https://solar-cme-monitor.vercel.app',
  'http://localhost:5173',
  'http://localhost:4173',
])
let lastCacheCleanupAt = 0

type CacheCleanupClient = {
  from: (table: string) => {
    delete: () => {
      lt: (column: string, value: string) => PromiseLike<{ error: { message: string } | null }>
    }
  }
}

function allowedOrigins(): Set<string> {
  const configured = (Deno.env.get('DASHBOARD_ORIGIN') ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean)
  return new Set([...BUILTIN_ORIGINS, ...configured])
}

function responseHeaders(request: Request): Record<string, string> {
  const origin = request.headers.get('Origin')
  const headers: Record<string, string> = {
    ...BASE_CORS_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  }
  if (origin && allowedOrigins().has(origin)) {
    headers['Access-Control-Allow-Origin'] = origin
  }
  return headers
}

function json(request: Request, data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: responseHeaders(request) })
}

function error(request: Request, message: string, status = 500): Response {
  return json(request, { error: message }, status)
}

function isValidDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const parsed = new Date(`${value}T00:00:00.000Z`)
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
}

function isDatasetPayload(payload: unknown): payload is DonkiPayload {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return false
  return DATASETS.every((dataset) => Array.isArray((payload as Record<string, unknown>)[dataset]))
}

function retryDelay(response: Response, attempt: number): number | null {
  const value = response.headers.get('Retry-After')
  if (value) {
    const seconds = Number(value)
    const parsedDelay = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(value) - Date.now()
    if (Number.isFinite(parsedDelay) && parsedDelay >= 0) {
      return parsedDelay <= MAX_RETRY_DELAY_MS ? parsedDelay : null
    }
  }
  return Math.min(500 * (2 ** attempt), MAX_RETRY_DELAY_MS)
}

const sleep = (milliseconds: number) => new Promise((resolve) => setTimeout(resolve, milliseconds))

async function donkiGet(endpoint: string, params: Record<string, string>): Promise<unknown[]> {
  const apiKey = Deno.env.get('NASA_API_KEY') ?? 'DEMO_KEY'
  const query = new URLSearchParams({ ...params, api_key: apiKey })

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt += 1) {
    let response: Response
    try {
      response = await fetch(`${NASA_BASE}/${endpoint}?${query}`, {
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      })
    } catch (fetchError) {
      if (attempt < MAX_RETRIES) {
        await sleep(500 * (attempt + 1))
        continue
      }
      throw new Error(`${endpoint} network request failed`)
    }

    if (response.ok) {
      const payload: unknown = await response.json()
      if (!Array.isArray(payload)) throw new Error(`${endpoint} returned an invalid payload`)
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
    throw new Error(`${endpoint} returned HTTP ${response.status}`)
  }

  throw new Error(`${endpoint} request failed`)
}

function publicErrorMessage(reason: unknown, dataset: Dataset): string {
  if (reason instanceof Error && reason.message.includes('network request')) {
    return `${dataset} request failed (network error or timeout)`
  }
  if (reason instanceof Error && reason.message.startsWith(`${dataset} `)) return reason.message
  return `${dataset} request failed (network error or invalid response)`
}

async function cleanupOldCache(supabase: CacheCleanupClient, now: number) {
  if (now - lastCacheCleanupAt < 30 * 60 * 1000) return
  lastCacheCleanupAt = now
  const cutoff = new Date(now - CACHE_RETENTION_MS).toISOString()
  try {
    const { error: cleanupError } = await supabase
      .from('donki_cache')
      .delete()
      .lt('fetched_at', cutoff)
    if (cleanupError) throw cleanupError
  } catch (cleanupFailure) {
    lastCacheCleanupAt = 0
    const message = cleanupFailure instanceof Error ? cleanupFailure.message : 'unknown error'
    console.warn('[donki-proxy] Cache cleanup failed:', message)
  }
}

Deno.serve(async (request: Request) => {
  const requestId = crypto.randomUUID()
  const startedAt = Date.now()

  if (request.method === 'OPTIONS') {
    const origin = request.headers.get('Origin')
    if (origin && !allowedOrigins().has(origin)) return error(request, 'Origin not allowed', 403)
    return new Response(null, { status: 204, headers: responseHeaders(request) })
  }
  if (request.method !== 'GET') return error(request, 'Method not allowed', 405)
  const origin = request.headers.get('Origin')
  if (origin && !allowedOrigins().has(origin)) return error(request, 'Origin not allowed', 403)

  const url = new URL(request.url)
  const startDate = url.searchParams.get('startDate') ?? ''
  const endDate = url.searchParams.get('endDate') ?? ''
  if (!isValidDate(startDate) || !isValidDate(endDate)) {
    return error(request, 'startDate and endDate must be valid dates in YYYY-MM-DD format', 400)
  }
  if (startDate > endDate) return error(request, 'startDate must be before or equal to endDate', 400)
  const daySpan = (Date.parse(`${endDate}T00:00:00.000Z`) - Date.parse(`${startDate}T00:00:00.000Z`)) / DAY_MS
  if (daySpan + 1 > MAX_RANGE_DATES) {
    return error(request, `Date range must not exceed ${MAX_RANGE_DATES} UTC dates`, 400)
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!supabaseUrl || !serviceRoleKey) {
    console.error(JSON.stringify({ event: 'donki_proxy_misconfigured', requestId }))
    return error(request, 'Proxy is not configured', 500)
  }
  const supabase = createClient(supabaseUrl, serviceRoleKey)
  const cacheKey = `${startDate}__${endDate}`
  let cached: { payload: unknown; fetched_at: string } | null = null
  try {
    const { data, error: cacheReadError } = await supabase
      .from('donki_cache')
      .select('payload, fetched_at')
      .eq('cache_key', cacheKey)
      .maybeSingle()
    cached = data
    if (cacheReadError) console.warn('[donki-proxy] Cache read failed:', cacheReadError.message)
  } catch (cacheReadFailure) {
    const message = cacheReadFailure instanceof Error ? cacheReadFailure.message : 'unknown error'
    console.warn('[donki-proxy] Cache read failed:', message)
  }

  let validCached: { payload: DonkiPayload; fetched_at: string } | null = null
  if (cached && isDatasetPayload(cached.payload)) {
    validCached = { payload: cached.payload, fetched_at: cached.fetched_at }
  }
  if (validCached) {
    const age = Date.now() - new Date(validCached.fetched_at).getTime()
    if (Number.isFinite(age) && age >= 0 && age < CACHE_TTL_MS) {
      await cleanupOldCache(supabase, Date.now())
      return json(request, { ...validCached.payload, errors: {}, _cached: true, _cachedAt: validCached.fetched_at })
    }
  }

  const dateParams = { startDate, endDate }
  const results = await Promise.allSettled([
    donkiGet('CME', dateParams),
    donkiGet('CMEAnalysis', { ...dateParams, mostAccurateOnly: 'true' }),
    donkiGet('GST', dateParams),
    donkiGet('FLR', dateParams),
  ])

  const payload: DonkiPayload = { cme: [], cmeAnalysis: [], gst: [], flr: [] }
  const failures: Partial<Record<Dataset, string>> = {}
  let successfulSources = 0
  results.forEach((result, index) => {
    const dataset = DATASETS[index]
    if (result.status === 'fulfilled') {
      payload[dataset] = result.value
      successfulSources += 1
    } else {
      failures[dataset] = publicErrorMessage(result.reason, dataset)
      console.warn(JSON.stringify({ event: 'donki_source_failed', requestId, source: dataset }))
    }
  })

  if (successfulSources === 0) {
    await cleanupOldCache(supabase, Date.now())
    if (validCached) {
      console.warn(JSON.stringify({ event: 'donki_stale_cache_served', requestId, durationMs: Date.now() - startedAt }))
      return json(request, {
        ...validCached.payload,
        errors: failures,
        stale: true,
        _cached: true,
        _cachedAt: validCached.fetched_at,
      })
    }
    console.error(JSON.stringify({ event: 'donki_upstream_unavailable', requestId, durationMs: Date.now() - startedAt }))
    return json(request, { error: 'All NASA DONKI sources failed', errors: failures, requestId }, 502)
  }

  if (successfulSources === DATASETS.length) {
    try {
      const { error: cacheWriteError } = await supabase
        .from('donki_cache')
        .upsert({ cache_key: cacheKey, payload, fetched_at: new Date().toISOString() })
      if (cacheWriteError) console.warn('[donki-proxy] Cache write failed:', cacheWriteError.message)
    } catch (cacheWriteFailure) {
      const message = cacheWriteFailure instanceof Error ? cacheWriteFailure.message : 'unknown error'
      console.warn('[donki-proxy] Cache write failed:', message)
    }
  }
  await cleanupOldCache(supabase, Date.now())
  console.info(JSON.stringify({
    event: 'donki_proxy_complete',
    requestId,
    successfulSources,
    failedSources: Object.keys(failures),
    durationMs: Date.now() - startedAt,
  }))
  return json(request, { ...payload, errors: failures, requestId })
})
