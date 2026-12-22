import { describe, expect, it } from 'vitest'
import { normalizeCMEEvents } from '../normalizeCMEEvents'

describe('normalizeCMEEvents', () => {
  it('maps a CME and its unique exact analysis match to database columns', () => {
    const rows = normalizeCMEEvents([
      {
        activityID: 'CME-1',
        startTime: '2026-12-20T10:00:00Z',
        sourceLocation: 'N14W28',
        activeRegionNum: 14200,
        link: 'https://example.test/cme-1',
      },
    ], [
      { associatedCMEID: 'CME-1', speed: 900, halfAngle: 45, type: 'C' },
    ])

    expect(rows).toEqual([{
      activity_id: 'CME-1',
      start_time: '2026-12-20T10:00:00Z',
      source_location: 'N14W28',
      active_region_num: 14200,
      link: 'https://example.test/cme-1',
      note: null,
      catalog: null,
      speed: 900,
      half_angle: 45,
      cme_type: 'C',
    }])
  })

  it('does not use temporal proximity when the exact identifier is missing', () => {
    const rows = normalizeCMEEvents([
      { activityID: 'CME-1', startTime: '2026-12-20T10:00:00Z' },
    ], [
      { time21_5: '2026-12-20T10:01:00Z', speed: 900, type: 'S' },
    ])

    expect(rows[0]).toMatchObject({ speed: null, half_angle: null, cme_type: null })
  })

  it('does not choose between duplicate exact analysis candidates', () => {
    const rows = normalizeCMEEvents([
      { activityID: 'CME-1', startTime: '2026-12-20T10:00:00Z' },
    ], [
      { associatedCMEID: 'CME-1', speed: 800, type: 'S' },
      { associatedCMEID: 'CME-1', speed: 950, type: 'F' },
    ])

    expect(rows[0]).toMatchObject({ speed: null, cme_type: null })
  })

  it('deduplicates repeated activity IDs and keeps the most complete event', () => {
    const rows = normalizeCMEEvents([
      { activityID: 'CME-1', startTime: '2026-12-20T10:00:00Z' },
      {
        activityID: 'CME-1',
        startTime: '2026-12-20T10:00:00Z',
        sourceLocation: 'N14W28',
        activeRegionNum: 14200,
        link: 'https://example.test/cme-1',
      },
    ])

    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      activity_id: 'CME-1',
      source_location: 'N14W28',
      active_region_num: 14200,
      link: 'https://example.test/cme-1',
    })
  })

  it('merges complementary fields when duplicate activity IDs have equal completeness', () => {
    const rows = normalizeCMEEvents([
      { activityID: 'CME-1', startTime: '2026-12-20T10:00:00Z', sourceLocation: 'N14W28' },
      { activityID: 'CME-1', startTime: '2026-12-20T10:00:00Z', link: 'https://example.test/cme-1' },
    ])

    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      source_location: 'N14W28',
      link: 'https://example.test/cme-1',
    })
  })

  it('keeps the preferred non-null value when duplicate fields conflict', () => {
    const rows = normalizeCMEEvents([
      { activityID: 'CME-1', startTime: '2026-12-20T10:00:00Z', sourceLocation: 'N14W28' },
      { activityID: 'CME-1', startTime: '2026-12-20T10:00:00Z', sourceLocation: 'S03E12' },
    ])

    expect(rows).toHaveLength(1)
    expect(rows[0].source_location).toBe('N14W28')
  })

  it('keeps the first timestamp when duplicate activity IDs have equal completeness', () => {
    const rows = normalizeCMEEvents([
      { activityID: 'CME-1', startTime: '2026-12-20T10:00:00Z', sourceLocation: 'N14W28' },
      { activityID: 'CME-1', startTime: '2026-12-20T10:05:00Z', sourceLocation: 'N14W28' },
    ])

    expect(rows).toHaveLength(1)
    expect(rows[0].start_time).toBe('2026-12-20T10:00:00Z')
  })

  it('drops records without stable identifiers or parseable timestamps', () => {
    expect(normalizeCMEEvents([
      { activityID: '', startTime: '2026-12-20T10:00:00Z' },
      { activityID: 'CME-2', startTime: 'not-a-date' },
      null,
    ])).toEqual([])
  })

  it('rejects non-finite analysis values and non-integer active regions', () => {
    const rows = normalizeCMEEvents([
      { activityID: 'CME-1', startTime: '2026-12-20T10:00:00Z', activeRegionNum: 4.5 },
    ], [{ associatedCMEID: 'CME-1', speed: Infinity, halfAngle: 'not numeric', type: ' ' }])

    expect(rows[0]).toMatchObject({ active_region_num: null, speed: null, half_angle: null, cme_type: null })
  })
})
