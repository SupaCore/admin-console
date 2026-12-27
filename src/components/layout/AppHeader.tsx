import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  HiOutlineArrowRightOnRectangle,
  HiOutlineBars3,
  HiOutlineBell,
  HiOutlineChevronDown,
  HiOutlineCog6Tooth,
} from 'react-icons/hi2'
import { Button } from '@heroui/react'
import { ThemeToggle } from '../ui/ThemeToggle'
import { GlobalSearch } from './GlobalSearch'
import { environmentLabel } from '../../config/env'
import { portalApp } from '../../config/app'
import { canAccessRoute, consoleRoles } from '../../auth/roles'
import { fetchIncidents } from '../../api'
import { cn } from '../../lib/cn'
import type { SessionUser } from '../../api/session'

type AppHeaderProps = {
  context?: string
  onMenuPress?: () => void
  user?: SessionUser | null
  onSignOut?: () => void
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return '?'
  return (parts[0][0] + (parts[1]?.[0] ?? '')).toUpperCase()
}

/**
 * Vercel-style top bar: context, environment, name-first search
 * (⌘K), notifications (live incident count, no badge when the
 * count cannot be read), light/dark icon toggle, profile menu.
 */
export function AppHeader({ context, onMenuPress, user, onSignOut }: AppHeaderProps) {
  // Plain role label ("Admin", "Read-only") — internal identity
  // roles are already filtered out by consoleRoles, and the raw
  // lowercase backend token is never shown.
  const rawPrimaryRole = consoleRoles(user?.roles)[0]
  const primaryRole = rawPrimaryRole
    ? rawPrimaryRole.charAt(0).toUpperCase() + rawPrimaryRole.slice(1)
    : undefined
  const env = environmentLabel()
  const [profileOpen, setProfileOpen] = useState(false)
  const profileRef = useRef<HTMLDivElement>(null)
  const [incidentCount, setIncidentCount] = useState<number | null>(null)
  const canSeeAlerts = canAccessRoute(user?.roles, '/alerts')

  useEffect(() => {
    if (!user || !canSeeAlerts) return
    let cancelled = false
    fetchIncidents({}, { page: 1, pageSize: 1 })
      .then((page) => {
        if (!cancelled) setIncidentCount(page.page.totalItems)
      })
      .catch(() => {
        if (!cancelled) setIncidentCount(null)
      })
    return () => {
      cancelled = true
    }
  }, [user, canSeeAlerts])

  useEffect(() => {
    if (!profileOpen) return
    const onPointer = (event: MouseEvent) => {
      if (profileRef.current && !profileRef.current.contains(event.target as Node)) {
        setProfileOpen(false)
      }
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setProfileOpen(false)
    }
    document.addEventListener('mousedown', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [profileOpen])

  return (
    <header data-testid="app-header" className="glass sticky top-0 z-30 flex h-14 w-full max-w-none shrink-0 items-center gap-3 border-b border-line px-3 sm:px-4 md:px-6">
      <div className="flex min-w-0 items-center gap-2.5">
        <Button
          className="md:hidden"
          variant="ghost"
          size="sm"
          isIconOnly
          aria-label="Toggle navigation"
          onPress={onMenuPress}
        >
          <HiOutlineBars3 className="h-5 w-5" />
        </Button>
        <Link to="/" className="flex shrink-0 items-center gap-2.5" aria-label={`${portalApp.orgLabel} ${portalApp.name} — home`}>
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-inner)] bg-white ring-1 ring-black/5"><img src="/brand/mark.png" alt="" width={28} height={28} className="h-7 w-7 object-contain" /></span>
          <span className="hidden text-base font-semibold tracking-tight text-fg sm:block">
            {portalApp.orgLabel}
          </span>
        </Link>
        {context ? <span className="sr-only">{context}</span> : null}
        <span
          data-testid="environment-label"
          className={cn(
            'hidden shrink-0 rounded-full border px-2 py-0.5 text-caption font-semibold sm:inline-block',
            env === 'Production'
              ? 'border-line-strong text-fg-muted'
              : 'border-accent/40 bg-accent-soft text-accent-text',
          )}
        >
          {env}
        </span>
      </div>
      <div className="flex min-w-0 flex-1 justify-center px-1">
        <GlobalSearch roles={user?.roles} />
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        {user && canSeeAlerts ? (
          <Link
            to="/alerts"
            aria-label={
              incidentCount !== null && incidentCount > 0
                ? `Notifications — ${incidentCount} incident${incidentCount === 1 ? '' : 's'}`
                : 'Notifications'
            }
            className="relative grid h-8 w-8 place-items-center rounded-[var(--radius-control)] text-fg-muted transition-colors hover:bg-canvas-subtle hover:text-fg"
          >
            <HiOutlineBell className="h-[18px] w-[18px]" aria-hidden />
            {incidentCount !== null && incidentCount > 0 ? (
              <span className="absolute -right-0.5 -top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-danger px-1 text-caption font-semibold leading-none text-white">
                {incidentCount > 99 ? '99+' : incidentCount}
              </span>
            ) : null}
          </Link>
        ) : null}
        <ThemeToggle compact />
        {user ? (
          <div className="relative" ref={profileRef}>
            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={profileOpen}
              aria-label={`Profile — ${user.name}`}
              onClick={() => setProfileOpen((v) => !v)}
              className="flex items-center gap-2 rounded-[var(--radius-control)] py-1 pl-1 pr-1.5 transition-colors hover:bg-canvas-subtle"
            >
              <span
                aria-hidden
                className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-accent text-caption font-semibold text-white"
              >
                {initials(user.name)}
              </span>
              <span className="hidden min-w-0 text-left xl:block" data-testid="session-user">
                <span className="block max-w-[140px] truncate text-label font-medium leading-tight text-fg">
                  {user.name}
                </span>
                {primaryRole ? (
                  <span className="block truncate text-caption leading-tight text-fg-muted">
                    {primaryRole}
                  </span>
                ) : null}
              </span>
              <HiOutlineChevronDown className="hidden h-3.5 w-3.5 text-fg-muted sm:block" aria-hidden />
            </button>
            {profileOpen ? (
              <div
                role="menu"
                className="glass-strong absolute right-0 top-full z-40 mt-1.5 w-56 overflow-hidden rounded-[var(--radius-panel)] border border-line py-1 shadow-[var(--shadow)]"
              >
                <div className="border-b border-line px-3.5 py-2.5" data-testid="session-user-menu">
                  <p className="truncate text-sm font-medium text-fg">{user.name}</p>
                  {primaryRole ? <p className="truncate text-xs text-fg-muted">{primaryRole}</p> : null}
                </div>
                <Link
                  to="/settings"
                  role="menuitem"
                  onClick={() => setProfileOpen(false)}
                  className="flex items-center gap-2.5 px-3.5 py-2 text-sm text-fg transition-colors hover:bg-canvas-subtle"
                >
                  <HiOutlineCog6Tooth className="h-4 w-4 text-fg-muted" aria-hidden />
                  Settings
                </Link>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setProfileOpen(false)
                    onSignOut?.()
                  }}
                  className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-sm text-fg transition-colors hover:bg-canvas-subtle"
                >
                  <HiOutlineArrowRightOnRectangle className="h-4 w-4 text-fg-muted" aria-hidden />
                  Sign out
                </button>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </header>
  )
}
