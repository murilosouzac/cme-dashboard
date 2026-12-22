/** Read-only, server-paginated access to CME events in Supabase. */
import { useState, useEffect, useCallback, useRef } from 'react'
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
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [hasMore, setHasMore] = useState(true)
  const [page, setPage] = useState(0)
  const [error, setError] = useState(() => isSupabaseConfigured() ? null : UNCONFIGURED_MSG)
  const requestVersion = useRef(0)

  const safeSearchTerm = sanitizeCMEHistorySearch(searchTerm)
  const safeSortKey = SORT_COLUMNS.has(sortKey) ? sortKey : 'start_time'
  const ascending = sortDir === 'asc'

  const fetchPage = useCallback(async (pageIndex, mode) => {
    if (!isSupabaseConfigured()) {
      setError(UNCONFIGURED_MSG)
      return
    }

    const requestId = ++requestVersion.current
    const isFirstPage = mode === 'replace'
    if (isFirstPage) setLoading(true)
    else setLoadingMore(true)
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
      if (requestId !== requestVersion.current) return
      if (supabaseError) throw supabaseError

      const rows = data ?? []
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
      if (requestId === requestVersion.current) {
        setError(requestError?.message || 'Failed to fetch records from Supabase')
      }
    } finally {
      if (requestId === requestVersion.current) {
        setLoading(false)
        setLoadingMore(false)
      }
    }
  }, [safeSearchTerm, safeSortKey, ascending])

  useEffect(() => {
    let active = true
    queueMicrotask(() => {
      if (active) void fetchPage(0, 'replace')
    })
    return () => {
      active = false
      requestVersion.current += 1
    }
  }, [fetchPage])

  const refetch = useCallback(() => {
    setHasMore(true)
    void fetchPage(0, 'replace')
  }, [fetchPage])

  const loadMore = useCallback(() => {
    if (loadingMore || !hasMore) return
    void fetchPage(page + 1, 'append')
  }, [page, hasMore, loadingMore, fetchPage])

  return { records, loading, loadingMore, error, hasMore, refetch, loadMore }
}
