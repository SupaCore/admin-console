import { Suspense, useEffect, useState } from 'react'
import { Outlet, useLocation, useNavigate } from 'react-router-dom'
import { AppHeader } from '../components/layout/AppHeader'
import { AppSidebar } from '../components/layout/AppSidebar'
import { DataStateView, LoadingPage, stateForError, type DataState } from '../components/ui'
import { routeTitles } from '../config/navigation'
import { cn } from '../lib/cn'
import { getSession, invalidateSession, isApiError, logout, type SessionUser } from '../api'
import { canAccessRoute } from '../auth/roles'
import { SessionProvider } from '../auth/session-context'

function titleForPathname(pathname: string): string {
  if (routeTitles[pathname]) return routeTitles[pathname]
  // Detail routes: /settlements/<id>, /ledger/journals/<id>, /rails/<rail>.
  if (pathname.startsWith('/settlements/')) return routeTitles['/settlements/:id']
  if (pathname.startsWith('/ledger/journals/')) return routeTitles['/ledger/journals/:id']
  if (pathname.startsWith('/rails/')) return routeTitles['/rails/:rail']
  return 'Dashboard'
}

/**
 * Dashboard layout + session gate (B-03 plan §5.2).
 *
 * Before rendering any protected route, the layout checks the BFF session
 * (`GET /api/v1/auth/session`, once per page load — the api layer caches
 * the result). 200 → render, with the user available to the header.
 * 401 → redirect to `/login`, preserving the intended path as `next`.
 * Any other failure (gateway unreachable, …) renders the error state with
 * a retry instead of a blank screen. Mid-session expiry is handled by
 * the client's 401 redirect (`client.ts`), not by this check.
 */
export default function DashboardLayout() {
  const { pathname, search } = useLocation()
  const navigate = useNavigate()
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const [user, setUser] = useState<SessionUser | null>(null)
  const [sessionError, setSessionError] = useState<DataState | null>(null)
  const title = titleForPathname(pathname)

  useEffect(() => {
    let cancelled = false
    getSession()
      .then((sessionUser) => {
        if (cancelled) return
        setUser(sessionUser)
      })
      .catch((error: unknown) => {
        if (cancelled) return
        if (isApiError(error) && error.kind === 'unauthorized') {
          invalidateSession()
          navigate(`/login?next=${encodeURIComponent(pathname + search)}`, { replace: true })
          return
        }
        setSessionError(stateForError(error))
      })
    return () => {
      cancelled = true
    }
    // Once per mount (page load). The session is cached in the api layer,
    // and mid-session expiry is handled by the client's 401 redirect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const handleSignOut = () => {
    // The BFF revokes the refresh token and clears the cookies; the local
    // session is dropped either way (see `logout`). A failed logout still
    // leaves — the user asked to leave, so leave.
    void logout().finally(() => {
      navigate('/login', { replace: true })
    })
  }

  if (sessionError) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas p-4">
        <div className="w-full max-w-2xl">
          <DataStateView state={sessionError} onRetry={() => window.location.reload()} />
        </div>
      </div>
    )
  }

  if (!user) {
    return <LoadingPage />
  }

  return (
    <div className="flex min-h-screen bg-canvas">
      <div className="hidden md:block">
        <AppSidebar roles={user.roles} />
      </div>
      {mobileNavOpen ? (
        <div className="fixed inset-0 z-40 flex md:hidden">
          <button
            type="button"
            className="absolute inset-0 bg-scrim"
            aria-label="Close navigation"
            onClick={() => setMobileNavOpen(false)}
          />
          <div className="relative z-10 h-full shadow-[var(--shadow)]">
            <AppSidebar roles={user.roles} />
          </div>
        </div>
      ) : null}
      <div className="flex min-w-0 flex-1 flex-col">
        <AppHeader title={title} onMenuPress={() => setMobileNavOpen((v) => !v)} user={user} onSignOut={handleSignOut} />
        <main className={cn('flex-1 overflow-auto p-4 md:p-8')}>
          <SessionProvider user={user}>
            {canAccessRoute(user.roles, pathname) ? (
              <Suspense fallback={<LoadingPage />}>
                <Outlet />
              </Suspense>
            ) : (
              <div className="mx-auto w-full max-w-2xl" role="alert">
                <h1 className="text-lg font-semibold text-fg">Not available for your role</h1>
                <p className="mt-2 text-sm text-fg-muted">
                  Your signed-in role ({user.roles.join(', ') || 'none'}) does not include this
                  screen. This is a visibility rule only — the backend independently enforces
                  every permission, and direct API calls without the required role are denied
                  server-side.
                </p>
              </div>
            )}
          </SessionProvider>
        </main>
      </div>
    </div>
  )
}
