const DAY_MS = 86_400_000

/** @param {unknown} value @returns {value is string} */
export function isValidISODate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const parsed = new Date(`${value}T00:00:00.000Z`)
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
}

/** Check an ordered, inclusive UTC date window against its maximum date count. */
export function isValidSyncDateRange(startDate, endDate, maxDateCount = 31) {
  if (!isValidISODate(startDate) || !isValidISODate(endDate)) return false
  if (!Number.isInteger(maxDateCount) || maxDateCount < 1 || startDate > endDate) return false

  const inclusiveDateCount =
    (Date.parse(`${endDate}T00:00:00.000Z`) - Date.parse(`${startDate}T00:00:00.000Z`)) / DAY_MS + 1
  return inclusiveDateCount <= maxDateCount
}
