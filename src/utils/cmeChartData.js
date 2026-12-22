import { formatDate } from './formatters'

export const CME_CHART_TYPE_LABELS = {
  S: 'Slow',
  C: 'Common',
  O: 'Occasional',
  R: 'Rare',
  ER: 'Extremely Rare',
  UNKNOWN: 'Unknown / unclassified',
}

export function buildSpeedData(cmeAnalysis) {
  if (!Array.isArray(cmeAnalysis)) return []
  return cmeAnalysis
    .filter((analysis) => analysis?.speed != null && analysis.speed !== '' && Number.isFinite(Number(analysis.speed)) && analysis.time21_5)
    .map((analysis) => ({
      activityID: analysis.associatedCMEID ?? analysis.id ?? '—',
      date: formatDate(analysis.time21_5),
      speed: Math.round(analysis.speed),
      rawTime: new Date(analysis.time21_5).getTime(),
    }))
    .filter((analysis) => Number.isFinite(analysis.rawTime))
    .sort((a, b) => a.rawTime - b.rawTime)
}

export function buildTypeData(cmeAnalysis) {
  const counts = {}
  if (!Array.isArray(cmeAnalysis)) return []
  cmeAnalysis.forEach((analysis) => {
    const rawType = typeof analysis?.type === 'string' ? analysis.type.trim().toUpperCase() : ''
    const type = Object.prototype.hasOwnProperty.call(CME_CHART_TYPE_LABELS, rawType) ? rawType : 'UNKNOWN'
    counts[type] = (counts[type] ?? 0) + 1
  })
  return Object.entries(counts).map(([name, value]) => ({ name, value }))
}
