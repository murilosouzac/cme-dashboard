import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import CMEStats from '../CMEStats'

describe('CMEStats', () => {
  it('counts uniquely associated CMEs instead of raw or ambiguous analysis rows', () => {
    render(
      <CMEStats
        data={{
          cme: [
            { activityID: 'CME-1', startTime: '2026-01-01T00:00:00Z' },
            { activityID: 'CME-2', startTime: '2026-01-02T00:00:00Z' },
          ],
          cmeAnalysis: [
            { associatedCMEID: 'CME-1', speed: 900 },
            { associatedCMEID: 'CME-1', speed: 950 },
            { associatedCMEID: 'CME-2', speed: 600 },
          ],
          gst: [],
          flr: [],
        }}
      />
    )

    expect(screen.getByText('1 with analysis')).toBeInTheDocument()
  })
})
