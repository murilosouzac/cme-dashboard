import { matchAnalysis } from './matchAnalysis'

/**
 * Apply client-side speed/type filters once and derive the matching CME set.
 * Association uniqueness is checked against the complete source dataset before
 * filters are applied, so filtering cannot hide duplicate candidate analyses.
 * With no active filters, CME records without an analysis remain visible.
 */
export function filterDashboardData(cmeList, analysisList, filterAnalysis, filtersActive) {
  const allCME = Array.isArray(cmeList) ? cmeList : []
  const allAnalysis = Array.isArray(analysisList) ? analysisList : []
  const filteredAnalysis = filterAnalysis(allAnalysis)
  const filteredCME = !filtersActive
    ? allCME
    : allCME.filter((cme) => {
        const uniqueSourceAnalysis = matchAnalysis(allAnalysis, cme.activityID, cme.startTime)
        return uniqueSourceAnalysis !== undefined && filteredAnalysis.includes(uniqueSourceAnalysis)
      })

  return { cme: filteredCME, cmeAnalysis: filteredAnalysis }
}
