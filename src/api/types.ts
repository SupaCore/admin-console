/**
 * Shared API types for the SupaCore Admin Console.
 *
 * Shapes follow the Admin BFF contract (B-01, `SupaCore-Admin-BFF-Contract.md`):
 * - §2.1: every call goes to `VITE_API_URL` only; server-managed session via the
 *   BFF (HttpOnly cookie); `X-Request-ID` + `X-Correlation-ID` on every call;
 *   `Idempotency-Key` on every mutation.
 * - §2.2: every `/api/v1/admin/*` response uses the `{ data, page, meta }`
 *   envelope. Proxied responses pass through bare and are handled by the
 *   client, not by page code.
 * - §2.3: pagination is `?page=1&pageSize=25`, default 25, maximum 100.
 * - §2.4: errors are `{ code, message }` with the HTTP status.
 *
 * Money is always a minor-unit integer (`amountMinor`), never a float.
 * Timestamps are UTC RFC 3339 strings.
 */

/** Money: exact minor-unit integer + ISO 4217 currency (or asset code). */
export type MoneyMinor = {
  amountMinor: number
  currency: string
}

/** Pagination query a page sends. `page` is 1-based. */
export type PageParams = {
  page?: number
  pageSize?: number
  sort?: string
}

/** Pagination block present on every list envelope. */
export type PageInfo = {
  page: number
  pageSize: number
  totalItems: number
  totalPages: number
}

/** Envelope metadata (BFF contract §2.2). */
export type EnvelopeMeta = {
  requestId: string
  generatedAt: string
  source: string
  /** Upstream sources that failed while the rest of the page succeeded. */
  unavailable?: string[]
}

/** The BFF response envelope. `page` is present on lists, omitted otherwise. */
export type ApiEnvelope<T> = {
  data: T
  page?: PageInfo
  meta?: EnvelopeMeta
}

/** A list page as page code consumes it. */
export type ListPage<T> = {
  items: T[]
  page: PageInfo
  meta?: EnvelopeMeta
}

/** Backend error body (verified live in `pkg/auth/rbac.go` `writeAPIError`). */
export type ApiErrorBody = {
  code: string
  message: string
}
