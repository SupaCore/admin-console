import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { cn } from '../../lib/cn'

export type MetricCardProps = {
  label: string
  value: ReactNode
  hint?: ReactNode
  href?: string
  className?: string
}

/** Stripe-style KPI tile: label, value, optional muted hint / link. */
export function MetricCard({ label, value, hint, href, className }: MetricCardProps) {
  const body = (
    <>
      <p className="text-xs font-medium uppercase tracking-wide text-fg-muted">{label}</p>
      <div className="mt-2 text-2xl font-semibold tracking-tight text-fg tabular-nums">{value}</div>
      {hint ? <div className="mt-1 text-xs text-fg-muted">{hint}</div> : null}
    </>
  )

  const shellClass = cn(
    'rounded-[var(--radius-panel)] border border-line bg-canvas-elevated p-4 transition-colors',
    href && 'hover:border-fg-muted/40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
    className,
  )

  if (href) {
    return (
      <Link to={href} className={shellClass}>
        {body}
      </Link>
    )
  }

  return <div className={shellClass}>{body}</div>
}

export function MetricsRow({
  children,
  className,
}: {
  children: ReactNode
  className?: string
}) {
  return (
    <div className={cn('grid grid-cols-2 gap-3 lg:grid-cols-4', className)}>{children}</div>
  )
}
