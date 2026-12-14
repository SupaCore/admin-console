import type { ReactNode } from 'react'
import { cn } from '../../lib/cn'
import { Skeleton } from '../ui/Skeleton'

export function ChartCard({
  title,
  description,
  actions,
  loading,
  children,
  className,
}: {
  title: string
  description?: string
  actions?: ReactNode
  loading?: boolean
  children: ReactNode
  className?: string
}) {
  return (
    <section
      className={cn(
        'rounded-[var(--radius-panel)] border border-line bg-canvas-elevated p-4',
        className,
      )}
    >
      <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-fg">{title}</h2>
          {description ? <p className="mt-0.5 text-xs text-fg-muted">{description}</p> : null}
        </div>
        {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
      </div>
      {loading ? <Skeleton className="h-48 w-full" /> : children}
    </section>
  )
}
