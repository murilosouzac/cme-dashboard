import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useCMEData } from '../useCMEData'
import { fetchAllSpaceWeather } from '../../services/api'

vi.mock('../../services/api', async (importOriginal) => {
  const actual = await importOriginal()
  return { ...actual, fetchAllSpaceWeather: vi.fn() }
})

const result = (cme) => ({ cme, cmeAnalysis: [], gst: [], flr: [], errors: {} })

beforeEach(() => vi.clearAllMocks())

describe('useCMEData', () => {
  it('keeps the last successful data and reports stale state when refresh fails', async () => {
    fetchAllSpaceWeather
      .mockResolvedValueOnce(result([{ activityID: 'CME-1' }]))
      .mockRejectedValueOnce(new Error('network unavailable'))

    const { result: hook } = renderHook(() => useCMEData({ startDate: '2026-01-01', endDate: '2026-01-02' }))
    await waitFor(() => expect(hook.current.status).toBe('success'))
    const lastFetched = hook.current.lastFetched

    await act(async () => {
      await hook.current.refetch()
    })

    expect(hook.current.data.cme).toEqual([{ activityID: 'CME-1' }])
    expect(hook.current.lastFetched).toBe(lastFetched)
    expect(hook.current.status).toBe('stale')
    expect(hook.current.error).toContain('network unavailable')
  })

  it('marks a successful result with failed sibling sources as partial', async () => {
    fetchAllSpaceWeather.mockResolvedValueOnce({
      ...result([]),
      errors: { flr: 'FLR request failed (HTTP 503)' },
    })

    const { result: hook } = renderHook(() => useCMEData({ startDate: '2026-01-01', endDate: '2026-01-02' }))
    await waitFor(() => expect(hook.current.status).toBe('partial'))
    expect(hook.current.partialErrors).toHaveProperty('flr')
    expect(hook.current.data.cme).toEqual([])
  })

  it('retains the previous dataset when that source fails during a partial refresh', async () => {
    fetchAllSpaceWeather
      .mockResolvedValueOnce({
        cme: [{ activityID: 'CME-1' }],
        cmeAnalysis: [],
        gst: [],
        flr: [{ flrID: 'FLR-1' }],
        errors: {},
      })
      .mockResolvedValueOnce({
        cme: [],
        cmeAnalysis: [],
        gst: [],
        flr: [],
        errors: { cme: 'CME request failed (HTTP 503)' },
      })

    const { result: hook } = renderHook(() => useCMEData({ startDate: '2026-01-01', endDate: '2026-01-02' }))
    await waitFor(() => expect(hook.current.status).toBe('success'))

    await act(async () => hook.current.refetch())

    expect(hook.current.status).toBe('partial')
    expect(hook.current.data.cme).toEqual([{ activityID: 'CME-1' }])
    expect(hook.current.data.flr).toEqual([])
  })

  it('does not retain a failed source from a different date range', async () => {
    fetchAllSpaceWeather
      .mockResolvedValueOnce(result([{ activityID: 'CME-OLD' }]))
      .mockResolvedValueOnce({
        ...result([]),
        errors: { cme: 'CME request failed (HTTP 503)' },
      })

    const { result: hook, rerender } = renderHook(
      ({ range }) => useCMEData(range),
      { initialProps: { range: { startDate: '2026-01-01', endDate: '2026-01-02' } } }
    )
    await waitFor(() => expect(hook.current.status).toBe('success'))

    rerender({ range: { startDate: '2026-02-01', endDate: '2026-02-02' } })

    await waitFor(() => expect(hook.current.status).toBe('partial'))
    expect(hook.current.data.cme).toEqual([])
  })

  it('ignores an older manual refresh after the requested date range changes', async () => {
    let resolveOld
    let resolveNew
    fetchAllSpaceWeather
      .mockResolvedValueOnce(result([{ activityID: 'CME-INITIAL' }]))
      .mockReturnValueOnce(new Promise((resolve) => { resolveOld = resolve }))
      .mockReturnValueOnce(new Promise((resolve) => { resolveNew = resolve }))

    const { result: hook, rerender } = renderHook(
      ({ range }) => useCMEData(range),
      { initialProps: { range: { startDate: '2026-01-01', endDate: '2026-01-02' } } }
    )
    await waitFor(() => expect(hook.current.status).toBe('success'))

    await act(async () => { void hook.current.refetch() })
    rerender({ range: { startDate: '2026-02-01', endDate: '2026-02-02' } })
    await waitFor(() => expect(fetchAllSpaceWeather).toHaveBeenCalledTimes(3))

    await act(async () => resolveNew(result([{ activityID: 'CME-NEW-RANGE' }])))
    await waitFor(() => expect(hook.current.data.cme).toEqual([{ activityID: 'CME-NEW-RANGE' }]))

    await act(async () => resolveOld(result([{ activityID: 'CME-OLD-REFRESH' }])))
    expect(hook.current.data.cme).toEqual([{ activityID: 'CME-NEW-RANGE' }])
  })
})
