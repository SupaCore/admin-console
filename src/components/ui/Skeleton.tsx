import { cn } from '../../lib/cn'

/** Base pulse block for loading placeholders. */
export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      className={cn('animate-pulse rounded-[var(--radius-control)] bg-canvas-subtle', className)}
      aria-hidden
    />
  )
}

export function SkeletonText({ className, lines = 1 }: { className?: string; lines?: number }) {
  return (
    <div className={cn('flex flex-col gap-2', className)} aria-hidden>
      {Array.from({ length: lines }, (_, i) => (
        <Skeleton key={i} className={cn('h-3', i === lines - 1 && lines > 1 ? 'w-2/3' : 'w-full')} />
      ))}
    </div>
  )
}

export function SkeletonMetrics({ count = 4 }: { count?: number }) {
  return (
    <div
      className="grid grid-cols-2 border-b border-line-strong lg:grid-cols-4"
      role="status"
      aria-label="Loading metrics"
    >
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="border-l border-line px-4 py-3.5 first:border-l-0">
          <Skeleton className="mb-3 h-3 w-20" />
          <Skeleton className="h-7 w-24" />
          <Skeleton className="mt-2 h-3 w-16" />
        </div>
      ))}
    </div>
  )
}

export function SkeletonChart({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        'rounded-[var(--radius-panel)] border border-line bg-canvas-elevated p-4',
        className,
      )}
      role="status"
      aria-label="Loading chart"
    >
      <Skeleton className="mb-4 h-4 w-40" />
      <Skeleton className="h-48 w-full" />
    </div>
  )
}

export function SkeletonTable({ rows = 5, cols = 4 }: { rows?: number; cols?: number }) {
  return (
    <div
      className="overflow-hidden rounded-[var(--radius-panel)] border border-line bg-canvas-elevated"
      role="status"
      aria-label="Loading table"
    >
      <div className="grid gap-0 border-b border-line bg-canvas-subtle px-4 py-3" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
        {Array.from({ length: cols }, (_, i) => (
          <Skeleton key={i} className="h-3 w-16" />
        ))}
      </div>
      {Array.from({ length: rows }, (_, row) => (
        <div
          key={row}
          className="grid gap-3 border-b border-line px-4 py-3 last:border-b-0"
          style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
        >
          {Array.from({ length: cols }, (_, col) => (
            <Skeleton key={col} className="h-3 w-full max-w-[8rem]" />
          ))}
        </div>
      ))}
    </div>
  )
}
