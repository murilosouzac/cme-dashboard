/**
 * Filter CME analyses by the active speed threshold and DONKI type.
 * Missing or invalid speeds do not satisfy a positive minimum-speed filter.
 */
export function filterCMEAnalysis(analysisList, { minSpeed = 0, cmeType = 'ALL' } = {}) {
  if (!Array.isArray(analysisList)) return []

  const speedThreshold = Number(minSpeed) || 0
  return analysisList.filter((analysis) => {
    if (!analysis || typeof analysis !== 'object') return false

    if (speedThreshold > 0) {
      const speed = Number(analysis.speed)
      if (analysis.speed == null || !Number.isFinite(speed) || speed < speedThreshold) {
        return false
      }
    }

    if (cmeType !== 'ALL' && analysis.type !== cmeType) return false
    return true
  })
}
