/** Read-only, server-paginated access to CME events in Supabase. */
import { useState, useEffect, useLayoutEffect, useCallback, useRef } from 'react'
import { supabase, isSupabaseConfigured } from '../services/supabase'

const UNCONFIGURED_MSG =
  'Supabase not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to .env.local'
const PAGE_SIZE = 50
const SELECT_COLUMNS = 'id, activity_id, start_time, speed, cme_type, source_location'
const SORT_COLUMNS = new Set(['start_time', 'speed', 'cme_type'])

/** Keep PostgREST's raw `or` expression syntax out of user-controlled input. */
export function sanitizeCMEHistorySearch(value) {
  return typeof value === 'string'
    ? value.trim().slice(0, 100).replace(/[^a-z0-9 .:_/-]/gi, '').trim()
    : ''
}

export function useSupabaseCME({ searchTerm = '', sortKey = 'start_time', sortDir = 'desc' } = {}) {
  const [records, setRecords] = useState([])
  const [recordsKey, setRecordsKey] = useState(null)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [hasMore, setHasMore] = useState(false)
  const [page, setPage] = useState(0)
  const [error, setError] = useState(() => isSupabaseConfigured() ? null : UNCONFIGURED_MSG)
  const requestVersion = useRef(0)
  const appendInFlight = useRef(false)

  const safeSearchTerm = sanitizeCMEHistorySearch(searchTerm)
  const safeSortKey = SORT_COLUMNS.has(sortKey) ? sortKey : 'start_time'
  const ascending = sortDir === 'asc'
  const queryKey = JSON.stringify([safeSearchTerm, safeSortKey, ascending])
  const latestQueryKey = useRef(queryKey)
  const requestState = useRef(null)

  useLayoutEffect(() => {
    latestQueryKey.current = queryKey
    requestState.current = { recordsKey, loading, loadingMore, hasMore }
  }, [queryKey, recordsKey, loading, loadingMore, hasMore])

  const fetchPage = useCallback(async (pageIndex, mode, requestedKey = queryKey) => {
    if (requestedKey !== latestQueryKey.current) return
    const requestId = ++requestVersion.current
    const isFirstPage = mode === 'replace'

    if (!isSupabaseConfigured()) {
      setRecordsKey(requestedKey)
      setRecords([])
      setHasMore(false)
      setError(UNCONFIGURED_MSG)
      setLoading(false)
      setLoadingMore(false)
      return
    }

    if (isFirstPage) {
      appendInFlight.current = false
      if (requestState.current?.recordsKey !== requestedKey) {
        setRecordsKey(requestedKey)
        setRecords([])
        setPage(0)
        setHasMore(false)
      }
      setLoading(true)
      setLoadingMore(false)
    } else {
      const current = requestState.current
      if (
        current?.recordsKey !== requestedKey || current.loading || current.loadingMore ||
        !current.hasMore || appendInFlight.current
      ) return
      appendInFlight.current = true
      setLoadingMore(true)
    }
    setError(null)

    try {
      const from = pageIndex * PAGE_SIZE
      const to = from + PAGE_SIZE - 1
      let query = supabase
        .from('cme_events')
        .select(SELECT_COLUMNS)

      if (safeSearchTerm) {
        const pattern = `%${safeSearchTerm}%`
        query = query.or(
          `activity_id.ilike.${pattern},cme_type.ilike.${pattern},source_location.ilike.${pattern}`
        )
      }

      query = query
        .order(safeSortKey, { ascending, nullsFirst: false })
        .order('id', { ascending: true })
        .range(from, to)

      const { data, error: supabaseError } = await query
      if (requestId !== requestVersion.current || requestedKey !== latestQueryKey.current) return
      if (supabaseError) throw supabaseError

      const rows = data ?? []
      setRecordsKey(requestedKey)
      setHasMore(rows.length === PAGE_SIZE)
      if (isFirstPage) {
        setRecords(rows)
        setPage(0)
      } else {
        setRecords((previous) => {
          const knownIds = new Set(previous.map((record) => record.id))
          return [...previous, ...rows.filter((record) => !knownIds.has(record.id))]
        })
        setPage(pageIndex)
      }
    } catch (requestError) {
      if (requestId === requestVersion.current && requestedKey === latestQueryKey.current) {
        setError(requestError?.message || 'Failed to fetch records from Supabase')
      }
    } finally {
      if (!isFirstPage && requestId === requestVersion.current) appendInFlight.current = false
      if (requestId === requestVersion.current && requestedKey === latestQueryKey.current) {
        setLoading(false)
        setLoadingMore(false)
      }
    }
  }, [safeSearchTerm, safeSortKey, ascending, queryKey])

  useEffect(() => {
    let active = true
    queueMicrotask(() => {
      if (active) void fetchPage(0, 'replace', queryKey)
    })
    return () => {
      active = false
      requestVersion.current += 1
      appendInFlight.current = false
    }
  }, [fetchPage, queryKey])

  const refetch = useCallback(() => {
    void fetchPage(0, 'replace', queryKey)
  }, [fetchPage, queryKey])

  const currentQuery = recordsKey === queryKey
  const currentRecords = currentQuery ? records : []
  const currentLoading = !currentQuery || loading
  const currentLoadingMore = currentQuery && loadingMore
  const currentHasMore = currentQuery && hasMore
  const currentError = currentQuery ? error : null

  const loadMore = useCallback(() => {
    if (!currentQuery || currentLoading || currentLoadingMore || !currentHasMore) return
    void fetchPage(page + 1, 'append', queryKey)
  }, [currentQuery, currentLoading, currentLoadingMore, currentHasMore, fetchPage, page, queryKey])

  return {
    records: currentRecords,
    loading: currentLoading,
    loadingMore: currentLoadingMore,
    error: currentError,
    hasMore: currentHasMore,
    refetch,
    loadMore,
  }
}
