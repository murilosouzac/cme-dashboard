function nullableString(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

function finiteNumber(value) {
  if (value == null || value === '') return null
  const number = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(number) ? number : null
}

const OPTIONAL_FIELDS = [
  'source_location',
  'active_region_num',
  'link',
  'note',
  'catalog',
  'speed',
  'half_angle',
  'cme_type',
]

function completenessScore(record) {
  return OPTIONAL_FIELDS.reduce((score, field) => score + Number(record[field] != null), 0)
}

function mergeComplementaryFields(preferred, fallback) {
  const merged = { ...preferred }
  for (const field of OPTIONAL_FIELDS) {
    if (merged[field] == null && fallback[field] != null) merged[field] = fallback[field]
  }
  return merged
}

/**
 * Convert NASA DONKI records into the persisted cme_events shape.
 * Only a unique exact associatedCMEID match is accepted; time proximity is
 * intentionally not used because it can silently join different events.
 * Duplicate activityIDs are collapsed before batch upsert: the most complete
 * row wins conflicts, while non-conflicting optional fields are merged.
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

  const rowsByActivityId = new Map()
  for (const event of cmeEvents) {
    const activityId = nullableString(event?.activityID)
    const startTime = nullableString(event?.startTime)
    if (!activityId || !startTime || Number.isNaN(Date.parse(startTime))) continue

    const candidates = analysisById.get(activityId) ?? []
    const analysis = candidates.length === 1 ? candidates[0] : null
    const activeRegion = finiteNumber(event.activeRegionNum)
    const row = {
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
    }

    const existing = rowsByActivityId.get(activityId)
    if (!existing) {
      rowsByActivityId.set(activityId, row)
    } else {
      const preferred = completenessScore(row) > completenessScore(existing) ? row : existing
      const fallback = preferred === row ? existing : row
      rowsByActivityId.set(activityId, mergeComplementaryFields(preferred, fallback))
    }
  }

  return [...rowsByActivityId.values()]
}
