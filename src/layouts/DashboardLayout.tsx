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
import Login from '../pages/Login'

function titleForPathname(pathname: string): string {
  if (routeTitles[pathname]) return routeTitles[pathname]
  if (pathname.startsWith('/settlements/')) return routeTitles['/settlements/:id']
  if (pathname.startsWith('/ledger/journals/')) return routeTitles['/ledger/journals/:id']
  if (pathname.startsWith('/rails/')) return routeTitles['/rails/:rail']
  return 'Dashboard'
}

/**
 * Dashboard layout + session gate.
 * Page h1 (PageHeader) is the authoritative title; header shows light context only.
 */
export default function DashboardLayout() {
  const { pathname, search } = useLocation()
  const navigate = useNavigate()
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const [user, setUser] = useState<SessionUser | null>(null)
  const [sessionError, setSessionError] = useState<DataState | null>(null)
  const [unauthenticated, setUnauthenticated] = useState(false)
  const context = titleForPathname(pathname)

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
          // Show the console sign-in page in place. Do not redirect to
          // Keycloak automatically; only the Sign in click navigates there.
          setUnauthenticated(true)
          return
        }
        setSessionError(stateForError(error))
      })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    setMobileNavOpen(false)
  }, [pathname])

  const handleSignOut = () => {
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

  if (unauthenticated) {
    return <Login nextPath={pathname + search} />
  }

  if (!user) {
    return <LoadingPage />
  }

  return (
    <div className="flex min-h-screen bg-canvas-subtle">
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
            <AppSidebar roles={user.roles} onNavigate={() => setMobileNavOpen(false)} />
          </div>
        </div>
      ) : null}
      <div className="flex min-w-0 flex-1 flex-col">
        <AppHeader
          context={context}
          onMenuPress={() => setMobileNavOpen((v) => !v)}
          user={user}
          onSignOut={handleSignOut}
        />
        <main className={cn('flex-1 overflow-auto p-4 md:p-6')}>
          <div className="mx-auto w-full max-w-7xl">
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
                    every permission.
                  </p>
                </div>
              )}
            </SessionProvider>
          </div>
        </main>
      </div>
    </div>
  )
}
