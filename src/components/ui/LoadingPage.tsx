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
 */
export function LoadingPage({
  label = 'Loading…',
  timeoutMs = 10_000,
}: {
  label?: string
  timeoutMs?: number
}) {
  const [timedOut, setTimedOut] = useState(false)

  useEffect(() => {
    const timer = window.setTimeout(() => setTimedOut(true), timeoutMs)
    return () => window.clearTimeout(timer)
  }, [timeoutMs])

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
