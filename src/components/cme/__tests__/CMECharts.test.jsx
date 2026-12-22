import { describe, expect, it } from 'vitest'
import { buildSpeedData, buildTypeData } from '../../../utils/cmeChartData'

describe('CME chart data', () => {
  it('groups missing and unexpected classifications as unknown, not Slow', () => {
    expect(buildTypeData([
      { type: null },
      { type: '' },
      { type: 'unexpected' },
      { type: 'S' },
    ])).toEqual([
      { name: 'UNKNOWN', value: 3 },
      { name: 'S', value: 1 },
    ])
  })

  it('keeps speed samples as timestamped discrete observations and omits invalid values', () => {
    const points = buildSpeedData([
      { associatedCMEID: 'CME-2', time21_5: '2026-12-22T00:00:00Z', speed: 700.4 },
      { associatedCMEID: 'CME-1', time21_5: '2026-12-21T00:00:00Z', speed: 500 },
      { time21_5: '2026-12-20T00:00:00Z', speed: null },
      { time21_5: 'invalid', speed: 400 },
    ])

    expect(points.map(({ activityID, speed }) => [activityID, speed])).toEqual([
      ['CME-1', 500],
      ['CME-2', 700],
    ])
    expect(points.every(({ rawTime }) => Number.isFinite(rawTime))).toBe(true)
  })
})
