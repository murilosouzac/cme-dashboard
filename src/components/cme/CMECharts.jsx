/**
 * CMECharts — visualizes CME analysis data with two Recharts charts.
 *
 * Charts:
 *   1. Speed Over Time — discrete CME speed observations (km/s) vs. event date.
 *   2. Type Distribution — PieChart breakdown including unknown classifications.
 *
 * Renders nothing (null) when cmeAnalysis is empty or undefined.
 */
import {
  ResponsiveContainer,
  ScatterChart,
  Scatter,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  PieChart,
  Pie,
  Cell,
  Legend,
} from 'recharts'
import { formatSpeed } from '../../utils/formatters'
import { buildSpeedData, buildTypeData, CME_CHART_TYPE_LABELS } from '../../utils/cmeChartData'

// ─── Chart theme tokens (matches the dark UI palette) ────────────────────────
const GRID_COLOR   = '#1e293b'
const AXIS_COLOR   = '#64748b'
const TOOLTIP_BG   = '#0f172a'
const TOOLTIP_BORDER = '#334155'

// ─── CME type → hex color (dark-mode safe) ───────────────────────────────────
const TYPE_COLORS = {
  S:  '#4ade80', // green-400
  C:  '#facc15', // yellow-400
  O:  '#fb923c', // orange-400
  R:  '#f87171', // red-400
  ER: '#c084fc', // purple-400
}

// ─── Custom Tooltips ──────────────────────────────────────────────────────────

function SpeedTooltip({ active, payload }) {
  if (!active || !payload?.length) return null
  const d = payload[0].payload
  return (
    <div
      style={{
        background: TOOLTIP_BG,
        border: `1px solid ${TOOLTIP_BORDER}`,
        borderRadius: 8,
        padding: '10px 14px',
        fontSize: 12,
        color: '#cbd5e1',
      }}
    >
      <p style={{ color: '#f59e0b', fontWeight: 600, marginBottom: 4 }}>
        {d.activityID}
      </p>
      <p>Date: {d.date}</p>
      <p>Speed: <strong style={{ color: '#f59e0b' }}>{formatSpeed(d.speed)}</strong></p>
    </div>
  )
}

function PieTooltip({ active, payload }) {
  if (!active || !payload?.length) return null
  const { name, value, percent } = payload[0]
  return (
    <div
      style={{
        background: TOOLTIP_BG,
        border: `1px solid ${TOOLTIP_BORDER}`,
        borderRadius: 8,
        padding: '10px 14px',
        fontSize: 12,
        color: '#cbd5e1',
      }}
    >
      <p style={{ fontWeight: 600, marginBottom: 4 }}>{CME_CHART_TYPE_LABELS[name] ?? name}</p>
      <p>Count: <strong>{value}</strong></p>
      <p>Share: <strong>{(percent * 100).toFixed(1)}%</strong></p>
    </div>
  )
}

// ─── Component ────────────────────────────────────────────────────────────────

/**
 * @param {{ cmeAnalysis: Array }} props
 */
export default function CMECharts({ cmeAnalysis }) {
  if (!cmeAnalysis?.length) return null

  const speedData = buildSpeedData(cmeAnalysis)
  const typeData  = buildTypeData(cmeAnalysis)

  return (
    <section aria-label="CME data charts" className="grid grid-cols-1 lg:grid-cols-2 gap-6">

      {/* ── Speed Over Time ── */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/30 p-5">
        <h3 className="text-sm font-semibold text-slate-300 mb-1">
          CME Speed Over Time
        </h3>
        <p className="text-xs text-slate-500 mb-4">One point per event; speed in km/s and date in UTC</p>
        {speedData.length === 0 ? (
          <p className="text-xs text-slate-600 py-8 text-center">No speed data available</p>
        ) : (
          <div role="img" aria-label="Scatter plot of individual CME speed measurements in kilometers per second over event date in UTC">
            <ResponsiveContainer width="100%" height={220}>
              <ScatterChart margin={{ top: 4, right: 16, left: 0, bottom: 4 }}>
              <CartesianGrid stroke={GRID_COLOR} strokeDasharray="3 3" vertical={false} />
              <XAxis
                dataKey="rawTime"
                type="number"
                domain={['dataMin', 'dataMax']}
                tickFormatter={(value) => new Date(value).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })}
                tick={{ fill: AXIS_COLOR, fontSize: 11 }}
                tickLine={false}
                axisLine={{ stroke: GRID_COLOR }}
                interval="preserveStartEnd"
                name="Date (UTC)"
              />
              <YAxis
                tick={{ fill: AXIS_COLOR, fontSize: 11 }}
                tickLine={false}
                axisLine={false}
                width={52}
                tickFormatter={(v) => `${v.toLocaleString()}`}
                name="Speed (km/s)"
              />
              <Tooltip content={<SpeedTooltip />} />
              <Scatter
                name="CME speed"
                data={speedData}
                dataKey="speed"
                fill="#f59e0b"
                shape="circle"
              />
              </ScatterChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {/* ── Type Distribution ── */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/30 p-5">
        <h3 className="text-sm font-semibold text-slate-300 mb-1">
          CME Type Distribution
        </h3>
        <p className="text-xs text-slate-500 mb-4">Breakdown by NASA DONKI classification</p>
        {typeData.length === 0 ? (
          <p className="text-xs text-slate-600 py-8 text-center">No type data available</p>
        ) : (
          <ResponsiveContainer width="100%" height={220}>
            <PieChart>
              <Pie
                data={typeData}
                cx="50%"
                cy="45%"
                innerRadius={55}
                outerRadius={85}
                paddingAngle={3}
                dataKey="value"
                nameKey="name"
              >
                {typeData.map((entry) => (
                  <Cell
                    key={entry.name}
                    fill={TYPE_COLORS[entry.name] ?? '#94a3b8'}
                  />
                ))}
              </Pie>
              <Tooltip content={<PieTooltip />} />
              <Legend
                formatter={(value) => (
                  <span style={{ color: '#94a3b8', fontSize: 12 }}>
                    {CME_CHART_TYPE_LABELS[value] ?? value}
                  </span>
                )}
                iconSize={10}
                iconType="circle"
              />
            </PieChart>
          </ResponsiveContainer>
        )}
      </div>

    </section>
  )
}
