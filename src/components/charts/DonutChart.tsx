import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts'
import { Link } from 'react-router-dom'
import { EmptyInline } from '../ui/EmptyInline'
import { StatusBadge } from '../ui/StatusBadge'
import type { ChartTone } from './BarChart'

export type DonutSlice = {
  label: string
  value: number
  valueText: string
  href?: string
  tone?: ChartTone
}

/**
 * Concrete colours, not CSS variables: recharts writes `fill` as an
 * SVG presentation attribute, where `var(--accent)` is invalid
 * paint — every segment fell back to one colour in the walk.
 * These mid-tones stay distinct on both the light (#ffffff) and
 * dark (#131316) card surfaces; the legend dot uses the same hex
 * so legend and segment always match.
 */
export const SEGMENT_PALETTE = [
  '#6b2bff',
  '#8b5cff',
  '#a98aff',
  '#c4b0ff',
  '#571ed6',
  '#3f3f46',
  '#71717a',
  '#a1a1aa',
  '#d4d4d8',
  '#241547',
]

const TONE_FILL: Record<ChartTone, string> = {
  accent: '#6b2bff',
  success: '#571ed6',
  danger: '#d92d20',
  warning: '#a98aff',
  info: '#71717a',
  muted: '#a1a1aa',
}

/** Colour for one slice: semantic tone first, palette by position. */
export function sliceColour(slice: DonutSlice, index: number): string {
  return slice.tone ? TONE_FILL[slice.tone] : SEGMENT_PALETTE[index % SEGMENT_PALETTE.length]
}

/**
 * Real donut chart for a status breakdown (Wave 1 Overview).
 * Slices come only from backend counts; the legend beside it carries
 * a semantic pill + exact count for every slice, so meaning is
 * never colour alone and every slice links to its filtered list.
 */
export function DonutChart({
  slices,
  centreLabel,
  emptyText = 'No status counts returned.',
}: {
  slices: DonutSlice[]
  centreLabel?: string
  emptyText?: string
}) {
  const total = slices.reduce((sum, slice) => sum + slice.value, 0)
  if (slices.length === 0 || total === 0) {
    return <EmptyInline>{emptyText}</EmptyInline>
  }
  return (
    // Stacked, never side-by-side: in a narrow card the legend used
    // to squeeze against the ring and the count overlapped the
    // label pill. Ring centred on top, full-width legend rows below.
    <div className="flex flex-col items-center gap-3">
      <div className="relative h-40 w-40 shrink-0" role="img" aria-label={`Status breakdown, ${total} total`}>
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Tooltip
              contentStyle={{
                background: 'var(--canvas-elevated)',
                border: '1px solid var(--line)',
                borderRadius: 'var(--radius-control)',
                fontSize: 12,
                color: 'var(--fg)',
              }}
              formatter={(_value, _name, item) => {
                const payload = item?.payload as DonutSlice | undefined
                return [payload?.valueText ?? String(_value), payload?.label ?? '']
              }}
            />
            <Pie
              data={slices}
              dataKey="value"
              nameKey="label"
              innerRadius={48}
              outerRadius={72}
              paddingAngle={2}
              stroke="var(--canvas-elevated)"
              strokeWidth={2}
              isAnimationActive={false}
            >
              {slices.map((slice, index) => (
                <Cell key={`${slice.label}-${index}`} fill={sliceColour(slice, index)} />
              ))}
            </Pie>
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-xl font-semibold tabular-nums text-fg">{total.toLocaleString('en-US')}</span>
          <span className="text-caption text-fg-muted">{centreLabel ?? 'total'}</span>
        </div>
      </div>
      <ul className="w-full min-w-0 divide-y divide-line" data-testid="donut-legend">
        {slices.map((slice, index) => {
          const row = (
            <>
              <span className="flex min-w-0 items-center gap-2">
                <span
                  aria-hidden
                  data-testid="donut-legend-dot"
                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{ background: sliceColour(slice, index) }}
                />
                {/* Legend label verbatim: re-casing a plain label through
                    statusLabel turned 'Planned — Not Activated' into a
                    second wording and 'Status not reported' into
                    'Status Not Reported'. */}
                <StatusBadge status={slice.label} className="min-w-0 shrink whitespace-normal break-words text-left">
                  {slice.label}
                </StatusBadge>
              </span>
              <span className="shrink-0 pl-3 text-sm font-semibold tabular-nums text-fg">{slice.valueText}</span>
            </>
          )
          return (
            <li key={`${slice.label}-${index}`}>
              {slice.href ? (
                <Link
                  to={slice.href}
                  className="flex items-center justify-between gap-3 rounded-[var(--radius-control)] px-1 py-1.5 hover:bg-canvas-subtle"
                >
                  {row}
                </Link>
              ) : (
                <span className="flex items-center justify-between gap-3 px-1 py-1.5">{row}</span>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
