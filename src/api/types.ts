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
  warnings?: string[]
  /**
   * Full-set counts for a list response (backend walk21, PR #309):
   * computed over the whole filtered set — or, where the backend
   * says so, the whole platform set — never just the returned page.
   * Cards must read these instead of counting page rows. Absent on
   * older backends; pages then fall back to page counts, labelled
   * as such.
   */
  summary?: ListSummary
}

/**
 * `meta.summary` shape (all fields optional; a list only carries the
 * ones its backend handler computes). Grouped counts are keyed by
 * lower-cased value (`byStatus: { active: 3 }`). Scope notes that
 * matter: corridors/integrations grouped counts cover the whole
 * registry (their `total` is the filtered total); settlements
 * `byStatus`/`total` cover the institution scope, ignoring other
 * list filters; ledger accounts/corrections grouped counts are
 * page-derived in the backend today, so only their `total` is a
 * full-set figure — do not present those groups as full-set.
 */
export type ListSummary = {
  total?: number
  byStatus?: Record<string, number> | null
  bySeverity?: Record<string, number> | null
  /** Alerts: grouped rows matching filters (same population as total). */
  matching?: number
  /** Alerts: every alert matching filters, before grouping. */
  matchingAlerts?: number
  /** Alerts: grouped critical rows (subset of matching). */
  critical?: number
  /** Alerts: every critical alert before grouping (subset of matchingAlerts). */
  criticalAlerts?: number
  /** Reconciliation runs with differences, full filtered set. */
  withDifferences?: number
  withoutDifferences?: number
  breaksOpen?: number | null
  bySource?: Record<string, number> | null
  byOutcome?: Record<string, number> | null
  byAction?: Record<string, number> | null
  byHealth?: Record<string, number> | null
  byGate?: Record<string, number> | null
  byKind?: Record<string, number> | null
  byCategory?: Record<string, number> | null
  /** Backend PR #321 labelled breakdowns: [{key,label,count}] whose
   * labels are already plain — render verbatim, never re-case. */
  byCategoryLabelled?: Array<{ key: string; label: string; count: number }> | null
  byActivationLabel?: Array<{ key: string; label: string; count: number }> | null
  byEnvironment?: Record<string, number> | null
  byChannel?: Record<string, number> | null
  byAssetClass?: Record<string, number> | null
  byType?: Record<string, number> | null
  byCurrency?: Record<string, number> | null
  byRegion?: Record<string, number> | null
  /**
   * Open count, full set. Alerts: not resolved and not suppressed
   * (acknowledged still counts). Reconciliation breaks: not resolved
   * (explained still counts). Read this, not byStatus.open.
   */
  open?: number
  /** Open for 7+ days, full set (alerts). */
  stale?: number
  /** Approvals pending within the filtered set. */
  pending?: number
  /** Institutions: KYB counts over the full set when bounded. */
  kybByStatus?: Record<string, number> | null
  kybPending?: number | null
  kybScope?: string
  /** Backend PR #323 directory headlines + empty state. */
  directoryPending?: number | null
  directoryKybPending?: number | null
  state?: string
  emptyLabel?: string
  /** Keys with a severity (warning/critical/expired/revoked/unhealthy). */
  expiring30d?: number
  oldestOpenAgeDays?: number
  directoryPartial?: boolean
  withLiveSessions?: number
  denominationRecorded?: number
  duplicatesRemoved?: number
  truncated?: boolean
  /** Treasury all-institutions aggregate. */
  positions?: number
  movements?: number
  institutions?: number
  positionsByCurrency?: Record<string, number> | null
  /** Reserves attestations: assets in scope. */
  assets?: number
  /** Backend scope label, e.g. "All institutions". Render verbatim. */
  scope?: { label?: string; institutionId?: string | null } | string | null
  regions?: string[]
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
