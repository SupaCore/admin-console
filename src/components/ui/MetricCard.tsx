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

/**
 * Stripe-Today money hierarchy: quiet label, large tabular value,
 * one-line context. Panel card, whole card links when href is set.
 */
export function MetricCard({ label, value, hint, href, className }: MetricCardProps) {
  const body = (
    <>
      <p className="truncate text-[13px] font-medium text-fg-muted">{label}</p>
      <div className="mt-1 truncate text-[28px] font-semibold leading-tight tracking-[-0.01em] text-fg">
        {value}
      </div>
      {hint ? <div className="mt-1 truncate text-xs text-fg-muted">{hint}</div> : null}
    </>
  )
  const shellClass = cn(
    'block rounded-lg border border-line bg-canvas-elevated px-4 py-3.5 shadow-[var(--shadow)] transition-colors',
    href &&
      'hover:border-line-strong hover:bg-canvas-subtle/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
    className,
  )
  if (href) return <Link to={href} className={shellClass}>{body}</Link>
  return <div className={shellClass}>{body}</div>
}

export function MetricsRow({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn('grid grid-cols-2 gap-3 lg:grid-cols-4', className)}>
      {children}
    </div>
  )
}
