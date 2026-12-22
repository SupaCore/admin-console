import { useEffect, useRef, useState } from 'react'
import { Button } from '@heroui/react'
import { formatLagosTime } from '../lib/money'

/**
 * Explicit refresh + "last updated", with an opt-in Live mode
 * (30-second refresh while the page is open). Data is never
 * silently stale and never auto-refetched on a hidden timer:
 * Live is off until the operator turns it on, and the state is
 * always visible next to the timestamp.
 */
export default function RefreshBar({
  lastUpdated,
  fetchMs: _fetchMs,
  loading,
  onRefresh,
}: {
  lastUpdated: Date | null
  fetchMs?: number | null
  loading: boolean
  onRefresh: () => void
}) {
  const [live, setLive] = useState(false)
  // A refresh that never settles must not trap the button on
  // "Refreshing…" forever: after 15s the control re-enables and
  // says so; the page's own error/retry state stays authoritative.
  const [refreshStuck, setRefreshStuck] = useState(false)
  useEffect(() => {
    if (!loading) {
      setRefreshStuck(false)
      return
    }
    const timer = window.setTimeout(() => setRefreshStuck(true), 15_000)
    return () => window.clearTimeout(timer)
  }, [loading])
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => { const t = window.setInterval(() => setNow(Date.now()), 30_000); return () => window.clearInterval(t) }, [])
  const ageMinutes = lastUpdated ? Math.floor((now - lastUpdated.getTime()) / 60_000) : null
  const stale = !live && ageMinutes !== null && ageMinutes >= 5
  const refreshRef = useRef(onRefresh)
  useEffect(() => {
    refreshRef.current = onRefresh
  })
  useEffect(() => {
    if (!live) return
    const timer = window.setInterval(() => refreshRef.current(), 30_000)
    return () => window.clearInterval(timer)
  }, [live])

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line py-2 font-mono text-xs text-fg-muted">
      <span aria-live="polite">
        <span
          aria-hidden
          className={
            'mr-2 inline-block h-2 w-2 rounded-full ' + (live ? 'bg-success' : stale ? 'bg-warning' : 'bg-line-strong')
          }
        />
        {loading && !lastUpdated
          ? 'Loading…'
          : `Last updated: ${lastUpdated ? (formatLagosTime(lastUpdated.toISOString()) ?? '—') : '—'}`}
        {live ? ' · live, refreshing every 30s' : stale ? ` · stale — ${ageMinutes} min old, refresh before acting` : ''}
      </span>
      <span className="flex items-center gap-3">
        <label className="flex cursor-pointer items-center gap-1.5 font-sans text-[13px] font-medium text-fg">
          <input
            type="checkbox"
            aria-label="Live refresh every 30 seconds"
            checked={live}
            onChange={(event) => setLive(event.target.checked)}
            className="h-4 w-4 accent-[#6b2bff]"
          />
          Live
        </label>
        {refreshStuck ? (
          <span role="status" className="font-sans text-[13px] text-warning">
            Refresh is taking long — try again
          </span>
        ) : null}
        <Button variant="secondary" size="sm" onPress={onRefresh} isDisabled={loading && !refreshStuck}>
          {loading && !refreshStuck ? 'Refreshing…' : 'Refresh'}
        </Button>
      </span>
    </div>
  )
}
