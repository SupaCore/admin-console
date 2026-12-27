import { useEffect, useState } from 'react'
import { Button } from '@heroui/react'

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

/**
 * The anchor also lives in sessionStorage: a full-page cycle (login
 * bounce returning to the same path) destroys module state, so a
 * Map-only anchor restarted the 10s clock on every cycle and
 * Loading sat past 20s with no Reload (live b680 /policy). The
 * stored value is just a timestamp — no credential, no user data.
 */
function readAnchor(key: string): number | undefined {
  const inMemory = firstSeenAt.get(key)
  if (inMemory !== undefined) return inMemory
  try {
    const raw = window.sessionStorage.getItem(`supacore-admin-loading:${key}`)
    const parsed = raw === null ? NaN : Number(raw)
    return Number.isFinite(parsed) ? parsed : undefined
  } catch {
    return undefined
  }
}

function writeAnchor(key: string, at: number): void {
  firstSeenAt.set(key, at)
  try {
    window.sessionStorage.setItem(`supacore-admin-loading:${key}`, String(at))
  } catch {
    // Storage unavailable: the in-memory anchor still bounds remounts.
  }
}

function remainingMs(key: string, timeoutMs: number): number {
  const now = Date.now()
  const seen = readAnchor(key)
  if (seen === undefined || now - seen > timeoutMs + 30_000) {
    writeAnchor(key, now)
    return timeoutMs
  }
  return Math.max(0, timeoutMs - (now - seen))
}

export function LoadingPage({
  label = 'Loading…',
  timeoutMs = 10_000,
  fullPage = false,
}: {
  label?: string
  timeoutMs?: number
  /**
   * Initial-load variant (founder walk, 16 Dec 2026): fills the whole
   * viewport with the original logo (on white, never altered) and a
   * spinner, and renders NO shell — no header, no sidebar — so the
   * first paint can never flash a partial/shrinking sidebar before
   * the session check resolves or the sign-in redirect leaves.
   */
  fullPage?: boolean
}) {
  const key = `${typeof window === 'undefined' ? '' : window.location.pathname}|${label}`
  const [timedOut, setTimedOut] = useState(() => remainingMs(key, timeoutMs) === 0)

  useEffect(() => {
    // Interval, not a single timeout: if the first timer is starved
    // or the anchor was written by a previous page load, the next
    // tick still lands the hard stop instead of trusting one shot.
    const check = () => {
      if (remainingMs(key, timeoutMs) === 0) setTimedOut(true)
    }
    check()
    const deadline = window.setTimeout(check, remainingMs(key, timeoutMs))
    const timer = window.setInterval(check, 500)
    return () => {
      window.clearTimeout(deadline)
      window.clearInterval(timer)
    }
  }, [key, timeoutMs])

  if (timedOut) {
    return (
      <div
        role="alert"
        data-testid={fullPage ? 'full-page-loader' : undefined}
        className={
          fullPage
            ? 'flex min-h-dvh w-full flex-col items-center justify-center gap-3 bg-canvas px-4 text-center text-fg-muted'
            : 'flex min-h-[40vh] flex-col items-center justify-center gap-3 text-center text-fg-muted'
        }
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

  if (fullPage) {
    return (
      <div
        role="status"
        aria-busy="true"
        aria-label={label}
        data-testid="full-page-loader"
        className="flex min-h-dvh w-full flex-col items-center justify-center gap-4 bg-canvas px-4 text-fg-muted"
      >
        <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-[var(--radius-panel)] bg-white ring-1 ring-black/5">
          <img src="/brand/mark.png" alt="" width={44} height={44} className="h-11 w-11 object-contain" />
        </span>
        <span className="loading-bar" aria-hidden><span /></span>
        <p className="text-sm">{label}</p>
      </div>
    )
  }

  return (
    <div className="flex min-h-[40vh] flex-col items-center justify-center gap-3 text-fg-muted">
      <span className="loading-bar" aria-hidden><span /></span>
      <p className="text-sm">{label}</p>
    </div>
  )
}
