import { Link } from 'react-router-dom'
import { integerRatioPercent } from '../../lib/ratios'

/**
 * Hand-rolled horizontal SVG bar chart — no charting dependency (Phase A1,
 * founder addition: analytics graphs on the dashboard).
 *
 * Rules (roadmap A1 / BFF contract §2.1–§2.2):
 * - Bar widths come from INTEGER ratios only (`integerRatioPercent` — exact
 *   integer division, no floats), so a bar never implies precision the
 *   backend did not return.
 * - `value` is used ONLY for the width ratio. What the reader sees is
 *   `valueText` — an exact backend figure (an integer count, or
 *   `formatMinor` money). The chart never displays a raw or recomputed
 *   number, never does FX, and never totals anything.
 * - Every bar carries a text label AND a text value, so meaning is never
 *   colour-only (spec §3 bar 12). The fill tone is decorative.
 * - A missing backend field means the chart is NOT rendered at all — the
 *   caller renders "unavailable" instead. A backend zero is a real zero and
 *   renders as a zero-width bar with its "0" label, never hidden.
 * - Bars link to the same filtered lists as the numbers (`href`). The chart
 *   is a visual duplicate of the adjacent data list, so the SVG is
 *   `aria-hidden` and the list stays the keyboard / screen-reader
 *   equivalent.
 */

export type ChartTone = 'accent' | 'success' | 'danger' | 'warning' | 'info' | 'muted'

export type ChartBar = {
  /** Text label shown beside the bar (status, rail, corridor). */
  label: string
  /** Integer used ONLY for the bar-width ratio — never displayed raw. */
  value: number
  /** Exact display text: an integer count, or `formatMinor` money. */
  valueText: string
  /** Filtered-list destination, e.g. `/settlements?status=failed`. */
  href?: string
  /** Decorative fill tone; meaning never depends on it. */
  tone?: ChartTone
}

const TONE_FILL: Record<ChartTone, string> = {
  accent: 'var(--accent)',
  success: 'var(--success)',
  danger: 'var(--danger)',
  warning: 'var(--warning)',
  info: 'var(--info)',
  muted: 'var(--fg-muted)',
}

const LABEL_WIDTH = 150
const BAR_MAX_WIDTH = 280
const VALUE_GAP = 8
const VALUE_WIDTH = 120
const VIEW_WIDTH = LABEL_WIDTH + BAR_MAX_WIDTH + VALUE_GAP + VALUE_WIDTH
const ROW_HEIGHT = 30
const BAR_HEIGHT = 16
const FONT_SIZE = 12

export function BarChart({
  title,
  bars,
  emptyText = 'No data to chart.',
}: {
  /** Chart title, used as the SVG accessible title. */
  title: string
  bars: ChartBar[]
  /** Shown when `bars` is empty (a real empty result, not a missing field). */
  emptyText?: string
}) {
  if (bars.length === 0) {
    return <p className="text-sm text-fg-muted">{emptyText}</p>
  }

  const max = Math.max(...bars.map((bar) => bar.value))
  const height = bars.length * ROW_HEIGHT

  return (
    <svg
      aria-hidden="true"
      viewBox={`0 0 ${VIEW_WIDTH} ${height}`}
      width="100%"
      height={height}
      className="mb-3"
      role="presentation"
    >
      <title>{title}</title>
      {bars.map((bar, index) => {
        const y = index * ROW_HEIGHT
        const barWidth = (integerRatioPercent(bar.value, max) / 100) * BAR_MAX_WIDTH
        const fill = bar.tone
          ? TONE_FILL[bar.tone]
          : ['var(--accent)', 'var(--info)', 'var(--success)', 'var(--warning)', '#0e7490', '#a21caf', 'var(--danger)', 'var(--fg-muted)'][
              index % 8
            ]
        const row = (
          <g key={`${bar.label}-${bar.valueText}`}>
            <text x={0} y={y + 19} fontSize={FONT_SIZE} style={{ fill: 'var(--fg)' }}>
              {bar.label}
            </text>
            <rect
              x={LABEL_WIDTH}
              y={y + 6}
              width={barWidth}
              height={BAR_HEIGHT}
              rx={3}
              style={{ fill }}
            />
            <text
              x={LABEL_WIDTH + BAR_MAX_WIDTH + VALUE_GAP}
              y={y + 19}
              fontSize={FONT_SIZE}
              style={{ fill: 'var(--fg-muted)' }}
            >
              {bar.valueText}
            </text>
          </g>
        )
        return bar.href ? (
          <Link key={`${bar.label}-${bar.valueText}`} to={bar.href}>
            {row}
          </Link>
        ) : (
          row
        )
      })}
    </svg>
  )
}
