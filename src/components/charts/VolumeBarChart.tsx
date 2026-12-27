import { EmptyInline } from '../ui/EmptyInline'
import type { AreaPoint } from './AreaChart'

/**
 * Daily volume bars with real axes. Hand-rolled (no chart-library
 * measurement step): a single day with volume, or a series whose
 * values arrived as numeric strings upstream and were coerced by
 * the caller, still renders a visible bar — an area/line plot of
 * one point reads as a blank card. An empty or all-zero series is
 * one compact honest line, never chart-height blank space.
 */
function compactTick(value: number): string {
  return new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(value)
}

function shortDate(label: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(label)
  if (!match) return label
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
  return `${Number(match[3])} ${months[Number(match[2]) - 1] ?? match[2]}`
}

export function VolumeBarChart({
  data,
  emptyText = 'No daily volume yet.',
  valueLabel = 'Volume',
}: {
  data: AreaPoint[]
  emptyText?: string
  valueLabel?: string
}) {
  const points = data
    .filter((point) => point != null && typeof point.value === 'number' && Number.isFinite(point.value))
    .map((point) => ({ ...point, value: Math.max(0, point.value) }))
  const max = Math.max(0, ...points.map((point) => point.value))
  if (points.length === 0 || max <= 0) {
    return (
      <div className="flex w-full items-center justify-center py-6" data-testid="volume-chart-empty">
        <EmptyInline>{emptyText}</EmptyInline>
      </div>
    )
  }
  const mid = Math.round(max / 2)
  return (
    <div data-testid="volume-chart" role="img" aria-label={`${valueLabel} by day`}>
      <div className="flex gap-2">
        {/* Y axis: max / mid / zero ticks */}
        <div
          aria-hidden
          className="flex h-40 w-12 shrink-0 flex-col justify-between pb-6 text-right text-caption tabular-nums text-fg-muted"
        >
          <span>{compactTick(max)}</span>
          <span>{compactTick(mid)}</span>
          <span>0</span>
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex h-40 items-end gap-1 border-b border-l border-line px-1 pt-2">
            {points.map((point) => (
              <div
                key={point.label}
                className="flex h-full min-w-0 flex-1 flex-col items-center justify-end"
                title={`${point.label}: ${point.valueText}`}
              >
                <div
                  data-testid="volume-bar"
                  data-label={point.label}
                  className="w-full max-w-10 rounded-t-[var(--radius-control)] bg-accent"
                  style={{
                    height: point.value > 0 ? `${Math.max(3, (point.value / max) * 100)}%` : '0%',
                  }}
                />
              </div>
            ))}
          </div>
          {/* X axis: first / middle / last day labels */}
          <div aria-hidden className="flex justify-between pt-1.5 text-caption text-fg-muted">
            <span>{shortDate(points[0].label)}</span>
            {points.length > 2 ? <span>{shortDate(points[Math.floor(points.length / 2)].label)}</span> : null}
            {points.length > 1 ? <span>{shortDate(points[points.length - 1].label)}</span> : null}
          </div>
        </div>
      </div>
      <ul className="sr-only">
        {points.map((point) => (
          <li key={point.label}>
            {point.label}: {point.valueText}
          </li>
        ))}
      </ul>
    </div>
  )
}
