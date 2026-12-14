import type { ReactNode } from 'react'
import { cn } from '../../lib/cn'

/**
 * Compact toolbar for URL-synced filters. Prefer this over a full Card grid.
 */
export function FilterBar({
  children,
  actions,
  className,
}: {
  children: ReactNode
  actions?: ReactNode
  className?: string
}) {
  return (
    <div
      className={cn(
        'mb-4 flex flex-col gap-3 rounded-[var(--radius-panel)] border border-line bg-canvas-elevated p-3 sm:flex-row sm:flex-wrap sm:items-end',
        className,
      )}
    >
      <div className="grid flex-1 grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">{children}</div>
      {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  )
}

export function FilterField({
  label,
  children,
  className,
}: {
  label: string
  children: ReactNode
  className?: string
}) {
  return (
    <label className={cn('flex min-w-0 flex-col gap-1', className)}>
      <span className="text-[11px] font-medium uppercase tracking-wide text-fg-muted">{label}</span>
      {children}
    </label>
  )
}
