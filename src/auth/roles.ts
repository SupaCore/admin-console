/**
 * Frontend role gating (founder decision, 13 Dec 2026).
 *
 * Roles come from the real BFF session (`GET /api/v1/auth/session`,
 * `SessionUser.roles` — the signed-in user's token claims, server-side).
 * Nothing here is a mock or a simulated permission.
 *
 * This is a USABILITY layer only: it hides screens and actions the
 * signed-in role cannot use, so operators are not offered controls that
 * will only 403. It is NOT security enforcement. The backend (api-gateway
 * Admin BFF role gates) independently enforces every permission on every
 * call, and a hidden screen or button grants nothing and denies nothing.
 *
 * The matrix below mirrors the backend BFF gates (adminbff deny reasons,
 * verified against the A4 gate-3 RBAC probe): e.g. overview/settlements
 * admin+read-only+compliance, users/RBAC admin only, network/corridors
 * admin+ops+auditor+read-only, mutations admin only except approval
 * decisions (admin+compliance). When the backend matrix changes, update
 * this file in the same change — the backend remains authoritative if
 * the two ever disagree.
 */

/** Canonical backend role names (pkg/auth rbac.go). */
export type ConsoleRole =
  | 'admin'
  | 'operator'
  | 'treasury'
  | 'compliance'
  | 'auditor'
  | 'read-only'

/**
 * Normalise a raw session role onto the canonical name, mirroring
 * pkg/auth.normalizeRole (ops -> operator, audit -> auditor). Unknown
 * roles (issuer, developer, service, default-roles, offline_access, …)
 * return null: they hold no Admin screen.
 */
export function normalizeRole(role: string): ConsoleRole | null {
  switch (role.trim().toLowerCase()) {
    case 'admin':
      return 'admin'
    case 'operator':
    case 'ops':
      return 'operator'
    case 'treasury':
      return 'treasury'
    case 'compliance':
      return 'compliance'
    case 'auditor':
    case 'audit':
      return 'auditor'
    case 'read-only':
      return 'read-only'
    default:
      return null
  }
}

/** Canonical, de-duplicated Admin roles held by the session. */
export function consoleRoles(sessionRoles: readonly string[] | undefined): ConsoleRole[] {
  const out: ConsoleRole[] = []
  for (const raw of sessionRoles ?? []) {
    const role = normalizeRole(raw)
    if (role && !out.includes(role)) out.push(role)
  }
  return out
}

export function hasAnyRole(
  sessionRoles: readonly string[] | undefined,
  allowed: readonly ConsoleRole[],
): boolean {
  const held = consoleRoles(sessionRoles)
  return allowed.some((role) => held.includes(role))
}

const ADMIN_READONLY: ConsoleRole[] = ['admin', 'read-only']
const ADMIN_READONLY_COMPLIANCE: ConsoleRole[] = ['admin', 'read-only', 'compliance']
const ADMIN_READONLY_AUDITOR: ConsoleRole[] = ['admin', 'read-only', 'auditor']
const NETWORK: ConsoleRole[] = ['admin', 'operator', 'auditor', 'read-only']
/** Assets read gate (audit 14 Dec): admin/operator/auditor/read-only. */
const ASSETS: ConsoleRole[] = ['admin', 'operator', 'auditor', 'read-only']
/** Operator acks alerts/on-call and decides compliance/asset approvals in the BFF. */
const ALERTS: ConsoleRole[] = ['admin', 'operator', 'read-only']
const COMPLIANCE: ConsoleRole[] = ['admin', 'operator', 'read-only', 'compliance']
const ADMIN_ONLY: ConsoleRole[] = ['admin']
/** Any Admin role (console-only screens with no backend data: settings). */
const ANY_ADMIN_ROLE: ConsoleRole[] = [
  'admin',
  'operator',
  'treasury',
  'compliance',
  'auditor',
  'read-only',
]

/**
 * Screen visibility by route prefix (longest prefix wins), mirroring the
 * backend read gates for each screen's primary endpoints.
 */
export const ROUTE_ROLES: ReadonlyArray<{ prefix: string; roles: ConsoleRole[] }> = [
  { prefix: '/users', roles: ADMIN_ONLY },
  { prefix: '/settlements', roles: ADMIN_READONLY_COMPLIANCE },
  { prefix: '/compliance', roles: COMPLIANCE },
  { prefix: '/assets', roles: ASSETS },
  { prefix: '/audit', roles: ADMIN_READONLY_COMPLIANCE },
  { prefix: '/approvals', roles: ADMIN_READONLY_AUDITOR },
  // Approver queue: backend requires admin+MFA on every route, but the
  // screen stays visible to every Admin role and explains the role it
  // needs — never silently hidden (founder rule).
  { prefix: '/developer-go-live', roles: ANY_ADMIN_ROLE },
  { prefix: '/network', roles: NETWORK },
  { prefix: '/corridors', roles: NETWORK },
  { prefix: '/settings', roles: ANY_ADMIN_ROLE },
  { prefix: '/ledger', roles: ADMIN_READONLY },
  { prefix: '/rails', roles: ADMIN_READONLY },
  { prefix: '/reconciliation', roles: ADMIN_READONLY },
  { prefix: '/treasury', roles: ADMIN_READONLY },
  { prefix: '/pricing', roles: ADMIN_READONLY },
  { prefix: '/policy', roles: ADMIN_READONLY },
  { prefix: '/institutions', roles: ADMIN_READONLY },
  { prefix: '/kyb', roles: ADMIN_READONLY_COMPLIANCE },
  { prefix: '/alerts', roles: ALERTS },
  { prefix: '/oncall', roles: ALERTS },
  { prefix: '/health', roles: ADMIN_READONLY },
  { prefix: '/reports', roles: ADMIN_READONLY },
  { prefix: '/config', roles: ADMIN_READONLY },
  { prefix: '/security', roles: ADMIN_READONLY },
  { prefix: '/events', roles: ADMIN_READONLY },
  { prefix: '/', roles: ADMIN_READONLY_COMPLIANCE },
]

/** Roles allowed to see a route, or null for an unknown route. */
export function rolesForRoute(pathname: string): ConsoleRole[] | null {
  let best: { prefix: string; roles: ConsoleRole[] } | null = null
  for (const entry of ROUTE_ROLES) {
    const matches =
      entry.prefix === '/'
        ? pathname === '/'
        : pathname === entry.prefix || pathname.startsWith(`${entry.prefix}/`)
    if (matches && (!best || entry.prefix.length > best.prefix.length)) best = entry
  }
  return best?.roles ?? null
}

/**
 * Whether the session may see a screen. Unknown routes (NotFound) stay
 * visible — gating must never hide the honest 404. A session with no
 * Admin role sees no Admin screen.
 */
export function canAccessRoute(
  sessionRoles: readonly string[] | undefined,
  pathname: string,
): boolean {
  const allowed = rolesForRoute(pathname)
  if (!allowed) return true
  return hasAnyRole(sessionRoles, allowed)
}

/**
 * Action visibility, mirroring the backend mutation gates. Every Admin
 * mutation is admin-only except approval decisions (admin+compliance,
 * maker-checker still enforced server-side).
 */
export const ACTION_ROLES = {
  /** File any dual-control / mutation request (treasury fund/transfer, kill-switch, corrections, …). */
  mutate: ADMIN_ONLY,
  /** Approve or reject a pending dual-control request. */
  decideApproval: ['admin', 'compliance'] as ConsoleRole[],
  /** Day-to-day operations the BFF allows operators: acknowledge/resolve
   * alerts, on-call acknowledgement and test escalations. */
  operate: ['admin', 'operator'] as ConsoleRole[],
} as const

export type ConsoleAction = keyof typeof ACTION_ROLES

export function canPerform(
  sessionRoles: readonly string[] | undefined,
  action: ConsoleAction,
): boolean {
  return hasAnyRole(sessionRoles, ACTION_ROLES[action])
}
