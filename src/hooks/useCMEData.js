/** Fetch NASA DONKI datasets while retaining only same-range or explicitly stale data. */
import { useState, useEffect, useCallback, useRef } from 'react'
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
  const [fallbackRange] = useState(getDefaultDateRange)
  const startDate = dateRange?.startDate && dateRange?.endDate ? dateRange.startDate : fallbackRange.startDate
  const endDate = dateRange?.startDate && dateRange?.endDate ? dateRange.endDate : fallbackRange.endDate
  const rangeKey = JSON.stringify([startDate, endDate])
  const requestVersion = useRef(0)
  const [state, setState] = useState({
    rangeKey: null,
    data: EMPTY_DATA,
    loading: true,
    error: null,
    partialErrors: {},
    lastFetched: null,
    usingStaleCache: false,
  })

  const refetch = useCallback(async () => {
    const requestId = ++requestVersion.current
    const range = { startDate, endDate }

    setState((previous) => {
      if (requestId !== requestVersion.current) return previous
      const sameRange = previous.rangeKey === rangeKey
      return {
        rangeKey,
        data: sameRange ? previous.data : EMPTY_DATA,
        loading: true,
        error: null,
        partialErrors: {},
        lastFetched: sameRange ? previous.lastFetched : null,
        usingStaleCache: sameRange ? previous.usingStaleCache : false,
      }
    })

    try {
      const result = await fetchAllSpaceWeather(range)
      setState((previous) => {
        if (requestId !== requestVersion.current) return previous
        const previousData = previous.rangeKey === rangeKey ? previous.data : EMPTY_DATA
        return {
          rangeKey,
          data: mergeDatasets(previousData, result),
          loading: false,
          error: result.stale
            ? describeErrors(result.errors) ?? 'Showing the last cached NASA DONKI data.'
            : null,
          partialErrors: result.stale ? {} : result.errors ?? {},
          lastFetched: getFetchedAt(result),
          usingStaleCache: result.stale === true,
        }
      })
    } catch (err) {
      setState((previous) => {
        if (requestId !== requestVersion.current) return previous
        return {
          ...previous,
          rangeKey,
          loading: false,
          error: describeErrors(err?.errors) ?? err?.message ?? 'Failed to fetch NASA DONKI data',
        }
      })
    }
  }, [startDate, endDate, rangeKey])

  useEffect(() => {
    void refetch()
    return () => {
      requestVersion.current += 1
    }
  }, [refetch])

  const isCurrentRange = state.rangeKey === rangeKey
  const data = isCurrentRange ? state.data : EMPTY_DATA
  const loading = !isCurrentRange || state.loading
  const error = isCurrentRange ? state.error : null
  const partialErrors = isCurrentRange ? state.partialErrors : {}
  const lastFetched = isCurrentRange ? state.lastFetched : null
  const stale = isCurrentRange && (
    state.usingStaleCache || Boolean(error && (hasData(data) || lastFetched))
  )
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
