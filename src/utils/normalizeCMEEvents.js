function nullableString(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

function finiteNumber(value) {
  if (value == null || value === '') return null
  const number = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(number) ? number : null
}

/**
 * Convert NASA DONKI records into the persisted cme_events shape.
 * Only a unique exact associatedCMEID match is accepted; time proximity is
 * intentionally not used because it can silently join different events.
 */
export function normalizeCMEEvents(cmeEvents, analyses = []) {
  if (!Array.isArray(cmeEvents)) return []
  const analysisById = new Map()

  if (Array.isArray(analyses)) {
    for (const analysis of analyses) {
      const id = nullableString(analysis?.associatedCMEID)
      if (!id) continue
      const matches = analysisById.get(id) ?? []
      matches.push(analysis)
      analysisById.set(id, matches)
    }
  }

  return cmeEvents.flatMap((event) => {
    const activityId = nullableString(event?.activityID)
    const startTime = nullableString(event?.startTime)
    if (!activityId || !startTime || Number.isNaN(Date.parse(startTime))) return []

    const candidates = analysisById.get(activityId) ?? []
    const analysis = candidates.length === 1 ? candidates[0] : null
    const activeRegion = finiteNumber(event.activeRegionNum)

    return [{
      activity_id: activityId,
      start_time: startTime,
      source_location: nullableString(event.sourceLocation),
      active_region_num: Number.isInteger(activeRegion) ? activeRegion : null,
      link: nullableString(event.link),
      note: nullableString(event.note),
      catalog: nullableString(event.catalog),
      speed: finiteNumber(analysis?.speed),
      half_angle: finiteNumber(analysis?.halfAngle),
      cme_type: nullableString(analysis?.type),
    }]
  })
}
