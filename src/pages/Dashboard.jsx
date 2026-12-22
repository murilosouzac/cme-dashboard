/**
 * Dashboard — main page of the Solar CME Monitor.
 *
 * Layout:
 *   1. Page header with title + last-updated timestamp + refresh button
 *   2. Summary stats (CMEStats)
 *   3. Filter controls (CMEFilters)
 *   4. CME event grid (CMEList)
 *
 * CME history persistence is handled by a scheduled server-side Edge Function.
 * The browser only reads the public CME history and never writes to the database.
 */
import { lazy, Suspense, useMemo } from 'react'
import { RefreshCw } from 'lucide-react'
import CMEStats from '../components/cme/CMEStats'
import CMEList from '../components/cme/CMEList'
import CMEFilters from '../components/cme/CMEFilters'
import { useCMEData } from '../hooks/useCMEData'
import { useFilters } from '../hooks/useFilters'
import { formatDateTime } from '../utils/formatters'
import { filterDashboardData } from '../utils/filterDashboardData'

const CMECharts = lazy(() => import('../components/cme/CMECharts'))

export default function Dashboard() {
  const {
    startDate, setStartDate,
    endDate,   setEndDate,
    minSpeed,  setMinSpeed,
    cmeType,   setCmeType,
    dateRange,
    hasActiveClientFilters,
    filterCMEAnalysis,
  } = useFilters()

  const {
    data, loading, error, partialErrors, lastFetched, status, refetch,
  } = useCMEData(dateRange)

  // Apply client-side filters to analysis data (speed/type filters)
  // Date filter is applied server-side via API params
  const { cme: filteredCME, cmeAnalysis: filteredAnalysis } = useMemo(
    () => filterDashboardData(data.cme, data.cmeAnalysis, filterCMEAnalysis, hasActiveClientFilters),
    [data.cme, data.cmeAnalysis, filterCMEAnalysis, hasActiveClientFilters]
  )

  const filteredDashboardData = useMemo(() => ({
    ...data,
    cme: filteredCME,
    cmeAnalysis: filteredAnalysis,
  }), [data, filteredCME, filteredAnalysis])

  const cmeError = partialErrors.cme ?? (status === 'error' || status === 'stale' ? error : null)
  const failedSources = Object.keys(partialErrors)
  const sourceLabels = {
    cme: 'CME',
    cmeAnalysis: 'CME analysis',
    gst: 'geomagnetic storms',
    flr: 'solar flares',
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">

      {/* ── Page Header ── */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-white">Space Weather Dashboard</h2>
          <p className="text-slate-400 mt-1 text-sm">
            Real-time Coronal Mass Ejection data from NASA DONKI
          </p>
        </div>
        <div className="flex items-center gap-3">

          {/* Last successful data refresh */}
          {lastFetched && (
            <div className="hidden sm:block text-right">
              <p className="text-xs text-slate-500">
                Updated {formatDateTime(lastFetched.toISOString())}
              </p>
            </div>
          )}

          <button
            id="btn-refresh"
            type="button"
            onClick={refetch}
            disabled={loading}
            className="
              flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium
              bg-amber-500/10 border border-amber-400/20 text-amber-400
              hover:bg-amber-500/20 transition-all duration-200
              disabled:opacity-50 disabled:cursor-not-allowed
            "
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} aria-hidden="true" />
            Refresh
          </button>
        </div>
      </div>

      {(status === 'error' || status === 'stale') && (
        <div role="alert" className="rounded-lg border border-red-400/20 bg-red-500/5 p-3 text-sm text-red-300">
          {status === 'stale' && lastFetched
            ? `Refresh failed. Showing the last successful data from ${formatDateTime(lastFetched.toISOString())}. `
            : 'NASA DONKI could not be reached. '}
          {error}
        </div>
      )}
      {status === 'partial' && (
        <div role="status" className="rounded-lg border border-amber-400/20 bg-amber-500/5 p-3 text-sm text-amber-300">
          Some NASA DONKI sources could not be refreshed ({failedSources.map((source) => sourceLabels[source] ?? source).join(', ')}). Displayed values may be incomplete.
        </div>
      )}

      {/* ── Stats ── */}
      <CMEStats data={filteredDashboardData} />

      {/* ── Charts ── */}
      {filteredAnalysis.length > 0 && (
        <Suspense fallback={<div aria-hidden="true" className="min-h-56" />}>
          <CMECharts cmeAnalysis={filteredAnalysis} />
        </Suspense>
      )}

      {/* ── Filters ── */}
      <section
        aria-label="Data filters"
        className="rounded-xl border border-slate-800 bg-slate-900/30 p-4"
      >
        <h3 className="text-sm font-semibold text-slate-300 mb-4">Filters</h3>
        <CMEFilters
          startDate={startDate}
          endDate={endDate}
          minSpeed={minSpeed}
          cmeType={cmeType}
          onStartDate={setStartDate}
          onEndDate={setEndDate}
          onMinSpeed={setMinSpeed}
          onCmeType={setCmeType}
        />
      </section>

      {/* ── CME Event Grid ── */}
      <section aria-label="CME events">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-lg font-semibold text-white">
            CME Events
            {!loading && filteredCME.length > 0 && (
              <span className="ml-2 text-base font-normal text-slate-400">
                ({filteredCME.length})
              </span>
            )}
          </h3>
        </div>
        <CMEList
          cmeData={filteredCME}
          cmeAnalysis={filteredAnalysis}
          loading={loading}
          error={cmeError}
        />
      </section>

    </div>
  )
}
