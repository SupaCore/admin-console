import { createContext, useContext, type ReactNode } from 'react'
import type { SessionUser } from '../api/session'
import { canPerform, type ConsoleAction } from './roles'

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
  children,
}: {
  action: ConsoleAction
  children: ReactNode
}) {
  const user = useSessionUser()
  if (!canPerform(user?.roles, action)) return null
  return <>{children}</>
}
