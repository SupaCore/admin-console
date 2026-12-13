import { NavLink } from 'react-router-dom'
import { cn } from '../../lib/cn'
import { portalApp } from '../../config/app'
import { primaryNav } from '../../config/navigation'
import { canAccessRoute } from '../../auth/roles'

export function AppSidebar({
  collapsed,
  roles,
}: {
  collapsed?: boolean
  /** Session roles (real token claims via /auth/session). Nav shows only
   * screens the role may use — usability only; the backend enforces. */
  roles?: string[]
}) {
  const visibleNav = primaryNav.filter((item) => canAccessRoute(roles, item.href))
  return (
    <aside
      className={cn(
        'flex h-full flex-col border-r border-line bg-sidebar',
        collapsed ? 'w-16' : 'w-60',
      )}
    >
      <div className="flex h-14 items-center gap-2 border-b border-line px-4">
        <img src="/brand/mark.png" alt="" className="h-8 w-8 shrink-0 object-contain dark:invert" aria-hidden />
        {!collapsed ? (
          <div className="min-w-0">
            <p className="truncate text-xs font-medium uppercase tracking-wide text-fg-muted">{portalApp.orgLabel}</p>
            <p className="truncate text-sm font-semibold text-fg">{portalApp.name}</p>
          </div>
        ) : null}
      </div>
      <nav className="flex-1 space-y-1 overflow-y-auto p-2" aria-label="Primary">
        {visibleNav.map((item, index) => {
          const Icon = item.icon
          const previousSection = index === 0 ? undefined : visibleNav[index - 1].section
          const showHeading = item.section !== undefined && item.section !== previousSection
          return (
            <div key={item.href}>
              {showHeading && !collapsed ? (
                <p className="px-3 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-wide text-fg-muted">
                  {item.section}
                </p>
              ) : null}
              <NavLink
                to={item.href}
                end={item.end}
                className={({ isActive }) =>
                  cn(
                    'flex items-center gap-3 rounded-[var(--radius-control)] px-3 py-2 text-sm font-medium text-fg-muted transition-colors',
                    'hover:bg-canvas-subtle hover:text-fg',
                    isActive && 'bg-accent/10 text-accent-text',
                    collapsed && 'justify-center px-2',
                  )
                }
                title={collapsed ? item.label : undefined}
              >
                <Icon className="h-5 w-5 shrink-0" aria-hidden />
                {!collapsed ? <span>{item.label}</span> : null}
              </NavLink>
            </div>
          )
        })}
      </nav>
    </aside>
  )
}
