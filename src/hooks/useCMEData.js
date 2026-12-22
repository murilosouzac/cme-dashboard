/** Fetch NASA DONKI datasets while retaining prior or explicitly stale cache data. */
import { useState, useEffect, useCallback } from 'react'
import { fetchAllSpaceWeather, getDefaultDateRange } from '../services/api'

const EMPTY_DATA = { cme: [], cmeAnalysis: [], gst: [], flr: [] }

function hasData(data) {
  return Object.values(data).some((items) => Array.isArray(items) && items.length > 0)
}

function describeErrors(errors) {
  if (errors && Object.keys(errors).length) return Object.values(errors).join('; ')
  return null
}

function getFetchedAt(result) {
  if (result?._cachedAt) {
    const cachedAt = new Date(result._cachedAt)
    if (Number.isFinite(cachedAt.getTime())) return cachedAt
  }
  return new Date()
}

function selectDatasets(result) {
  return {
    cme: result.cme,
    cmeAnalysis: result.cmeAnalysis,
    gst: result.gst,
    flr: result.flr,
  }
}

function mergeDatasets(previous, result) {
  const received = selectDatasets(result)
  if (result.stale) return received
  const errors = result.errors ?? {}
  return Object.fromEntries(Object.entries(received).map(([dataset, items]) => [
    dataset,
    errors[dataset] ? previous[dataset] : items,
  ]))
}

export function useCMEData(dateRange) {
  const [data, setData] = useState(EMPTY_DATA)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [partialErrors, setPartialErrors] = useState({})
  const [lastFetched, setLastFetched] = useState(null)
  const [usingStaleCache, setUsingStaleCache] = useState(false)

  const startDate = dateRange?.startDate
  const endDate = dateRange?.endDate

  const refetch = useCallback(async () => {
    setLoading(true)
    setError(null)
    setPartialErrors({})
    try {
      const range = startDate && endDate
        ? { startDate, endDate }
        : getDefaultDateRange()
      const result = await fetchAllSpaceWeather(range)
      setData((previous) => mergeDatasets(previous, result))
      setUsingStaleCache(result.stale === true)
      setPartialErrors(result.stale ? {} : result.errors ?? {})
      setError(result.stale ? describeErrors(result.errors) ?? 'Showing the last cached NASA DONKI data.' : null)
      setLastFetched(getFetchedAt(result))
    } catch (err) {
      setError(describeErrors(err.errors) ?? err.message ?? 'Failed to fetch NASA DONKI data')
    } finally {
      setLoading(false)
    }
  }, [startDate, endDate])

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      setLoading(true)
      setError(null)
      setPartialErrors({})
      try {
        const range = startDate && endDate
          ? { startDate, endDate }
          : getDefaultDateRange()
        const result = await fetchAllSpaceWeather(range)
        if (!cancelled) {
          setData((previous) => mergeDatasets(previous, result))
          setUsingStaleCache(result.stale === true)
          setPartialErrors(result.stale ? {} : result.errors ?? {})
          setError(result.stale ? describeErrors(result.errors) ?? 'Showing the last cached NASA DONKI data.' : null)
          setLastFetched(getFetchedAt(result))
        }
      } catch (err) {
        if (!cancelled) {
          setError(describeErrors(err.errors) ?? err.message ?? 'Failed to fetch NASA DONKI data')
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => { cancelled = true }
  }, [startDate, endDate])

  const stale = usingStaleCache || Boolean(error && (hasData(data) || lastFetched))
  const status = loading
    ? 'loading'
    : error
      ? stale ? 'stale' : 'error'
      : Object.keys(partialErrors).length
        ? 'partial'
        : lastFetched
          ? 'success'
          : 'empty'

  return { data, loading, error, partialErrors, lastFetched, status, refetch }
}
