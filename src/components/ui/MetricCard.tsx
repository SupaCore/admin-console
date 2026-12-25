import type { ReactNode } from 'react'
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
      <p className="text-[13px] font-medium leading-snug text-fg-muted break-words">{label}</p>
      <div className={compact ? 'mt-1 text-base font-semibold leading-snug text-fg break-words' : 'mt-1 text-[22px] font-semibold leading-tight tracking-[-0.01em] text-fg break-words sm:text-[28px]'}>
        {displayValue}
      </div>
      {hint ? <div className="mt-1 text-xs leading-snug text-fg-muted break-words">{hint}</div> : null}
    </>
  )
  const shellClass = cn(
    'block h-auto min-w-0 self-start rounded-lg border border-line bg-canvas-elevated px-4 py-3.5 shadow-[var(--shadow)] transition-colors',
    href &&
      'hover:border-line-strong hover:bg-canvas-subtle/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
    className,
  )
  if (href) return <Link to={href} className={shellClass}>{body}</Link>
  return <div className={shellClass}>{body}</div>
}

export function MetricsRow({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn('grid grid-cols-1 items-start gap-4 min-[420px]:grid-cols-2 lg:grid-cols-4', className)}>
      {children}
    </div>
  )
}
