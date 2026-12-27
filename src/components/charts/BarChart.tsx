import { Link } from 'react-router-dom'
import { integerRatioPercent } from '../../lib/ratios'

/**
 * Hand-rolled horizontal bar chart — no charting dependency (Phase A1,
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
 * - Bars link to the same filtered lists as the numbers (`href`), and
 *   every label wraps in full (no fixed-width truncation).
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
  accent: '#6b2bff',
  success: '#571ed6',
  danger: '#d92d20',
  warning: '#a98aff',
  info: '#71717a',
  muted: '#a1a1aa',
}

const BAR_PALETTE = [
  '#6b2bff', '#8b5cff', '#a98aff', '#571ed6',
  '#3f3f46', '#71717a', '#a1a1aa', '#c4b0ff',
]

export function BarChart({
  title,
  bars,
  emptyText = 'No data to chart.',
}: {
  /** Chart title, used as the list accessible label. */
  title: string
  bars: ChartBar[]
  /** Shown when `bars` is empty (a real empty result, not a missing field). */
  emptyText?: string
}) {
  if (bars.length === 0) {
    return <p className="text-sm text-fg-muted">{emptyText}</p>
  }
  const max = Math.max(...bars.map((bar) => bar.value))
  return (
    <ul aria-label={title} className="mb-3 flex flex-col gap-2.5">
      {bars.map((bar, index) => {
        const width = integerRatioPercent(bar.value, max)
        const fill = bar.tone ? TONE_FILL[bar.tone] : BAR_PALETTE[index % BAR_PALETTE.length]
        const row = (
          <>
            <div className="mb-1 flex items-baseline justify-between gap-2 text-sm">
              {/* Labels wrap in full — the old fixed-width SVG label
                  column truncated/overlapped long corridor and
                  category names (22 Dec re-walk). */}
              <span className="min-w-0 break-words text-fg">{bar.label}</span>
              <span className="shrink-0 text-xs text-fg-muted">{bar.valueText}</span>
            </div>
            <div className="h-2 overflow-hidden rounded-[var(--radius-control)] bg-canvas-subtle" aria-hidden>
              <div
                data-testid="bar-chart-fill"
                className="h-full rounded-[var(--radius-control)]"
                style={{ width: `${width}%`, background: fill }}
              />
            </div>
          </>
        )
        return (
          <li key={`${bar.label}-${bar.valueText}-${index}`}>
            {bar.href ? (
              <Link to={bar.href} className="block rounded-[var(--radius-control)] hover:opacity-90">
                {row}
              </Link>
            ) : (
              row
            )}
          </li>
        )
      })}
    </ul>
  )
}
