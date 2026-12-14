import type { ReactNode } from 'react'
import { cn } from '../../lib/cn'
import { Skeleton } from '../ui/Skeleton'

/**
 * Dashboard panel card: header + action link, skeleton while loading,
 * and a plain error with Retry when its endpoint fails or times out.
 * One panel failing never blanks the rest of the page.
 */
export function ChartCard({
  title,
  description,
  actions,
  loading,
  error,
  onRetry,
  children,
  className,
}: {
  title: string
  description?: string
  actions?: ReactNode
  loading?: boolean
  /** Plain-language failure for this panel only. */
  error?: string | null
  onRetry?: () => void
  children: ReactNode
  className?: string
}) {
  return (
    <section
      className={cn(
        'border-b border-line-strong px-4 py-4 first:pl-0.5',
        className,
      )}
    >
      <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-xs font-bold uppercase tracking-[0.13em] text-fg">{title}</h2>
          {description ? <p className="mt-0.5 text-xs text-fg-muted">{description}</p> : null}
        </div>
        {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
      </div>
      {loading ? (
        <div role="status" aria-label={`Loading ${title}`}>
          <Skeleton className="mb-3 h-4 w-2/3" />
          <Skeleton className="h-32 w-full" />
        </div>
      ) : error ? (
        <div role="alert" className="py-6 text-center">
          <p className="text-sm text-fg-muted">{error}</p>
          {onRetry ? (
            <button
              type="button"
              onClick={onRetry}
              className="mt-3 rounded-[var(--radius-control)] border border-line bg-canvas px-3 py-1.5 text-sm font-medium text-fg transition-colors hover:bg-canvas-subtle"
            >
              Retry
            </button>
          ) : null}
        </div>
      ) : (
        children
      )}
    </section>
  )
}
