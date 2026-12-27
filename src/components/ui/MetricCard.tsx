import { Children, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { cn } from '../../lib/cn'

export type MetricCardProps = {
  label: string
  value: ReactNode
  hint?: ReactNode
  href?: string
  className?: string
  compact?: boolean
}

/**
 * Stripe-Today money hierarchy: quiet label, large tabular value,
 * one-line context. Panel card, whole card links when href is set.
 * Labels and hints wrap instead of truncating: a stat card must
 * never hide part of its label ("Live rou…") in a narrow column.
 */
export function MetricCard({ label, value, hint, href, className, compact }: MetricCardProps) {
  const displayValue = typeof value === 'number' ? value.toLocaleString('en-GB') : value
  const body = (
    <>
      <p className="text-label font-medium leading-snug text-fg-muted break-words">{label}</p>
      <div className={compact ? 'metric-value mt-1 text-base font-semibold leading-snug text-fg break-words' : 'metric-value mt-1 text-title leading-tight tracking-tight text-fg break-words'}>
        {displayValue}
      </div>
      {hint ? <div className="mt-1 text-xs leading-snug text-fg-muted break-words">{hint}</div> : null}
    </>
  )
  const shellClass = cn(
    'metric-card glass block h-auto min-w-0 self-start rounded-[var(--radius-panel)] border border-line px-4 py-3.5 shadow-[var(--shadow)] transition-colors', compact && 'metric-compact',
    href &&
      'hover:border-line-strong hover:bg-canvas-subtle/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
    className,
  )
  if (href) return <Link to={href} className={shellClass}>{body}</Link>
  return <div className={shellClass}>{body}</div>
}

export function MetricsRow({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn('metrics-row grid-12 items-start gap-4 min-[420px]:grid-12-2', Children.count(children) <= 1 ? 'lg:grid-12' : Children.count(children) === 2 ? 'lg:grid-12-2' : Children.count(children) === 3 ? 'lg:grid-12-3' : 'lg:grid-12-4', className)}>
      {children}
    </div>
  )
}
