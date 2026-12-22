import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useSupabaseCME, sanitizeCMEHistorySearch } from '../useSupabase'

const { query, mockSupabase } = vi.hoisted(() => {
  const query = {}
  query.select = vi.fn(() => query)
  query.or = vi.fn(() => query)
  query.order = vi.fn(() => query)
  query.range = vi.fn()
  return { query, mockSupabase: { from: vi.fn(() => query) } }
})

vi.mock('../../services/supabase', () => ({
  supabase: mockSupabase,
  isSupabaseConfigured: () => true,
}))

beforeEach(() => {
  vi.clearAllMocks()
  query.range.mockReset()
})

describe('useSupabaseCME history queries', () => {
  it('searches across the database before pagination and orders results on the server', async () => {
    const oldMatch = { id: 'row-old', activity_id: 'CME-OLD', start_time: '2020-01-01T00:00:00Z' }
    query.range.mockResolvedValueOnce({ data: [oldMatch], error: null })

    const { result } = renderHook(() => useSupabaseCME({
      searchTerm: 'CME-OLD',
      sortKey: 'speed',
      sortDir: 'asc',
    }))

    await waitFor(() => expect(result.current.records).toEqual([oldMatch]))
    expect(query.or).toHaveBeenCalledWith(
      'activity_id.ilike.%CME-OLD%,cme_type.ilike.%CME-OLD%,source_location.ilike.%CME-OLD%'
    )
    expect(query.order).toHaveBeenNthCalledWith(1, 'speed', { ascending: true, nullsFirst: false })
    expect(query.range).toHaveBeenCalledWith(0, 49)
  })

  it('continues paging through the same server-side search and avoids duplicate rows', async () => {
    const firstPage = Array.from({ length: 50 }, (_, index) => ({
      id: `row-${index + 1}`,
      activity_id: `CME-${index + 1}`,
    }))
    const second = { id: 'row-51', activity_id: 'CME-51' }
    query.range
      .mockResolvedValueOnce({ data: firstPage, error: null })
      .mockResolvedValueOnce({ data: [firstPage[0], second], error: null })

    const { result } = renderHook(() => useSupabaseCME({ searchTerm: 'CME' }))
    await waitFor(() => expect(result.current.records).toEqual(firstPage))

    await act(async () => result.current.loadMore())
    await waitFor(() => expect(result.current.records).toHaveLength(51))
    expect(result.current.records.at(-1)).toEqual(second)
    expect(query.range).toHaveBeenNthCalledWith(2, 50, 99)
    expect(query.or).toHaveBeenCalledTimes(2)
  })

  it('removes characters that could alter the PostgREST filter expression', () => {
    expect(sanitizeCMEHistorySearch('CME-1),source_location.eq.*,')).toBe('CME-1source_location.eq.')
  })
})
