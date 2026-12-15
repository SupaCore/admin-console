import type { ReactNode } from 'react'
import { cn } from '../../lib/cn'

/**
 * Dense table (Linear): own scroll region so the sticky header
 * sticks to the region top (top: 0 in index.css) and can never
 * overlap the first data row. Column/cell markup stays with the
 * page; this owns the anatomy.
 */
export function LedgerTable({
  label,
  children,
  className,
}: {
  label: string
  children: ReactNode
  className?: string
}) {
  return (
    <div className={cn('table-scroll', className)}>
      <table className="ledger-table" aria-label={label}>
        {children}
      </table>
    </div>
  )
}
