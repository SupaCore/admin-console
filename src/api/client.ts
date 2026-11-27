import { ApiError, errorFromFetchFailure, errorFromResponse } from './errors'
import { newCorrelationId, newIdempotencyKey, newRequestId } from './ids'
import { getApiBaseUrl } from '../config/env'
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
 *   Nothing in `src/api/` touches `localStorage` or `sessionStorage`.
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
  /** Send the CSRF header on this mutation (default true for mutations). */
  csrf?: boolean
}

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

  let response: Response
  try {
    response = await fetch(`${baseUrl}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      // Server-managed session: the HttpOnly session cookie rides along.
      // No token is ever read from, or written to, browser storage.
      credentials: 'include',
      signal: options.signal,
    })
  } catch (error) {
    throw errorFromFetchFailure(error)
  }

  const responseRequestId = response.headers.get('X-Request-ID') ?? requestId
  const parsed = await parseBody(response)

  if (!response.ok) {
    throw errorFromResponse(response.status, parsed, responseRequestId)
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

/** List call: returns the page plus its pagination block. */
export async function getList<T>(
  path: string,
  query: string,
  options: RequestOptions = {},
): Promise<ListPage<T>> {
  const separator = query ? (path.includes('?') ? '&' : '?') : ''
  const envelope = await requestEnvelope<T[]>(`${path}${separator}${query}`, 'GET', undefined, options)
  const items = Array.isArray(envelope.data) ? envelope.data : []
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
