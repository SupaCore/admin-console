import { Suspense, useEffect, useState } from 'react'
import { Link, Outlet, useLocation } from 'react-router-dom'
import { AppHeader } from '../components/layout/AppHeader'
import { AppSidebar } from '../components/layout/AppSidebar'
import { DataStateView, LoadingPage, stateForError, type DataState } from '../components/ui'
import { activeNavItem, groupedNav, primaryNav, routeTitles } from '../config/navigation'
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
  if (pathname.startsWith('/developer-go-live/revocation-approvals/')) return routeTitles['/developer-go-live/revocation-approvals/:approvalId']
  if (pathname.startsWith('/developer-go-live/')) return routeTitles['/developer-go-live/:requestId']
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
  // Longest match wins: /treasury/reserves must light Reserves only,
  // never Treasury as well (prefix match lit both tabs).
  const active = activeNavItem(visible, pathname)
  if (!active) return null
  const group = groupedNav(visible).find((g) => g.section === active.section)
  if (!group || group.items.length < 2) return null
  return (
    <div className="shrink-0 overflow-x-auto border-b border-line bg-canvas-elevated px-4 md:px-8">
      <nav aria-label={`${active.section} pages`} className="mx-auto flex w-full max-w-[1280px] gap-1">
        {group.items.map((item) => {
          const isActive = item.href === active.href
          return (
            <Link
              key={item.href}
              to={item.href}
              aria-current={isActive ? 'page' : undefined}
              className={cn(
                'relative shrink-0 px-3 py-2.5 text-sm transition-colors',
                isActive ? 'font-medium text-fg' : 'text-fg-muted hover:text-fg',
              )}
            >
              {item.label}
              {isActive ? (
                <span className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-accent" aria-hidden />
              ) : null}
            </Link>
          )
        })}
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
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const [signingOut, setSigningOut] = useState(false)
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
    if (signingOut) return
    // Take the dashboard down at once: while the BFF logout runs
    // and the browser leaves for the identity service, only the
    // full-page loader (theme tokens, readable in light and dark)
    // is on screen — no dashboard flash, no console /login
    // interstitial to click through. Sign-out is an explicit user
    // action, so it also clears the automatic-redirect loop guard:
    // the straight-to-sign-in navigation is never blocked by it.
    setSigningOut(true)
    clearLoginRedirectGuard()
    void logout()
      .catch(() => {
        // Even if the BFF call fails, the local session is dropped
        // (logout invalidates it in its finally) and the user still
        // lands on the identity sign-in, not back on the dashboard.
      })
      .finally(() => {
        loginNavigator.go(loginUrl('/'))
      })
  }

  if (signingOut) {
    return <LoadingPage fullPage label="Signing out…" />
  }

  if (sessionError) {
    // No partial shell on a failed session check either: the error
    // stands alone full-page, with its Retry, until a session exists.
    return (
      <div className="flex min-h-dvh w-full items-center justify-center bg-canvas px-4 py-10">
        <div className="w-full max-w-2xl">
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
    // Founder walk 16 Dec 2026: initial load / auth check / sign-in
    // redirect shows ONLY a full-page loader (logo + spinner). The
    // old skeleton shell painted a sidebar first and then swapped to
    // the real one — the shrink/flash. No header, no sidebar, no
    // content until the session resolves; LoadingPage hard-stops
    // with an error + Reload after 10s, so this never traps.
    return <LoadingPage fullPage />
  }

  return (
    // Column shell (founder walk 16 Dec 2026): the header is the
    // first row and spans the full viewport width edge-to-edge;
    // sidebar + content sit in the row below it. The header must
    // never be inset to the content column beside the sidebar.
    <div className="flex min-h-dvh w-full flex-col bg-canvas">
      <a
        href="#console-main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-[70] focus:bg-canvas-elevated focus:px-3 focus:py-2 focus:text-sm focus:font-semibold"
      >
        Skip to content
      </a>
      <AppHeader
        context={context}
        onMenuPress={() => setMobileNavOpen((v) => !v)}
        user={user}
        onSignOut={handleSignOut}
      />
      <div className="flex w-full min-w-0 flex-1">
        <div className="hidden shrink-0 md:block">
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
              <AppSidebar roles={user.roles} onNavigate={() => setMobileNavOpen(false)} className="top-0 h-full" />
            </div>
          </div>
        ) : null}
        <div className="flex min-w-0 flex-1 flex-col">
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
                      Your signed-in role (
                      {consoleRoles(user.roles)
                        .map((role) => role.charAt(0).toUpperCase() + role.slice(1))
                        .join(', ') || 'none'}
                      ) does not include this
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
    </div>
  )
}
