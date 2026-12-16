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
  actions,
  loading,
  error,
  onRetry,
  children,
  className,
}: {
  title: string
  /** Accepted for call-site compatibility; not rendered (Wave A). */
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
        'flex h-full flex-col rounded-lg border border-line bg-canvas-elevated p-4 shadow-[var(--shadow)] md:p-5',
        className,
      )}
    >
      <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-[15px] font-semibold text-fg">{title}</h2>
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
        // Body fills the card's full height (grid rows stretch cards
        // to the tallest neighbour), so a chart inside fills its card
        // instead of floating at a fixed height with dead space.
        <div className="flex min-h-0 flex-1 flex-col">{children}</div>
      )}
    </section>
  )
}
