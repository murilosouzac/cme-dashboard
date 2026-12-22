import { describe, expect, it } from 'vitest'
import { matchAnalysis } from '../matchAnalysis'

describe('matchAnalysis', () => {
  it('returns the unique analysis with the exact associated CME identifier', () => {
    const exact = { associatedCMEID: 'CME-1', speed: 900 }
    expect(matchAnalysis([exact], 'CME-1', '2026-12-20T10:00:00Z')).toBe(exact)
  })

  it('does not infer a match from a nearby timestamp without an exact identifier', () => {
    const nearby = { time21_5: '2026-12-20T10:01:00Z', speed: 900 }
    expect(matchAnalysis([nearby], 'CME-1', '2026-12-20T10:00:00Z')).toBeUndefined()
  })

  it('does not select arbitrarily when multiple exact candidates exist', () => {
    const candidates = [
      { associatedCMEID: 'CME-1', speed: 800 },
      { associatedCMEID: 'CME-1', speed: 950 },
    ]
    expect(matchAnalysis(candidates, 'CME-1')).toBeUndefined()
  })

  it('returns undefined for malformed or empty input', () => {
    expect(matchAnalysis(null, 'CME-1')).toBeUndefined()
    expect(matchAnalysis([{ associatedCMEID: 'CME-1' }], '')).toBeUndefined()
  })
})
