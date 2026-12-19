import { createContext, useContext, type ReactNode } from 'react'
import type { SessionUser } from '../api/session'
import { ACTION_ROLES, canPerform, consoleRoles, type ConsoleAction } from './roles'

/**
 * Signed-in session for role-gated visibility. Provided by
 * DashboardLayout from the real BFF session; null outside the protected
 * tree (login) or in isolated component tests, where gated actions are
 * hidden (fail-closed visibility — the backend still enforces).
 */
const SessionContext = createContext<SessionUser | null>(null)

export function SessionProvider({
  user,
  children,
}: {
  user: SessionUser
  children: ReactNode
}) {
  return <SessionContext.Provider value={user}>{children}</SessionContext.Provider>
}

export function useSessionUser(): SessionUser | null {
  return useContext(SessionContext)
}

/**
 * Render children only when the session role may perform the action.
 * Usability only — hiding a control is never the enforcement; the
 * backend re-checks the role on every call.
 */
export function RoleGate({
  action,
  label,
  children,
}: {
  action: ConsoleAction
  /**
   * When set, a signed-in user whose role cannot perform the action
   * sees one plain line naming the hidden control, the role it needs
   * and the role they hold — instead of the button silently vanishing
   * (leftover audit, 19 Dec 2026: harness admin could not tell why
   * "Create corridor" was missing). Leave unset for per-row controls,
   * where a notice per row would be noise.
   */
  label?: string
  children: ReactNode
}) {
  const user = useSessionUser()
  if (canPerform(user?.roles, action)) return <>{children}</>
  if (!label) return null
  const held = consoleRoles(user?.roles)
  return (
    <p className="mb-4 text-sm text-fg-muted" role="note">
      {label} needs the {ACTION_ROLES[action].join(' or ')} role. Your signed-in role is{' '}
      {held.length > 0 ? held.join(', ') : 'none recorded'}, so that button is hidden.
    </p>
  )
}
