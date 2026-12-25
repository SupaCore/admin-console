import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { HiOutlineChevronDown, HiOutlinePlus } from 'react-icons/hi2'
import { activeNavItem } from '../../config/navigation'
import { cn } from '../../lib/cn'
import { groupedNav, primaryNav } from '../../config/navigation'
import { canAccessRoute } from '../../auth/roles'
import { fetchPauseState } from '../../api'

type PauseView =
  | { kind: 'hidden' }
  | { kind: 'checking' }
  | { kind: 'open' }
  | { kind: 'paused'; reason?: string | null }
  | { kind: 'unconfirmed' }

/**
 * Mercury-calm sidebar: grouped dense rows (logo beside the
 * name lives in the top bar, per the approved demo)
 * (Linear), quick actions, and a Vercel-style status panel.
 * Pause state is the backend's own — unconfirmed is shown as
 * unconfirmed, never all-clear. Role filtering is usability only;
 * the backend enforces every permission independently.
 */
export function AppSidebar({
  roles,
  onNavigate,
  className,
}: {
  roles?: string[]
  onNavigate?: () => void
  /** Layout override (mobile overlay passes top-0 h-full). */
  className?: string
}) {
  const { pathname } = useLocation()
  const visibleNav = primaryNav.filter((item) => canAccessRoute(roles, item.href))
  const groups = groupedNav(visibleNav)
  const activeItem = activeNavItem(visibleNav, pathname)
  const activeSection = activeItem?.section
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set())
  const [seenPathname, setSeenPathname] = useState(pathname)
  if (pathname !== seenPathname) {
    setSeenPathname(pathname)
    if (activeSection && collapsed.has(activeSection)) {
      const next = new Set(collapsed)
      next.delete(activeSection)
      setCollapsed(next)
    }
  }
  const toggle = (section: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev)
      if (next.has(section)) next.delete(section)
      else next.add(section)
      return next
    })

  const canSeePause = canAccessRoute(roles, '/config')
  const [pause, setPause] = useState<PauseView>({ kind: 'checking' })
  useEffect(() => {
    if (!canSeePause) return
    let cancelled = false
    fetchPauseState()
      .then((state) => {
        if (cancelled) return
        const global = state.globalPause
        const engine = state.enginePause
        if (global?.active || engine?.active) {
          setPause({ kind: 'paused', reason: global?.reason ?? engine?.reason })
        } else if (global && global.active === false) {
          setPause({ kind: 'open' })
        } else {
          setPause({ kind: 'unconfirmed' })
        }
      })
      .catch(() => {
        if (!cancelled) setPause({ kind: 'unconfirmed' })
      })
    return () => {
      cancelled = true
    }
  }, [canSeePause])

  // Only an action that creates something carries a '+' icon;
  // plain navigation shortcuts must not look like create actions.
  const quickActions = [
    canAccessRoute(roles, '/institutions')
      ? { label: 'Create institution', href: '/institutions?create=1', creates: true }
      : null,
    canAccessRoute(roles, '/approvals')
      ? { label: 'Approvals', href: '/approvals', creates: false }
      : null,
    canAccessRoute(roles, '/settlements')
      ? { label: 'Failed settlements', href: '/settlements?status=failed', creates: false }
      : null,
  ].filter((a): a is { label: string; href: string; creates: boolean } => a !== null)

  return (
    <aside
      className={cn(
        // Below the full-width header (h-14): stick under it, not over it.
        'sticky top-14 flex h-[calc(100dvh-3.5rem)] w-[240px] max-w-[85vw] shrink-0 flex-col overflow-hidden border-r border-line bg-sidebar',
        className,
      )}
    >
      <div className="shrink-0 px-4 pb-3 pt-4">
        {canSeePause ? (
          <div
            className="rounded-lg border border-line bg-canvas-elevated px-3 py-2.5"
            role="status"
          >
            <p className="flex items-center gap-2 text-[13px] font-medium text-fg">
              <span
                aria-hidden
                className={cn(
                  'h-2 w-2 shrink-0 rounded-full',
                  pause.kind === 'paused'
                    ? 'bg-danger'
                    : pause.kind === 'open'
                      ? 'bg-success'
                      : 'bg-warning',
                )}
              />
              {pause.kind === 'checking'
                ? 'Checking settlement status…'
                : pause.kind === 'paused'
                  ? 'Global pause on'
                  : pause.kind === 'open'
                    ? 'Global pause off'
                    : 'Pause state unconfirmed'}
            </p>
            {pause.kind === 'paused' ? (
              <p className="mt-1 text-xs text-fg-muted">
                {pause.reason || 'Global pause is active. See Configuration.'}
              </p>
            ) : pause.kind === 'unconfirmed' ? (
              <p className="mt-1 text-xs text-fg-muted">Not an all-clear.</p>
            ) : null}
          </div>
        ) : null}
      </div>
      <nav className="sidebar-nav relative z-0 min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-6" aria-label="Primary">
        {groups.map((group) => {
          const open = !collapsed.has(group.section)
          return (
            <div key={group.section} className="mt-4 first:mt-1">
              <button
                type="button"
                aria-expanded={open}
                onClick={() => toggle(group.section)}
                className="flex w-full items-center justify-between rounded-md px-2 py-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-rail-muted transition-colors hover:text-fg"
              >
                {group.section}
                <HiOutlineChevronDown
                  className={cn('h-3.5 w-3.5 transition-transform', !open && '-rotate-90')}
                  aria-hidden
                />
              </button>
              {open ? (
                <div className="mt-0.5 flex flex-col gap-px">
                  {group.items.map((item) => {
                    const Icon = item.icon
                    return (
                      <Link
                        key={item.href}
                        to={item.href}
                        onClick={() => {
                          if (item.href === pathname) window.scrollTo({ top: 0, behavior: 'smooth' })
                          onNavigate?.()
                        }}
                        aria-current={item.href === activeItem?.href ? 'page' : undefined}
                        className={cn(
                          'flex h-8 items-center gap-2.5 rounded-md px-2 text-sm text-rail-fg transition-colors',
                          'hover:bg-canvas-subtle hover:text-fg',
                          item.href === activeItem?.href &&
                            'bg-accent-soft font-medium text-accent-text hover:bg-accent-soft hover:text-accent-text',
                        )}
                      >
                        <Icon className="h-4 w-4 shrink-0" aria-hidden />
                        <span className="truncate">{item.label}</span>
                      </Link>
                    )
                  })}
                </div>
              ) : null}
            </div>
          )
        })}
      </nav>
      {quickActions.length > 0 ? (
        <div className="relative z-10 shrink-0 border-t border-line bg-sidebar px-4 py-3 shadow-[0_-8px_16px_-12px_rgba(0,0,0,0.35)]">
          <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-rail-muted">
            Quick actions
          </p>
          <div className="flex flex-col gap-1">
            {quickActions.map((action) => (
              <Link
                key={action.href}
                to={action.href}
                onClick={onNavigate}
                className="flex h-8 items-center gap-2 rounded-md border border-line bg-canvas-elevated px-2.5 text-[13px] font-medium text-fg transition-colors hover:bg-canvas-subtle"
              >
                {action.creates ? (
                  <HiOutlinePlus className="h-3.5 w-3.5 shrink-0 text-fg-muted" aria-hidden />
                ) : null}
                <span className="truncate">{action.label}</span>
              </Link>
            ))}
          </div>
        </div>
      ) : null}
    </aside>
  )
}
