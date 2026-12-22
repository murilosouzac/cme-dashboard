/**
 * NASA DONKI API client.
 *
 * Prefer the Supabase Edge Function proxy so the NASA API key remains
 * server-side. When the proxy is not configured, use NASA's public DEMO_KEY;
 * never read a VITE_NASA_API_KEY because VITE_* values are bundled publicly.
 */

const NASA_BASE_URL = 'https://api.nasa.gov/DONKI'
const NASA_API_KEY = 'DEMO_KEY'
const DIRECT_REQUEST_TIMEOUT_MS = 15_000
const PROXY_REQUEST_TIMEOUT_MS = 35_000
const DATASETS = ['cme', 'cmeAnalysis', 'gst', 'flr']

function sanitizeHeaderValue(value) {
  if (!value) return ''
  return value
    .replace(/\uFEFF/g, '')
    .replace(/\u00EF\u00BB\u00BF/g, '')
    .trim()
    // eslint-disable-next-line no-control-regex
    .replace(/[^\x00-\xFF]/g, '')
}

const SUPABASE_ANON_KEY = sanitizeHeaderValue(import.meta.env.VITE_SUPABASE_ANON_KEY)
const PROXY_BASE_URL = (() => {
  const url = sanitizeHeaderValue(import.meta.env.VITE_SUPABASE_URL)
  if (!url) return null
  if (!SUPABASE_ANON_KEY) {
    console.warn('[api] Supabase URL is set but its public anon key is missing; proxy disabled')
    return null
  }
  return `${url}/functions/v1/donki-proxy`
})()

export class SpaceWeatherFetchError extends Error {
  constructor(errors) {
    const sources = Object.keys(errors)
    super(`Unable to retrieve space weather data from NASA DONKI (${sources.join(', ')})`)
    this.name = 'SpaceWeatherFetchError'
    this.errors = errors
  }
}

function toApiDate(date) {
  return date.toISOString().split('T')[0]
}

export function getDefaultDateRange() {
  const end = new Date()
  const start = new Date()
  start.setDate(start.getDate() - 30)
  return { startDate: toApiDate(start), endDate: toApiDate(end) }
}

function errorMessage(endpoint, error) {
  if (error instanceof Error && error.name === 'TimeoutError') {
    return `${endpoint} request timed out`
  }
  if (error instanceof Error && error.message.toLowerCase().startsWith(`${endpoint.toLowerCase()} request failed`)) {
    return error.message
  }
  return `${endpoint} request failed (network error or invalid response)`
}

async function donkiGet(endpoint, params = {}) {
  const searchParams = new URLSearchParams({ ...params, api_key: NASA_API_KEY })
  const response = await fetch(`${NASA_BASE_URL}/${endpoint}?${searchParams}`, {
    signal: AbortSignal.timeout(DIRECT_REQUEST_TIMEOUT_MS),
  })
  if (!response.ok) {
    throw new Error(`${endpoint} request failed (HTTP ${response.status})`)
  }
  const payload = await response.json()
  if (!Array.isArray(payload)) {
    throw new Error(`${endpoint} request failed (invalid response)`)
  }
  return payload
}

export async function fetchCME(dateRange = getDefaultDateRange()) {
  return donkiGet('CME', { startDate: dateRange.startDate, endDate: dateRange.endDate })
}

export async function fetchCMEAnalysis(dateRange = getDefaultDateRange()) {
  return donkiGet('CMEAnalysis', {
    startDate: dateRange.startDate,
    endDate: dateRange.endDate,
    mostAccurateOnly: 'true',
  })
}

export async function fetchGST(dateRange = getDefaultDateRange()) {
  return donkiGet('GST', { startDate: dateRange.startDate, endDate: dateRange.endDate })
}

export async function fetchFLR(dateRange = getDefaultDateRange()) {
  return donkiGet('FLR', { startDate: dateRange.startDate, endDate: dateRange.endDate })
}

function normalizeProxyPayload(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error('Proxy returned an invalid response')
  }
  for (const dataset of DATASETS) {
    if (!Array.isArray(payload[dataset])) {
      throw new Error(`Proxy response is missing a valid ${dataset} dataset`)
    }
  }
  const errors = payload.errors && typeof payload.errors === 'object' ? payload.errors : {}
  return {
    cme: payload.cme,
    cmeAnalysis: payload.cmeAnalysis,
    gst: payload.gst,
    flr: payload.flr,
    errors,
    stale: payload.stale === true,
    _cachedAt: typeof payload._cachedAt === 'string' ? payload._cachedAt : null,
  }
}

async function fetchFromProxy(dateRange) {
  const params = new URLSearchParams({
    startDate: dateRange.startDate,
    endDate: dateRange.endDate,
  })
  const response = await fetch(`${PROXY_BASE_URL}?${params}`, {
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
    },
    signal: AbortSignal.timeout(PROXY_REQUEST_TIMEOUT_MS),
  })
  if (!response.ok) {
    throw new Error(`Proxy request failed (HTTP ${response.status})`)
  }
  return normalizeProxyPayload(await response.json())
}

async function fetchDirectly(dateRange) {
  const results = await Promise.allSettled([
    fetchCME(dateRange),
    fetchCMEAnalysis(dateRange),
    fetchGST(dateRange),
    fetchFLR(dateRange),
  ])
  const data = {}
  const errors = {}

  results.forEach((result, index) => {
    const dataset = DATASETS[index]
    if (result.status === 'fulfilled') {
      data[dataset] = result.value
    } else {
      errors[dataset] = errorMessage(dataset, result.reason)
      data[dataset] = []
    }
  })

  if (Object.keys(errors).length === DATASETS.length) {
    throw new SpaceWeatherFetchError(errors)
  }

  return { ...data, errors }
}

/** Fetch all datasets while preserving explicit information about partial failures. */
export async function fetchAllSpaceWeather(dateRange = getDefaultDateRange()) {
  if (PROXY_BASE_URL) {
    try {
      return await fetchFromProxy(dateRange)
    } catch (error) {
      // The direct path remains a development fallback. Its failures are
      // returned or thrown explicitly rather than being presented as empty data.
      console.warn('[api] Proxy request failed; trying direct NASA requests:', error.message)
    }
  }
  return fetchDirectly(dateRange)
}
