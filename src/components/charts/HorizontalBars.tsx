import { Link } from 'react-router-dom'
import { integerRatioPercent } from '../../lib/ratios'
import { EmptyInline } from '../ui/EmptyInline'
import type { ChartBar, ChartTone } from './BarChart'

const BAR_PALETTE = [
  'var(--accent)',
  '#8b5cff',
  '#a98aff',
  'var(--accent-deep)',
  'var(--fg)',
  'var(--fg-muted)',
  '#a1a1aa',
  '#c4b0ff',
]

const TONE_FILL: Record<ChartTone, string> = {
  accent: 'var(--accent)',
  success: 'var(--accent-deep)',
  danger: 'var(--danger)',
  warning: '#a98aff',
  info: 'var(--fg-muted)',
  muted: '#a1a1aa',
}

/**
 * Compact horizontal bars for categorical breakdowns (status / rail / corridor).
 * Same contract rules as BarChart: value for ratio only, valueText for display.
 */
export function HorizontalBars({
  bars,
  emptyText = 'No data to chart.',
}: {
  bars: ChartBar[]
  emptyText?: string
}) {
  if (bars.length === 0) {
    return <EmptyInline>{emptyText}</EmptyInline>
  }

  const max = Math.max(...bars.map((bar) => bar.value), 1)

  return (
    <ul className="flex flex-col gap-2.5">
      {bars.map((bar, index) => {
        const width = integerRatioPercent(bar.value, max)
        const fill = bar.tone ? TONE_FILL[bar.tone] : BAR_PALETTE[index % BAR_PALETTE.length]
        const row = (
          <>
            <div className="mb-1 flex items-baseline justify-between gap-2 text-sm">
              <span className="min-w-0 break-words text-fg">{bar.label}</span>
              <span className="shrink-0 text-xs text-fg-muted">{bar.valueText}</span>
            </div>
            <div className="h-[3px] overflow-hidden bg-canvas-subtle">
              <div
                className="h-full"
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

export type { ChartBar, ChartTone }
