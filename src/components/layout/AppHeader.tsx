import { HiOutlineBars3 } from 'react-icons/hi2'
import { Button } from '@heroui/react'
import { ThemeToggle } from '../ui/ThemeToggle'
import { portalApp } from '../../config/app'
import type { SessionUser } from '../../api/session'

type AppHeaderProps = {
  title?: string
  onMenuPress?: () => void
  /** Signed-in user (from `/auth/session`). Shown with the primary role; cosmetic only — the BFF re-checks the role on every call. */
  user?: SessionUser | null
  onSignOut?: () => void
}

export function AppHeader({ title, onMenuPress, user, onSignOut }: AppHeaderProps) {
  const primaryRole = user?.roles[0]
  return (
    <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-line bg-canvas-elevated px-4 md:px-6">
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
        <p className="truncate text-sm text-fg-muted">{title ?? portalApp.tagline}</p>
      </div>
      <div className="flex items-center gap-3">
        <ThemeToggle compact />
        {user ? (
          <>
            <p className="hidden truncate text-sm text-fg sm:block" data-testid="session-user">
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
