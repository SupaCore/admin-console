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

const SEGMENT_PALETTE = [
  'var(--accent)',
  'var(--info)',
  'var(--success)',
  'var(--warning)',
  'var(--danger)',
  '#0e7490',
  '#a21caf',
  'var(--fg-muted)',
]

const TONE_FILL: Record<ChartTone, string> = {
  accent: 'var(--accent)',
  success: 'var(--success)',
  danger: 'var(--danger)',
  warning: 'var(--warning)',
  info: 'var(--info)',
  muted: 'var(--fg-muted)',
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
    <div className="flex flex-wrap items-center gap-4 [overflow-wrap:anywhere]">
      <div className="relative h-44 w-44 shrink-0" role="img" aria-label={`Status breakdown, ${total} total`}>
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
              innerRadius={52}
              outerRadius={78}
              paddingAngle={2}
              stroke="var(--canvas-elevated)"
              strokeWidth={2}
              isAnimationActive={false}
            >
              {slices.map((slice, index) => (
                <Cell
                  key={slice.label}
                  fill={
                    slice.tone
                      ? TONE_FILL[slice.tone]
                      : SEGMENT_PALETTE[index % SEGMENT_PALETTE.length]
                  }
                />
              ))}
            </Pie>
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-xl font-semibold tabular-nums text-fg">{total.toLocaleString('en-US')}</span>
          <span className="text-[11px] text-fg-muted">{centreLabel ?? 'total'}</span>
        </div>
      </div>
      <ul className="min-w-0 flex-1 space-y-2">
        {slices.map((slice) => {
          const row = (
            <>
              <StatusBadge status={slice.label} />
              <span className="tabular-nums text-sm text-fg-muted">{slice.valueText}</span>
            </>
          )
          return (
            <li key={slice.label}>
              {slice.href ? (
                <Link
                  to={slice.href}
                  className="flex items-center justify-between gap-3 rounded-[var(--radius-control)] px-1 py-0.5 hover:bg-canvas-subtle"
                >
                  {row}
                </Link>
              ) : (
                <span className="flex items-center justify-between gap-3 px-1 py-0.5">{row}</span>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
