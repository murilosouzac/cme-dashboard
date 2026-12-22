import { describe, expect, it } from 'vitest'
import { filterDashboardData } from '../filterDashboardData'
import { filterCMEAnalysis } from '../filterCMEAnalysis'

const cmes = [
  { activityID: 'CME-1', startTime: '2026-01-01T00:00:00Z' },
  { activityID: 'CME-2', startTime: '2026-01-02T00:00:00Z' },
  { activityID: 'CME-3', startTime: '2026-01-03T00:00:00Z' },
]
const analyses = [
  { associatedCMEID: 'CME-1', speed: 900, type: 'C' },
  { associatedCMEID: 'CME-2', speed: 300, type: 'C' },
]

describe('filterDashboardData', () => {
  it('keeps every CME without active client filters', () => {
    const result = filterDashboardData(cmes, analyses, (rows) => rows, false)
    expect(result.cme).toEqual(cmes)
    expect(result.cmeAnalysis).toEqual(analyses)
  })

  it('derives events from the same filtered analyses used by charts and indicators', () => {
    const result = filterDashboardData(
      cmes,
      analyses,
      (rows) => filterCMEAnalysis(rows, { minSpeed: 800 }),
      true
    )
    expect(result.cme.map(({ activityID }) => activityID)).toEqual(['CME-1'])
    expect(result.cmeAnalysis).toEqual([analyses[0]])
  })

  it('excludes CME records without a matching analysis when a client filter is active', () => {
    const result = filterDashboardData(cmes, analyses, (rows) => rows, true)
    expect(result.cme.map(({ activityID }) => activityID)).toEqual(['CME-1', 'CME-2'])
  })

  it('does not let a filter hide duplicate candidates and create a false unique match', () => {
    const duplicated = [
      { associatedCMEID: 'CME-1', speed: 900, type: 'C' },
      { associatedCMEID: 'CME-1', speed: 300, type: 'C' },
    ]
    const result = filterDashboardData(
      [cmes[0]],
      duplicated,
      (rows) => filterCMEAnalysis(rows, { minSpeed: 800 }),
      true
    )

    expect(result.cme).toEqual([])
    expect(result.cmeAnalysis).toEqual([duplicated[0]])
  })
})
