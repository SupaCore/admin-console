import { ApiError, errorFromFetchFailure, errorFromResponse } from './errors'
import { newCorrelationId, newIdempotencyKey, newRequestId } from './ids'
import { getApiBaseUrl } from '../config/env'
import { recordApiTiming } from '../telemetry/telemetry'
import type { ApiEnvelope, ListPage } from './types'
import { parsePageInfo } from './pagination'

/**
 * Gateway-only API client (BFF contract §2.1, roadmap Phase A0).
 *
 * Rules this client enforces — page code cannot opt out of them:
 * - Every call goes to `VITE_API_URL` (the api-gateway). No direct service
 *   call, no hard-coded URL. `VITE_API_URL` is the only `VITE_*` var the
 *   browser needs; OIDC issuer/client ID live server-side in the BFF (N-05).
 * - Auth is a server-managed session through the BFF: the browser sends the
 *   secure HttpOnly session cookie (`credentials: 'include'`) and NEVER holds
 *   an access token. This client sets no `Authorization` header, reads no
 *   token from any storage, and implements no refresh-token lifecycle.
 *   No token or credential is ever stored: the only browser storage
 *   `src/api/` touches is a sessionStorage redirect-loop counter
 *   (count + timestamp, no credential) in `beginLoginRedirect`.
 * - `X-Request-ID` (one per call) and `X-Correlation-ID` (one per user
 *   action) on every call.
 * - `Idempotency-Key` (one per user action, NOT per retry) on every mutation
 *   (POST / PATCH / PUT / DELETE). Pass the same key when retrying the same
 *   user action; the client generates one per call when none is supplied.
 * - CSRF: mutations also send `X-CSRF-Token` when the BFF has set the
 *   (non-HttpOnly) `XSRF-TOKEN` cookie. The BFF defines the CSRF mechanism;
 *   this client only forwards the cookie value it finds.
 *
 * Responses: `/api/v1/admin/*` responses use the `{ data, page, meta }`
 * envelope (§2.2). Proxied responses pass through bare today; the client
 * accepts both shapes and normalises them, so page code always sees the
 * envelope. Errors are the backend `{ code, message }` shape (§2.4) mapped
 * to a typed `ApiError`.
 */

export type HttpMethod = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE'

export type RequestOptions = {
  /** Override the per-call `X-Correlation-ID` (one per user action). */
  correlationId?: string
  /** Override the `Idempotency-Key` for a mutation (one per user action). */
  idempotencyKey?: string
  /** AbortSignal for cancellation (e.g. unmount). */
  signal?: AbortSignal
  /**
   * Hard request timeout in ms (default 10s). No spinner trap: a call
   * that has not answered in time fails with a plain timeout error
   * the page renders with Retry, instead of hanging forever.
   */
  timeoutMs?: number
  /** Send the CSRF header on this mutation (default true for mutations). */
  csrf?: boolean
}

/** Default hard timeout for every gateway call — no spinner traps. */
export const DEFAULT_TIMEOUT_MS = 10_000

const MUTATION_METHODS: ReadonlySet<HttpMethod> = new Set(['POST', 'PATCH', 'PUT', 'DELETE'])

function readCsrfToken(): string | null {
  if (typeof document === 'undefined') return null
  const match = document.cookie.match(/(?:^|;\s*)XSRF-TOKEN=([^;]*)/)
  return match ? decodeURIComponent(match[1]) : null
}

function isEnvelope(value: unknown): value is ApiEnvelope<unknown> {
  if (typeof value !== 'object' || value === null) return false
  return 'data' in (value as Record<string, unknown>)
}

/**
 * Full-page navigation used for the 401 → identity-service redirect. Kept behind a
 * named export so tests can observe it: jsdom cannot stub
 * `window.location.assign` (non-configurable), and assigning
 * `window.location.href` does not navigate in jsdom. Production behaviour
 * is unchanged — a real full-page navigation.
 */
export const loginNavigator = {
  go(url: string): void {
    window.location.assign(url)
  },
}

/**
 * Redirect the browser straight to the identity service (gateway login →
 * Keycloak) after a 401 — once, loop-guarded. Founder direction
 * 2026-12-14: no intermediate console sign-in screen when there is no
 * session; with a session the dashboard renders.
 *
 * Skipped for the `/auth/session` probe itself: that call's 401 is the
 * signal DashboardLayout handles (it performs the same redirect).
 * Skipped when already on `/login`, so a 401 there cannot loop. The
 * module flag makes concurrent 401s redirect only once within a page
 * load; `beginLoginRedirect` below bounds redirects across loads.
 */
let loginRedirectScheduled = false

/**
 * Cross-page-load loop guard for automatic login redirects.
 *
 * The module flag above only dedupes concurrent 401s within one page
 * load — it resets on every full-page navigation. If the identity
 * callback keeps returning without a usable session (cookie not
 * sticking, callback/session mismatch), each return 401s again and
 * the console bounces login -> callback -> Loading -> login forever,
 * never reaching an error state. Observed live on /policy: Loading
 * past 12s with no fallback, because every cycle remounted the
 * shell and restarted its timers.
 *
 * So automatic redirects are also counted in sessionStorage (same
 * tab, survives the full-page hops, holds no token or credential —
 * just a count and a timestamp): at most two automatic redirects in
 * two minutes. Past that, callers must surface the sign-in failure
 * with a manual Sign in action instead of redirecting again. A
 * successful session check clears the guard, and an explicit Sign in
 * click clears it too, so a human retry is never blocked.
 */
const LOGIN_REDIRECT_KEY = 'supacore-admin-login-redirects'
const LOGIN_REDIRECT_WINDOW_MS = 120_000
const LOGIN_REDIRECT_MAX = 2
let memoryRedirects: { count: number; firstAt: number } | null = null

function readRedirects(): { count: number; firstAt: number } | null {
  try {
    const raw = window.sessionStorage.getItem(LOGIN_REDIRECT_KEY)
    if (!raw) return memoryRedirects
    const parsed = JSON.parse(raw) as { count?: unknown; firstAt?: unknown }
    if (typeof parsed.count === 'number' && typeof parsed.firstAt === 'number') {
      return { count: parsed.count, firstAt: parsed.firstAt }
    }
    return null
  } catch {
    return memoryRedirects
  }
}

function writeRedirects(value: { count: number; firstAt: number } | null): void {
  memoryRedirects = value
  try {
    if (value) window.sessionStorage.setItem(LOGIN_REDIRECT_KEY, JSON.stringify(value))
    else window.sessionStorage.removeItem(LOGIN_REDIRECT_KEY)
  } catch {
    // Storage unavailable (privacy mode): the in-memory count still
    // bounds redirects within this page load.
  }
}

/**
 * Record an automatic login redirect attempt. Returns false when the
 * loop limit is reached — the caller must show a sign-in error with
 * a manual action instead of navigating to the identity service.
 */
export function beginLoginRedirect(): boolean {
  if (typeof window === 'undefined') return false
  const now = Date.now()
  const prior = readRedirects()
  const current =
    prior && now - prior.firstAt <= LOGIN_REDIRECT_WINDOW_MS
      ? prior
      : { count: 0, firstAt: now }
  if (current.count >= LOGIN_REDIRECT_MAX) return false
  writeRedirects({ count: current.count + 1, firstAt: current.firstAt })
  return true
}

/** Clear the loop guard — on a successful session and on explicit Sign in. */
export function clearLoginRedirectGuard(): void {
  loginRedirectScheduled = false
  if (typeof window !== 'undefined') writeRedirects(null)
  else memoryRedirects = null
}

let sessionProbe: Promise<boolean> | null = null

/**
 * Is the BFF session itself dead? Raw fetch (not requestEnvelope, so
 * no recursion), deduped across concurrent 401s, short timeout.
 * Only a probe 401 means "no session"; anything else — a valid
 * session, a 5xx, a network failure — must not bounce the page.
 */
function sessionIsDead(): Promise<boolean> {
  if (!sessionProbe) {
    const controller = new AbortController()
    const timer = window.setTimeout(() => controller.abort(), 5_000)
    sessionProbe = fetch(`${getApiBaseUrl()}/api/v1/auth/session`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      credentials: 'include',
      signal: controller.signal,
    })
      .then((response) => response.status === 401)
      .catch(() => false)
      .finally(() => {
        window.clearTimeout(timer)
        sessionProbe = null
      })
  }
  return sessionProbe
}

/**
 * A data endpoint's 401 is NOT proof the session died. Live b680:
 * signed in, Overview loaded, /policy sat on Loading past 20s with
 * no Retry — a Policy data call (the risk-limits proxy mount, which
 * does not ride the BFF session the way /api/v1/admin/* does) 401'd,
 * this client bounced the whole page to login, the callback returned
 * to /policy, the session check succeeded and cleared the loop
 * guard, and the data call 401'd again. Every cycle restarted the
 * Loading clock, so no watchdog or Retry ever appeared.
 *
 * So: verify the session first. Redirect only when the session
 * probe itself 401s (genuine expiry / no session). Otherwise throw
 * the original 401 to the caller — the section renders its error
 * with Retry and the rest of the page stays usable.
 */
async function redirectToIdentityOnUnauthorized(path: string): Promise<void> {
  if (typeof window === 'undefined') return
  if (path.startsWith('/api/v1/auth/session')) return
  if (window.location.pathname === '/login') return
  if (loginRedirectScheduled) return
  if (!(await sessionIsDead())) return
  if (loginRedirectScheduled) return
  if (!beginLoginRedirect()) return
  loginRedirectScheduled = true
  const next = window.location.pathname + window.location.search
  const safeNext = next.startsWith('/') && !next.startsWith('//') ? next : '/'
  loginNavigator.go(
    `${getApiBaseUrl()}/api/v1/auth/login?next=${encodeURIComponent(safeNext)}`,
  )
}

async function parseBody(response: Response): Promise<unknown> {
  const text = await response.text()
  if (!text) return null
  try {
    return JSON.parse(text) as unknown
  } catch {
    return null
  }
}

export async function requestEnvelope<T>(
  path: string,
  method: HttpMethod = 'GET',
  body: unknown = undefined,
  options: RequestOptions = {},
): Promise<ApiEnvelope<T>> {
  const baseUrl = getApiBaseUrl()
  const requestId = newRequestId()
  const correlationId = options.correlationId ?? newCorrelationId()
  const isMutation = MUTATION_METHODS.has(method)

  const headers = new Headers()
  headers.set('Accept', 'application/json')
  headers.set('X-Request-ID', requestId)
  headers.set('X-Correlation-ID', correlationId)
  if (isMutation) {
    headers.set('Idempotency-Key', options.idempotencyKey ?? newIdempotencyKey())
    if (options.csrf !== false) {
      const csrfToken = readCsrfToken()
      if (csrfToken) headers.set('X-CSRF-Token', csrfToken)
    }
  }
  if (body !== undefined) {
    headers.set('Content-Type', 'application/json')
  }

  // A5 telemetry: API-call duration (templated path + status only,
  // recorded inside the telemetry module; no-op when disabled).
  const startedAt = performance.now()
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const controller = new AbortController()
  let timedOut = false
  const timer = window.setTimeout(() => {
    timedOut = true
    controller.abort()
  }, timeoutMs)
  const onCallerAbort = () => controller.abort()
  if (options.signal) {
    if (options.signal.aborted) controller.abort()
    else options.signal.addEventListener('abort', onCallerAbort, { once: true })
  }
  let response: Response
  let parsed: unknown
  try {
    response = await fetch(`${baseUrl}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      // Server-managed session: the HttpOnly session cookie rides along.
      // No token is ever read from, or written to, browser storage.
      credentials: 'include',
      signal: controller.signal,
    })
    // The timeout covers reading the body too: headers arriving is
    // not the answer arriving, and a body that never finishes must
    // not leave the page on a spinner forever.
    parsed = await parseBody(response)
  } catch (error) {
    recordApiTiming({ method, path, status: 0, durationMs: performance.now() - startedAt })
    if (timedOut) {
      throw new ApiError({
        kind: 'service-unavailable',
        status: 0,
        code: 'timeout',
        message: `The request timed out after ${Math.round(timeoutMs / 1000)} seconds. The data is unknown — it is not zero. Try again.`,
        requestId,
      })
    }
    throw errorFromFetchFailure(error)
  } finally {
    window.clearTimeout(timer)
    options.signal?.removeEventListener('abort', onCallerAbort)
  }

  const responseRequestId = response.headers.get('X-Request-ID') ?? requestId
  recordApiTiming({
    method,
    path,
    status: response.status,
    durationMs: performance.now() - startedAt,
  })

  if (!response.ok) {
    const error = errorFromResponse(response.status, parsed, responseRequestId)
    if (error.kind === 'unauthorized') {
      await redirectToIdentityOnUnauthorized(path)
    }
    throw error
  }
  if (parsed === null) {
    throw new ApiError({
      kind: 'server',
      status: response.status,
      code: 'empty response',
      message: 'The Admin API returned an empty response.',
      requestId: responseRequestId,
    })
  }
  if (isEnvelope(parsed)) {
    return parsed as ApiEnvelope<T>
  }
  // Proxied responses are bare today (§2.2): normalise to the envelope.
  return { data: parsed as T, meta: { requestId: responseRequestId, generatedAt: new Date().toISOString(), source: 'proxy' } }
}

/** Single-resource / mutation call: returns `data` from the envelope. */
export async function request<T>(
  path: string,
  method: HttpMethod = 'GET',
  body: unknown = undefined,
  options: RequestOptions = {},
): Promise<T> {
  const envelope = await requestEnvelope<T>(path, method, body, options)
  return envelope.data
}

export async function get<T>(path: string, options: RequestOptions = {}): Promise<T> {
  return request<T>(path, 'GET', undefined, options)
}

/** Bare-array call: a null/non-array body (Go nil slice) becomes [], and
 * null entries are dropped — pages can always .map/.length safely. */
export async function getArray<T>(path: string, options: RequestOptions = {}): Promise<T[]> {
  const data = await get<T[] | null>(path, options)
  return Array.isArray(data) ? data.filter((item) => item !== null && item !== undefined) : []
}

/** List call: returns the page plus its pagination block. */
export async function getList<T>(
  path: string,
  query: string,
  options: RequestOptions = {},
): Promise<ListPage<T>> {
  const separator = query ? (path.includes('?') ? '&' : '?') : ''
  const envelope = await requestEnvelope<T[]>(`${path}${separator}${query}`, 'GET', undefined, options)
  const items = Array.isArray(envelope.data)
    ? envelope.data.filter((item) => item !== null && item !== undefined)
    : []
  return {
    items,
    page: parsePageInfo(envelope.page, 25),
    meta: envelope.meta,
  }
}

export async function post<T>(path: string, body: unknown, options: RequestOptions = {}): Promise<T> {
  return request<T>(path, 'POST', body, options)
}

export async function patch<T>(path: string, body: unknown, options: RequestOptions = {}): Promise<T> {
  return request<T>(path, 'PATCH', body, options)
}

export async function put<T>(path: string, body: unknown, options: RequestOptions = {}): Promise<T> {
  return request<T>(path, 'PUT', body, options)
}

export async function del<T>(path: string, options: RequestOptions = {}): Promise<T> {
  return request<T>(path, 'DELETE', undefined, options)
}
