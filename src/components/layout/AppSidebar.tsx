import { useEffect, useState } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import { HiOutlineChevronDown } from 'react-icons/hi2'
import { cn } from '../../lib/cn'
import { portalApp } from '../../config/app'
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
 * Settlement-ledger rail: ink-violet spine in both themes, grouped
 * IA, hairline group rules. Pause state is the backend's own
 * (E103) — unconfirmed is shown as unconfirmed, never all-clear.
 * Role filtering is usability only; the backend enforces every
 * permission independently.
 */
export function AppSidebar({
  roles,
  onNavigate,
}: {
  roles?: string[]
  onNavigate?: () => void
}) {
  const { pathname } = useLocation()
  const visibleNav = primaryNav.filter((item) => canAccessRoute(roles, item.href))
  const groups = groupedNav(visibleNav)
  const activeSection = visibleNav.find(
    (item) =>
      item.href === pathname ||
      (item.href !== '/' && pathname.startsWith(`${item.href}/`)),
  )?.section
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

  return (
    <aside className="sticky top-0 flex h-screen w-[236px] shrink-0 flex-col bg-rail text-rail-fg">
      <div className="shrink-0 border-b border-rail-line px-[18px] pb-3.5 pt-[18px]">
        <div className="flex items-center gap-2.5">
          <span
            aria-hidden
            className="grid h-[30px] w-[30px] shrink-0 place-items-center rounded-[3px] bg-accent font-serif text-[17px] font-bold text-white"
          >
            S
          </span>
          <div className="min-w-0">
            <p className="truncate text-[15px] font-bold leading-tight text-white">{portalApp.orgLabel}</p>
            <p className="truncate text-[11px] uppercase tracking-[0.14em] text-rail-muted">
              {portalApp.name}
            </p>
          </div>
        </div>
        {canSeePause ? (
          <div
            className={cn(
              'mt-3.5 border border-rail-line border-l-[3px] px-2.5 py-2 text-xs',
              pause.kind === 'paused' ? 'border-l-danger' : 'border-l-success',
            )}
            role="status"
          >
            {pause.kind === 'checking' ? (
              <span className="text-rail-muted">Checking pause state…</span>
            ) : pause.kind === 'paused' ? (
              <>
                <b className="text-white">Settlement paused</b>
                <span className="block text-rail-muted">
                  {pause.reason || 'Global pause is active. See Configuration.'}
                </span>
              </>
            ) : pause.kind === 'open' ? (
              <>
                <b className="text-white">Settlement open</b>
                <span className="block text-rail-muted">No global pause is active.</span>
              </>
            ) : (
              <>
                <b className="text-white">Pause state unconfirmed</b>
                <span className="block text-rail-muted">
                  The pause service did not answer — this is not an all-clear.
                </span>
              </>
            )}
          </div>
        ) : null}
      </div>
      <nav className="flex-1 overflow-y-auto pb-4" aria-label="Primary">
        {groups.map((group) => {
          const open = !collapsed.has(group.section)
          return (
            <div key={group.section}>
              <button
                type="button"
                aria-expanded={open}
                onClick={() => toggle(group.section)}
                className="flex w-full items-center justify-between px-[18px] pb-1 pt-[18px] text-[10.5px] font-bold uppercase tracking-[0.16em] text-rail-muted transition-colors hover:text-white"
              >
                {group.section}
                <HiOutlineChevronDown
                  className={cn('h-3.5 w-3.5 transition-transform', !open && '-rotate-90')}
                  aria-hidden
                />
              </button>
              {open ? (
                <div>
                  {group.items.map((item) => {
                    const Icon = item.icon
                    return (
                      <NavLink
                        key={item.href}
                        to={item.href}
                        end={item.end}
                        onClick={onNavigate}
                        className={({ isActive }) =>
                          cn(
                            'flex items-center gap-2.5 border-l-[3px] border-transparent px-[18px] py-1.5 text-[13px] text-rail-fg transition-colors',
                            'hover:bg-rail-2 hover:text-white',
                            isActive && 'border-l-accent bg-rail-2 font-semibold text-white hover:bg-rail-2',
                          )
                        }
                      >
                        <Icon className="h-4 w-4 shrink-0" aria-hidden />
                        <span className="truncate">{item.label}</span>
                      </NavLink>
                    )
                  })}
                </div>
              ) : null}
            </div>
          )
        })}
      </nav>
      <div className="shrink-0 border-t border-rail-line px-[18px] py-3">
        <p className="mb-2 text-[10.5px] font-bold uppercase tracking-[0.16em] text-rail-muted">
          Quick actions
        </p>
        <div className="flex flex-wrap gap-1.5">
          {canAccessRoute(roles, '/institutions') ? (
            <NavLink
              to="/institutions?create=1"
              onClick={onNavigate}
              className="rounded-[3px] border border-rail-line px-2 py-1 text-xs font-semibold text-rail-fg hover:bg-rail-2 hover:text-white"
            >
              Create institution
            </NavLink>
          ) : null}
          {canAccessRoute(roles, '/approvals') ? (
            <NavLink
              to="/approvals"
              onClick={onNavigate}
              className="rounded-[3px] border border-rail-line px-2 py-1 text-xs font-semibold text-rail-fg hover:bg-rail-2 hover:text-white"
            >
              Approvals
            </NavLink>
          ) : null}
          {canAccessRoute(roles, '/settlements') ? (
            <NavLink
              to="/settlements?status=failed"
              onClick={onNavigate}
              className="rounded-[3px] border border-rail-line px-2 py-1 text-xs font-semibold text-rail-fg hover:bg-rail-2 hover:text-white"
            >
              Failed settlements
            </NavLink>
          ) : null}
        </div>
        <p className="mt-3 text-[11.5px] leading-snug text-rail-muted">
          Names first — IDs live in detail views and the audit log.
        </p>
      </div>
    </aside>
  )
}
