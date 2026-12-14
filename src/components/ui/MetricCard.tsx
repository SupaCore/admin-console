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
 * Ledger summary-band stat: divided by hairlines, not a card.
 * Serif display numeral, micro label, plain hint.
 */
export function MetricCard({ label, value, hint, href, className }: MetricCardProps) {
  const body = (
    <>
      <p className="text-[11px] font-bold uppercase tracking-[0.13em] text-fg-muted">{label}</p>
      <div className="mt-1 font-serif text-[31px] leading-[1.15] text-fg">{value}</div>
      {hint ? <div className="mt-0.5 text-xs text-fg-muted">{hint}</div> : null}
    </>
  )
  const shellClass = cn(
    'border-l border-line px-4 py-3.5 first:border-l-0 first:pl-0.5 transition-colors',
    href && 'hover:bg-canvas-elevated focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
    className,
  )
  if (href) return <Link to={href} className={shellClass}>{body}</Link>
  return <div className={shellClass}>{body}</div>
}

export function MetricsRow({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn('grid grid-cols-2 border-b border-line-strong lg:grid-cols-4', className)}>
      {children}
    </div>
  )
}
