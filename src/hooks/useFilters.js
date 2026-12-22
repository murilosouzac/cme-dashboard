/**
 * useFilters — manages dashboard filter state.
 * Date range values are debounced before being sent to NASA; client-side
 * speed/type filters are also debounced before they are applied to every view.
 */
import { useState, useMemo, useCallback } from 'react'
import { getDefaultDateRange } from '../services/api'
import { filterCMEAnalysis as applyAnalysisFilters } from '../utils/filterCMEAnalysis'
import { useDebounce } from './useDebounce'

export function useFilters() {
  const defaultRange = getDefaultDateRange()

  const [startDate, setStartDate] = useState(defaultRange.startDate)
  const [endDate, setEndDate] = useState(defaultRange.endDate)
  const [minSpeed, setMinSpeed] = useState(0)
  const [cmeType, setCmeType] = useState('ALL')

  const debouncedStartDate = useDebounce(startDate, 500)
  const debouncedEndDate = useDebounce(endDate, 500)
  const debouncedMinSpeed = useDebounce(minSpeed, 300)

  const dateRange = useMemo(
    () => ({ startDate: debouncedStartDate, endDate: debouncedEndDate }),
    [debouncedStartDate, debouncedEndDate]
  )

  const filterCMEAnalysis = useCallback(
    (analysisList) => applyAnalysisFilters(analysisList, {
      minSpeed: debouncedMinSpeed,
      cmeType,
    }),
    [debouncedMinSpeed, cmeType]
  )

  return {
    startDate, setStartDate,
    endDate, setEndDate,
    minSpeed, setMinSpeed,
    cmeType, setCmeType,
    dateRange,
    hasActiveClientFilters: debouncedMinSpeed > 0 || cmeType !== 'ALL',
    filterCMEAnalysis,
  }
}
