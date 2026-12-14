import { useEffect, useState } from 'react'
import { HiOutlineBars3 } from 'react-icons/hi2'
import { Button } from '@heroui/react'
import { ThemeToggle } from '../ui/ThemeToggle'
import { GlobalSearch } from './GlobalSearch'
import { portalApp } from '../../config/app'
import type { SessionUser } from '../../api/session'

type AppHeaderProps = {
  context?: string
  onMenuPress?: () => void
  user?: SessionUser | null
  onSignOut?: () => void
}

function useLagosClock(): string {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000)
    return () => window.clearInterval(timer)
  }, [])
  return (
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Africa/Lagos',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(now) + ' WAT'
  )
}

/**
 * Ledger top strip: route context, name-first search (⌘K), Lagos
 * clock, light/dark toggle, signed-in user and sign out.
 */
export function AppHeader({ context, onMenuPress, user, onSignOut }: AppHeaderProps) {
  const primaryRole = user?.roles?.[0]
  const clock = useLagosClock()
  return (
    <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center justify-between gap-4 border-b border-line-strong bg-canvas px-4 md:px-6">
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
        <p className="hidden truncate font-mono text-[11px] uppercase tracking-[0.12em] text-fg-muted lg:block">
          {context ?? portalApp.tagline}
        </p>
      </div>
      <div className="flex flex-1 justify-center px-2">
        <GlobalSearch roles={user?.roles} />
      </div>
      <div className="flex shrink-0 items-center gap-2.5">
        <span className="hidden font-mono text-xs text-fg-muted xl:block" aria-hidden>
          {clock}
        </span>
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
