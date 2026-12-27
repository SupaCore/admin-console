import { useEffect } from 'react'
import { Link, useRouteError } from 'react-router-dom'
import { recordError } from '../telemetry/telemetry'

/**
 * Route errorElement: React Router intercepts render errors before the
 * app error boundary, so without this a page crash showed the router's
 * default "Unexpected Application Error!" stack trace (2026-12-14
 * Overview crash). Friendly page, no error detail, telemetry recorded.
 */
export default function RouteError() {
  const error = useRouteError()

  useEffect(() => {
    recordError(error, 'react.route_error')
  }, [error])

  return (
    <main className="flex min-h-screen items-center justify-center bg-canvas px-4 py-12">
      <div className="panel glass w-full max-w-md rounded-[var(--radius-panel)] border border-line p-6 text-center shadow-[var(--shadow)]">
        <p className="text-xs font-medium uppercase tracking-wide text-fg-muted">SupaCore</p>
        <h1 className="mt-1 text-lg font-semibold text-fg">Something went wrong</h1>
        <p className="mt-2 text-sm text-fg-muted">
          This screen hit an unexpected error. Reloading usually clears it.
        </p>
        <div className="mt-4 flex justify-center gap-3">
          <button
            type="button"
            className="rounded-[var(--radius-control)] bg-accent px-4 py-2 text-sm font-medium text-white"
            onClick={() => window.location.reload()}
          >
            Reload
          </button>
          <Link
            to="/"
            className="rounded-[var(--radius-control)] border border-line px-4 py-2 text-sm font-medium text-fg"
          >
            Go to overview
          </Link>
        </div>
      </div>
    </main>
  )
}
