import { Button } from '@heroui/react'
import { formatLagosTime } from '../lib/money'

/**
 * Explicit refresh + "last updated" (Phase A5 hardening).
 *
 * Every A4 list page renders this under its header: data is never silently
 * stale and never auto-refetched on a hidden timer — the operator presses
 * Refresh and sees exactly when the data was last fetched. `lastUpdated`
 * is null before the first successful load; `fetchMs` is the measured
 * duration of that load when the page records it. Text, not a colour dot,
 * carries the state (accessibility: no information by colour alone).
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
    <div className="mb-4 flex flex-wrap items-center gap-3 text-sm text-fg-muted">
      <span aria-live="polite">
        Last updated: {lastUpdated ? formatLagosTime(lastUpdated.toISOString()) ?? '—' : 'never'}
        {fetchMs !== null && fetchMs !== undefined ? ` (fetched in ${fetchMs} ms)` : ''}
      </span>
      <Button variant="secondary" size="sm" onPress={onRefresh} isDisabled={loading}>
        {loading ? 'Refreshing…' : 'Refresh'}
      </Button>
    </div>
  )
}
