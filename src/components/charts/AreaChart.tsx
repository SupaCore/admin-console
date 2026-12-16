import {
  Area,
  AreaChart as RechartsAreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { EmptyInline } from '../ui/EmptyInline'

export type AreaPoint = {
  /** Display label on the X axis (e.g. date string from backend). */
  label: string
  /** Numeric value used only for plotting — never invent series points. */
  value: number
  /** Exact display string for tooltip (backend-derived). */
  valueText: string
}

/**
 * Token-themed area chart. Points must come from the backend; missing series
 * means the caller renders "unavailable", not an empty invented chart.
 */
function compactTick(value: number): string {
  return new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(value)
}

function shortDate(label: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(label)
  if (!match) return label
  const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec']
  return `${Number(match[3])} ${months[Number(match[2]) - 1] ?? match[2]}`
}

export function AreaChart({
  data,
  emptyText = 'No time-series data to chart.',
  valueLabel = 'Volume',
}: {
  data: AreaPoint[]
  emptyText?: string
  valueLabel?: string
}) {
  if (data.length === 0) {
    return <EmptyInline>{emptyText}</EmptyInline>
  }

  return (
    <div className="h-56 w-full" role="img" aria-label={`${valueLabel} over time`}>
      <ResponsiveContainer width="100%" height="100%">
        <RechartsAreaChart data={data} margin={{ top: 8, right: 12, left: 4, bottom: 0 }}>
          {/* Ledger graph paper, flat brand fill — no gradient. */}
          <CartesianGrid stroke="var(--line)" />
          <XAxis
            dataKey="label"
            tick={{ fill: 'var(--fg-muted)', fontSize: 11 }}
            axisLine={{ stroke: 'var(--line)' }}
            tickLine={false}
            minTickGap={24}
            tickFormatter={shortDate}
          />
          <YAxis
            tick={{ fill: 'var(--fg-muted)', fontSize: 11 }}
            axisLine={false}
            tickLine={false}
            width={56}
            tickFormatter={compactTick}
          />
          <Tooltip
            contentStyle={{
              background: 'var(--canvas-elevated)',
              border: '1px solid var(--line)',
              borderRadius: 'var(--radius-control)',
              fontSize: 12,
              color: 'var(--fg)',
            }}
            formatter={(_value, _name, item) => {
              const payload = item?.payload as AreaPoint | undefined
              return [payload?.valueText ?? String(_value), valueLabel]
            }}
            labelFormatter={(label) => String(label)}
          />
          <Area
            type="linear"
            dot={{ r: 3 }}
            dataKey="value"
            stroke="var(--accent)"
            strokeWidth={2}
            fill="var(--accent)" fillOpacity={0.14}
            isAnimationActive={false}
          />
        </RechartsAreaChart>
      </ResponsiveContainer>
      {/* Screen-reader / keyboard equivalent of the chart */}
      <ul className="sr-only">
        {data.map((point) => (
          <li key={point.label}>
            {point.label}: {point.valueText}
          </li>
        ))}
      </ul>
    </div>
  )
}
