import { HiOutlineBars3 } from 'react-icons/hi2'
import { Button } from '@heroui/react'
import { ThemeToggle } from '../ui/ThemeToggle'
import { GlobalSearch } from './GlobalSearch'
import { portalApp } from '../../config/app'
import type { SessionUser } from '../../api/session'

type AppHeaderProps = {
  /** Light route context — page h1 remains the authoritative title. */
  context?: string
  onMenuPress?: () => void
  user?: SessionUser | null
  onSignOut?: () => void
}

/**
 * Sticky top bar (Wave 1 shell): route context, global search,
 * theme, signed-in user and sign out. Stays pinned while the page
 * scrolls underneath.
 */
export function AppHeader({ context, onMenuPress, user, onSignOut }: AppHeaderProps) {
  const primaryRole = user?.roles?.[0]
  return (
    <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center justify-between gap-4 border-b border-line bg-canvas-elevated/95 px-4 backdrop-blur md:px-6">
      <div className="flex min-w-0 items-center gap-3">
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
        <p className="hidden truncate text-sm font-medium text-fg lg:block">
          {context ?? portalApp.tagline}
        </p>
      </div>
      <div className="flex flex-1 justify-center px-2">
        <GlobalSearch roles={user?.roles} />
      </div>
      <div className="flex shrink-0 items-center gap-2.5">
        <ThemeToggle compact />
        {user ? (
          <>
            <p className="hidden truncate text-xs text-fg sm:block" data-testid="session-user">
              {user.name}
              {primaryRole ? <span className="text-fg-muted"> · {primaryRole}</span> : null}
            </p>
            <Button variant="secondary" size="sm" onPress={onSignOut}>
              Sign out
            </Button>
          </>
        ) : null}
      </div>
    </header>
  )
}
