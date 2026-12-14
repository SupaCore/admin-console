import { Button } from '@heroui/react'
import { formatLagosTime } from '../lib/money'

/**
 * Explicit refresh + "last updated".
 * Data is never silently stale and never auto-refetched on a hidden timer.
 */
export default function RefreshBar({
  lastUpdated,
  fetchMs,
  loading,
  onRefresh,
}: {
  lastUpdated: Date | null
  fetchMs?: number | null
  loading: boolean
  onRefresh: () => void
}) {
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-control)] border border-line bg-canvas-elevated px-3 py-2 text-sm text-fg-muted">
      <span aria-live="polite">
        Last updated: {lastUpdated ? formatLagosTime(lastUpdated.toISOString()) ?? '—' : 'never'}
        {fetchMs !== null && fetchMs !== undefined ? ` · ${fetchMs} ms` : ''}
      </span>
      <Button variant="secondary" size="sm" onPress={onRefresh} isDisabled={loading}>
        {loading ? 'Refreshing…' : 'Refresh'}
      </Button>
    </div>
  )
}
