import { useState } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import { HiOutlineChevronDown } from 'react-icons/hi2'
import { cn } from '../../lib/cn'
import { portalApp } from '../../config/app'
import { groupedNav, primaryNav } from '../../config/navigation'
import { canAccessRoute } from '../../auth/roles'

/**
 * Grouped, collapsible sidebar (Wave 1 shell).
 * Sticky full-height rail; each section folds away, and the section
 * holding the current page always re-opens on navigation so the
 * active item is never hidden. Role filtering is usability only —
 * the backend enforces every permission independently.
 */
export function AppSidebar({
  roles,
  onNavigate,
}: {
  /** Session roles — nav shows only screens the role may use. */
  roles?: string[]
  /** Close mobile drawer after navigation. */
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
    // Navigation re-opens the section holding the new page.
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

  return (
    <aside className="sticky top-0 flex h-screen w-[232px] shrink-0 flex-col border-r border-line bg-sidebar">
      <div className="flex h-14 shrink-0 items-center gap-2.5 border-b border-line px-4">
        <img src="/brand/mark.png" alt="" className="h-7 w-7 shrink-0 object-contain dark:invert" aria-hidden />
        <div className="min-w-0">
          <p className="truncate text-[10px] font-medium uppercase tracking-wider text-fg-muted">
            {portalApp.orgLabel}
          </p>
          <p className="truncate text-sm font-semibold text-fg">{portalApp.name}</p>
        </div>
      </div>
      <nav className="flex-1 overflow-y-auto p-2" aria-label="Primary">
        {groups.map((group) => {
          const open = !collapsed.has(group.section)
          return (
            <div key={group.section} className="mb-1">
              <button
                type="button"
                aria-expanded={open}
                onClick={() => toggle(group.section)}
                className="flex w-full items-center justify-between rounded-[var(--radius-control)] px-3 pb-1 pt-3 text-[10px] font-semibold uppercase tracking-wider text-fg-muted transition-colors hover:text-fg"
              >
                {group.section}
                <HiOutlineChevronDown
                  className={cn('h-3.5 w-3.5 transition-transform', !open && '-rotate-90')}
                  aria-hidden
                />
              </button>
              {open ? (
                <div className="space-y-0.5">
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
                            'relative flex items-center gap-2.5 rounded-[var(--radius-control)] px-3 py-1.5 text-[13px] font-medium text-fg-muted transition-colors',
                            'hover:bg-canvas-subtle hover:text-fg',
                            isActive && 'bg-accent/10 font-semibold text-accent-text hover:bg-accent/10 hover:text-accent-text',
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
      <p className="shrink-0 border-t border-line px-4 py-3 text-[11px] leading-snug text-fg-muted">
        Names first — IDs live in detail views and the audit log.
      </p>
    </aside>
  )
}
