import type { ApiErrorBody } from './types'

/**
 * Typed API error. Every failure the client surfaces is an `ApiError` (or a
 * subclass situation the caller maps through `stateForError` in
 * `components/ui/ApiState`): page code never branches on raw strings.
 *
 * Kinds (BFF contract §2.4):
 * - `config` — the app itself is misconfigured (e.g. `VITE_API_URL` missing).
 *   Never a backend problem; the page shows the not-configured state.
 * - `unauthorized` — 401 `missing claims` / `session expired`: no session, or
 *   the session expired. The client redirects the browser to `/login`
 *   (B-03; once, loop-guarded, never for the `/auth/session` probe
 *   itself — see `client.ts`). The page code therefore rarely sees a
 *   401; when it does, it shows the unavailable state.
 * - `forbidden` — 403: plain message, no data. The page shows the 403 state,
 *   never a blank screen and never a partial list.
 * - `not-found` — 404.
 * - `validation` — 400 (incl. `missing idempotency key`, `unknown filter`).
 * - `conflict` — 409.
 * - `rejected` — 422 named business rejection (`rail cannot reverse`,
 *   `paused`, `halted`, `insufficient liquidity`).
 * - `service-unavailable` — 503 (`service unavailable`,
 *   `upstream list too large`) or the gateway being unreachable (network).
 * - `server` — 500 and any other 5xx.
 * - `network` — the request itself failed (DNS, connection refused, CORS).
 *   Rendered as service-unavailable; kept distinct so logging can tell a
 *   down-gateway apart from a 503 the gateway itself returned.
 */
export type ApiErrorKind =
  | 'config'
  | 'unauthorized'
  | 'forbidden'
  | 'not-found'
  | 'validation'
  | 'conflict'
  | 'rejected'
  | 'service-unavailable'
  | 'server'
  | 'network'
  | 'unknown'

export class ApiError extends Error {
  readonly kind: ApiErrorKind
  /** HTTP status, or 0 when no HTTP response was received. */
  readonly status: number
  /** Backend error code (e.g. `missing claims`, `insufficient role`). */
  readonly code: string
  /** `X-Request-ID` of the failed call, when the backend returned one. */
  readonly requestId: string | null

  constructor(init: {
    kind: ApiErrorKind
    status?: number
    code?: string
    message: string
    requestId?: string | null
  }) {
    super(init.message)
    this.name = 'ApiError'
    this.kind = init.kind
    this.status = init.status ?? 0
    this.code = init.code ?? init.kind
    this.requestId = init.requestId ?? null
  }
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError
}

function kindForStatus(status: number): ApiErrorKind {
  if (status === 401) return 'unauthorized'
  if (status === 403) return 'forbidden'
  if (status === 404) return 'not-found'
  if (status === 400) return 'validation'
  if (status === 409) return 'conflict'
  if (status === 422) return 'rejected'
  if (status === 503) return 'service-unavailable'
  if (status >= 500) return 'server'
  return 'unknown'
}

function isErrorBody(value: unknown): value is ApiErrorBody {
  if (typeof value !== 'object' || value === null) return false
  const body = value as Record<string, unknown>
  return typeof body.code === 'string' && typeof body.message === 'string'
}

/** Build the typed error for a failed HTTP response. */
export function errorFromResponse(
  status: number,
  body: unknown,
  requestId: string | null,
): ApiError {
  const kind = kindForStatus(status)
  if (isErrorBody(body)) {
    return new ApiError({ kind, status, code: body.code, message: body.message, requestId })
  }
  return new ApiError({
    kind,
    status,
    code: `http ${status}`,
    message: `Request failed with status ${status}.`,
    requestId,
  })
}

/** Build the typed error for a `fetch` that threw (gateway unreachable, etc.). */
export function errorFromFetchFailure(error: unknown): ApiError {
  if (isApiError(error)) return error
  return new ApiError({
    kind: 'network',
    status: 0,
    code: 'network error',
    message:
      'The Admin API could not be reached. Check the gateway is running and reachable from this browser.',
  })
}
