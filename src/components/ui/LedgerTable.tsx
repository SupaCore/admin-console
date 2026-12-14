import type { ReactNode } from 'react'
import { cn } from '../../lib/cn'

/**
 * Dense ledger table primitive: hairline rows, heavy header rule,
 * horizontal scroll on small screens (money tables never card-ify).
 * Column/cell markup stays with the page; this owns the anatomy.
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
    <div className={cn('overflow-x-auto border-b border-line-strong', className)}>
      <table className="ledger-table" aria-label={label}>
        {children}
      </table>
    </div>
  )
}
