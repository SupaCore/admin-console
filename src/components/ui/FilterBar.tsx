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
        'mb-2 flex min-w-0 flex-col gap-3 border-b border-line py-3 sm:flex-row sm:flex-wrap sm:items-end',
        className,
      )}
    >
      <div className="grid min-w-0 flex-1 grid-cols-1 gap-3 min-[480px]:grid-cols-2 xl:grid-cols-4">{children}</div>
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
    <label className={cn('filter-field flex min-w-0 flex-col gap-1', className)}>
      <span className="truncate text-[11px] font-medium uppercase tracking-wide text-fg-muted" title={label}>{label}</span>
      {children}
    </label>
  )
}
