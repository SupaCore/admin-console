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
        <RechartsAreaChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id="areaAccent" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--accent)" stopOpacity={0.28} />
              <stop offset="100%" stopColor="var(--accent)" stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke="var(--line)" strokeDasharray="3 3" vertical={false} />
          <XAxis
            dataKey="label"
            tick={{ fill: 'var(--fg-muted)', fontSize: 11 }}
            axisLine={{ stroke: 'var(--line)' }}
            tickLine={false}
            minTickGap={24}
          />
          <YAxis
            tick={{ fill: 'var(--fg-muted)', fontSize: 11 }}
            axisLine={false}
            tickLine={false}
            width={48}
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
            type="monotone"
            dataKey="value"
            stroke="var(--accent)"
            strokeWidth={2}
            fill="url(#areaAccent)"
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
