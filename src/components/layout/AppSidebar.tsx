import { NavLink } from 'react-router-dom'
import { cn } from '../../lib/cn'
import { portalApp } from '../../config/app'
import { primaryNav } from '../../config/navigation'
import { canAccessRoute } from '../../auth/roles'

export function AppSidebar({
  roles,
  onNavigate,
}: {
  /** Session roles — nav shows only screens the role may use. */
  roles?: string[]
  /** Close mobile drawer after navigation. */
  onNavigate?: () => void
}) {
  const visibleNav = primaryNav.filter((item) => canAccessRoute(roles, item.href))
  return (
    <aside className="flex h-full w-60 flex-col border-r border-line bg-sidebar">
      <div className="flex h-14 items-center gap-2.5 border-b border-line px-4">
        <img src="/brand/mark.png" alt="" className="h-7 w-7 shrink-0 object-contain dark:invert" aria-hidden />
        <div className="min-w-0">
          <p className="truncate text-[10px] font-medium uppercase tracking-wider text-fg-muted">
            {portalApp.orgLabel}
          </p>
          <p className="truncate text-sm font-semibold text-fg">{portalApp.name}</p>
        </div>
      </div>
      <nav className="flex-1 space-y-0.5 overflow-y-auto p-2" aria-label="Primary">
        {visibleNav.map((item, index) => {
          const Icon = item.icon
          const previousSection = index === 0 ? undefined : visibleNav[index - 1].section
          const showHeading = item.section !== undefined && item.section !== previousSection
          return (
            <div key={item.href}>
              {showHeading ? (
                <p className="px-3 pb-1 pt-3 text-[10px] font-semibold uppercase tracking-wider text-fg-muted">
                  {item.section}
                </p>
              ) : null}
              <NavLink
                to={item.href}
                end={item.end}
                onClick={onNavigate}
                className={({ isActive }) =>
                  cn(
                    'relative flex items-center gap-2.5 rounded-[var(--radius-control)] px-3 py-1.5 text-[13px] font-medium text-fg-muted transition-colors',
                    'hover:bg-canvas-subtle hover:text-fg',
                    isActive && 'bg-canvas-subtle text-fg',
                  )
                }
              >
                {({ isActive }) => (
                  <>
                    {isActive ? (
                      <span
                        className="absolute inset-y-1 left-0 w-0.5 rounded-full bg-accent"
                        aria-hidden
                      />
                    ) : null}
                    <Icon className={cn('h-4 w-4 shrink-0', isActive && 'text-accent-text')} aria-hidden />
                    <span>{item.label}</span>
                  </>
                )}
              </NavLink>
            </div>
          )
        })}
      </nav>
    </aside>
  )
}
