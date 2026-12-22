/**
 * Return a CMEAnalysis record only when associatedCMEID identifies exactly one
 * candidate. Temporal proximity is deliberately excluded: two independent
 * events can occur close together, so timestamps alone are not an auditable
 * association key.
 */
export function matchAnalysis(analysisList, activityID, startTime) {
  void startTime // retained as a third argument for existing call-site compatibility
  if (!Array.isArray(analysisList) || !analysisList.length || !activityID) return undefined

  const candidates = analysisList.filter((analysis) => analysis?.associatedCMEID === activityID)
  return candidates.length === 1 ? candidates[0] : undefined
}
