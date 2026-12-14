import { get, post } from './client'
import { getApiBaseUrl } from '../config/env'

/**
 * BFF session (B-03; BFF contract §3, E134–E137; plan §5.2).
 *
 * The browser holds only the HttpOnly session cookie
 * (`supacore-admin-session`, set by the BFF) and the `XSRF-TOKEN` cookie.
 * It never holds an access token, never stores a token in browser
 * storage, and never sends an `Authorization` header. The access and
 * refresh tokens live server-side in the BFF.
 *
 * `getSession()` calls `GET /api/v1/auth/session` once per page load —
 * the result is cached in module state — and returns the signed-in user.
 * A 401 means there is no session; the caller redirects straight to
 * the identity service (gateway login → Keycloak).
 * `logout()` calls `POST /api/v1/auth/logout`; the BFF revokes the
 * refresh token and clears both cookies. The console clears nothing
 * from storage itself, because it holds nothing.
 */

export type SessionUser = {
  sub: string
  name: string
  roles: string[]
  institutionId: string | null
  expiresAt: string
  mfaAtLogin: boolean
}

/** Cached in-flight / completed session fetch — one network call per page load. */
let cachedSession: Promise<SessionUser> | null = null

export function getSession(): Promise<SessionUser> {
  if (!cachedSession) {
    cachedSession = get<SessionUser>('/api/v1/auth/session')
      .then((user) => ({
        ...user,
        // Go nil slice serialises as null: roles must always be an array
        // or the header/sidebar/layout crash reading it.
        roles: Array.isArray(user?.roles) ? user.roles.filter((r) => typeof r === 'string') : [],
        name: typeof user?.name === 'string' ? user.name : '',
      }))
      .catch((error: unknown) => {
      // A failed probe must not poison the cache: the next call retries.
      cachedSession = null
      throw error
    })
  }
  return cachedSession
}

/** Drop the cached session (after logout, or after a 401 redirect to login). */
export function invalidateSession(): void {
  cachedSession = null
}

/** Sign out: the BFF revokes the refresh token and clears both cookies. */
export async function logout(): Promise<void> {
  try {
    await post('/api/v1/auth/logout', {})
  } finally {
    invalidateSession()
  }
}

/**
 * The gateway login URL the Sign in button navigates to
 * (`GET /api/v1/auth/login?next=<path>`). `next` is a console path to
 * return to after login; anything that is not a same-origin path falls
 * back to `/` — never an open redirect.
 */
export function loginUrl(next: string): string {
  const safeNext = next.startsWith('/') && !next.startsWith('//') ? next : '/'
  return `${getApiBaseUrl()}/api/v1/auth/login?next=${encodeURIComponent(safeNext)}`
}
