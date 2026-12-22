import { describe, expect, it } from 'vitest'
import { filterCMEAnalysis } from '../filterCMEAnalysis'

const analyses = [
  { id: 'fast-common', speed: 900, type: 'C' },
  { id: 'slow-common', speed: 300, type: 'C' },
  { id: 'fast-rare', speed: 1100, type: 'R' },
  { id: 'unknown-speed', speed: null, type: 'C' },
  { id: 'invalid-speed', speed: 'unknown', type: 'C' },
  null,
]

describe('filterCMEAnalysis', () => {
  it('returns every valid analysis when no filters are active', () => {
    expect(filterCMEAnalysis(analyses).map(({ id }) => id)).toEqual([
      'fast-common', 'slow-common', 'fast-rare', 'unknown-speed', 'invalid-speed',
    ])
  })

  it('filters by minimum speed and excludes missing or invalid speeds', () => {
    expect(filterCMEAnalysis(analyses, { minSpeed: 800 }).map(({ id }) => id)).toEqual([
      'fast-common', 'fast-rare',
    ])
  })

  it('filters by type without inventing a category for missing values', () => {
    expect(filterCMEAnalysis(analyses, { cmeType: 'C' }).map(({ id }) => id)).toEqual([
      'fast-common', 'slow-common', 'unknown-speed', 'invalid-speed',
    ])
  })

  it('combines speed and type with AND semantics', () => {
    expect(filterCMEAnalysis(analyses, { minSpeed: 800, cmeType: 'C' }).map(({ id }) => id)).toEqual([
      'fast-common',
    ])
  })

  it('returns an empty array for a non-array input', () => {
    expect(filterCMEAnalysis(null)).toEqual([])
  })
})
