import { matchAnalysis } from './matchAnalysis'

/**
 * Apply client-side speed/type filters once and derive the matching CME set.
 * With no active filters, CME records without an analysis remain visible.
 */
export function filterDashboardData(cmeList, analysisList, filterAnalysis, filtersActive) {
  const filteredAnalysis = filterAnalysis(analysisList)
  const filteredCME = !filtersActive
    ? (Array.isArray(cmeList) ? cmeList : [])
    : (Array.isArray(cmeList) ? cmeList : []).filter((cme) =>
        matchAnalysis(filteredAnalysis, cme.activityID, cme.startTime)
      )

  return { cme: filteredCME, cmeAnalysis: filteredAnalysis }
}
