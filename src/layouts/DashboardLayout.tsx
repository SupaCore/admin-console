import { Suspense, useEffect, useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { AppHeader } from '../components/layout/AppHeader'
import { AppSidebar } from '../components/layout/AppSidebar'
import { DataStateView, LoadingPage, stateForError, type DataState } from '../components/ui'
import { groupedNav, primaryNav, routeTitles } from '../config/navigation'
import { cn } from '../lib/cn'
import {
  beginLoginRedirect,
  clearLoginRedirectGuard,
  getSession,
  invalidateSession,
  isApiError,
  loginNavigator,
  loginUrl,
  logout,
  type SessionUser,
} from '../api'
import { canAccessRoute, consoleRoles } from '../auth/roles'
import { SessionProvider } from '../auth/session-context'
import { TelemetryErrorBoundary } from '../telemetry/TelemetryErrorBoundary'

function titleForPathname(pathname: string): string {
  if (routeTitles[pathname]) return routeTitles[pathname]
  if (pathname.startsWith('/settlements/')) return routeTitles['/settlements/:id']
  if (pathname.startsWith('/ledger/journals/')) return routeTitles['/ledger/journals/:id']
  if (pathname.startsWith('/rails/')) return routeTitles['/rails/:rail']
  if (pathname.startsWith('/institutions/')) return routeTitles['/institutions/:id']
  if (pathname.startsWith('/kyb/')) return routeTitles['/kyb/:institutionId']
  if (pathname.startsWith('/approvals/')) return routeTitles['/approvals/:id']
  return 'Dashboard'
}

/**
 * Vercel-style top tabs: the active sidebar section's pages as an
 * underline tab row under the header. Single-page sections get no
 * tab row. Role filtering matches the sidebar (usability only).
 */
function SectionTopTabs({ pathname, roles }: { pathname: string; roles?: string[] }) {
  const visible = primaryNav.filter((item) => canAccessRoute(roles, item.href))
  const active = visible.find(
    (item) =>
      item.href === pathname || (item.href !== '/' && pathname.startsWith(`${item.href}/`)),
  )
  if (!active) return null
  const group = groupedNav(visible).find((g) => g.section === active.section)
  if (!group || group.items.length < 2) return null
  return (
    <div className="shrink-0 overflow-x-auto border-b border-line bg-canvas-elevated px-4 md:px-8">
      <nav aria-label={`${active.section} pages`} className="mx-auto flex w-full max-w-[1280px] gap-1">
        {group.items.map((item) => (
          <NavLink
            key={item.href}
            to={item.href}
            end={item.end}
            className={({ isActive }) =>
              cn(
                'relative shrink-0 px-3 py-2.5 text-sm transition-colors',
                isActive ? 'font-medium text-fg' : 'text-fg-muted hover:text-fg',
              )
            }
          >
            {({ isActive }) => (
              <>
                {item.label}
                {isActive ? (
                  <span className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-accent" aria-hidden />
                ) : null}
              </>
            )}
          </NavLink>
        ))}
      </nav>
    </div>
  )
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
  const context = titleForPathname(pathname)

  useEffect(() => {
    let cancelled = false
    getSession()
      .then((sessionUser) => {
        if (cancelled) return
        // A working session ends any redirect cycle: the next genuine
        // expiry gets a fresh automatic redirect.
        clearLoginRedirectGuard()
        setUser(sessionUser)
      })
      .catch((error: unknown) => {
        if (cancelled) return
        if (isApiError(error) && error.kind === 'unauthorized') {
          invalidateSession()
          // Founder direction 2026-12-14: no session → straight to the
          // identity service (Keycloak via the gateway), no intermediate
          // console sign-in screen. With a session, dashboard renders.
          // The loading state stays up while the browser navigates away.
          // Loop guard: if the callback keeps returning without a
          // usable session, stop bouncing and show the failure with a
          // manual retry instead of Loading forever.
          if (beginLoginRedirect()) {
            loginNavigator.go(loginUrl(pathname + search))
          } else {
            setSessionError({
              status: 'unavailable',
              detail:
                'Sign-in keeps returning without a session, so we stopped redirecting. ' +
                'Retry to try signing in again — if it keeps happening, the session ' +
                'cookie is not sticking or the identity callback is failing.',
              requestId: error.requestId,
            })
          }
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
    window.scrollTo({ top: 0 })
  }, [pathname])

  const handleSignOut = () => {
    void logout().finally(() => {
      navigate('/login?signedOut=1', { replace: true })
    })
  }

  if (sessionError) {
    return (
      <div className="min-h-screen bg-canvas">
        <AppHeader context={context} />
        <div className="mx-auto w-full max-w-2xl p-4 pt-10">
          <DataStateView
            state={sessionError}
            onRetry={() => {
              // A human retry is never blocked by the loop guard.
              clearLoginRedirectGuard()
              window.location.reload()
            }}
          />
        </div>
      </div>
    )
  }

  if (!user) {
    // Never blank while the session check runs: the shell frame
    // (header + sidebar rail) paints first, content follows.
    return (
      <div className="flex min-h-screen bg-canvas" aria-busy="true">
        <div
          className="sticky top-0 hidden h-screen w-[240px] shrink-0 flex-col border-r border-line bg-sidebar px-2 pt-4 md:flex"
          aria-hidden
        >
          {['Overview', 'Institutions', 'KYB / KYC', 'Approvals', 'Assets', 'Settlements', 'Ledger', 'Treasury', 'Fees & routing', 'Users & roles'].map(
            (label) => (
              <p key={label} className="flex h-8 items-center rounded-md px-2 text-sm text-rail-fg">
                {label}
              </p>
            ),
          )}
        </div>
        <div className="flex min-w-0 flex-1 flex-col">
          <AppHeader context={context} />
          <main className="min-w-0 flex-1 px-4 py-6 md:px-8">
            <div className="mx-auto w-full max-w-[1280px]">
              <LoadingPage />
            </div>
          </main>
        </div>
      </div>
    )
  }

  return (
    <div className="flex min-h-screen bg-canvas">
      <a
        href="#console-main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-[70] focus:bg-canvas-elevated focus:px-3 focus:py-2 focus:text-sm focus:font-semibold"
      >
        Skip to content
      </a>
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
        <SectionTopTabs pathname={pathname} roles={user.roles} />
        <main id="console-main" className={cn('min-w-0 flex-1 px-4 py-6 md:px-8')}>
          <div className="mx-auto w-full max-w-[1280px]">
            <SessionProvider user={user}>
              {canAccessRoute(user.roles, pathname) ? (
                <TelemetryErrorBoundary key={pathname}>
                  <Suspense fallback={<LoadingPage />}>
                    <Outlet />
                  </Suspense>
                </TelemetryErrorBoundary>
              ) : (
                <div className="mx-auto w-full max-w-2xl" role="alert">
                  <h1 className="text-lg font-semibold text-fg">Not available for your role</h1>
                  <p className="mt-2 text-sm text-fg-muted">
                    Your signed-in role ({consoleRoles(user.roles).join(', ') || 'none'}) does not include this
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
