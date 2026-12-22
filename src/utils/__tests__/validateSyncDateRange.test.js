import { describe, expect, it } from 'vitest'
import { isValidISODate, isValidSyncDateRange } from '../validateSyncDateRange'

describe('isValidISODate', () => {
  it('accepts real UTC calendar dates and rejects malformed or impossible dates', () => {
    expect(isValidISODate('2026-02-28')).toBe(true)
    expect(isValidISODate('2026-02-30')).toBe(false)
    expect(isValidISODate('2026/02/28')).toBe(false)
    expect(isValidISODate(null)).toBe(false)
  })
})

describe('isValidSyncDateRange', () => {
  it('accepts a single day and the maximum inclusive date count', () => {
    expect(isValidSyncDateRange('2026-12-22', '2026-12-22', 31)).toBe(true)
    expect(isValidSyncDateRange('2026-12-01', '2026-12-31', 31)).toBe(true)
  })

  it('rejects reversed ranges and windows that exceed the inclusive date limit', () => {
    expect(isValidSyncDateRange('2026-12-01', '2026-12-32', 31)).toBe(false)
    expect(isValidSyncDateRange('2026-12-31', '2026-12-01', 31)).toBe(false)
    expect(isValidSyncDateRange('2026-12-01', '2027-01-01', 31)).toBe(false)
  })

  it('rejects invalid maximum date counts', () => {
    expect(isValidSyncDateRange('2026-12-01', '2026-12-01', 0)).toBe(false)
    expect(isValidSyncDateRange('2026-12-01', '2026-12-01', 1.5)).toBe(false)
  })
})
