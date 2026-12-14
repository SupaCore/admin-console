import { useEffect, useState } from 'react'
import { Button, Spinner } from '@heroui/react'

/**
 * Full-page / route loading state with a hard stop.
 *
 * A spinner must never sit forever (founder direction, 14 Dec 2026):
 * if whatever we are waiting for — session check, lazy page chunk —
 * has not finished within `timeoutMs`, the spinner is replaced by a
 * plain explanation and a Reload button. A stale cached shell asking
 * for a chunk that no longer exists lands here instead of trapping
 * the user on "Loading…".
 *
 * The deadline is anchored to the first mount for this path+label in
 * this page load, not to each mount: a remount loop (session gate
 * swapping to the Suspense fallback, route/auth cycling re-rendering
 * the shell) must not restart the clock, or Loading sits past the
 * deadline forever with no fallback — observed live on /policy
 * (>12s, no fallback) after the per-mount timer shipped. The anchor
 * expires shortly after the deadline so a later genuine visit to the
 * same path gets a fresh clock.
 */
const firstSeenAt = new Map<string, number>()

function remainingMs(key: string, timeoutMs: number): number {
  const now = Date.now()
  const seen = firstSeenAt.get(key)
  if (seen === undefined || now - seen > timeoutMs + 30_000) {
    firstSeenAt.set(key, now)
    return timeoutMs
  }
  return Math.max(0, timeoutMs - (now - seen))
}

export function LoadingPage({
  label = 'Loading…',
  timeoutMs = 10_000,
}: {
  label?: string
  timeoutMs?: number
}) {
  const key = `${typeof window === 'undefined' ? '' : window.location.pathname}|${label}`
  const [timedOut, setTimedOut] = useState(() => remainingMs(key, timeoutMs) === 0)

  useEffect(() => {
    const timer = window.setTimeout(
      () => setTimedOut(true),
      remainingMs(key, timeoutMs),
    )
    return () => window.clearTimeout(timer)
  }, [key, timeoutMs])

  if (timedOut) {
    return (
      <div
        role="alert"
        className="flex min-h-[40vh] flex-col items-center justify-center gap-3 text-center text-fg-muted"
      >
        <p className="text-base font-medium text-fg">This is taking too long</p>
        <p className="max-w-md text-sm">
          The page did not finish loading, so we stopped waiting. Reload to get the
          latest version — if it keeps happening, the service may be down.
        </p>
        <Button variant="primary" size="sm" onPress={() => window.location.reload()}>
          Reload page
        </Button>
      </div>
    )
  }

  return (
    <div className="flex min-h-[40vh] flex-col items-center justify-center gap-3 text-fg-muted">
      <Spinner color="accent" aria-label={label} />
      <p className="text-sm">{label}</p>
    </div>
  )
}
