/**
 * Admin BFF endpoint paths (BFF contract §3, `SupaCore-Admin-BFF-Contract.md`).
 *
 * Page code imports paths from here — never hard-codes a URL, never calls a
 * backend service directly. Every path below goes through the api-gateway
 * (`VITE_API_URL`); the gateway proxies or hands to the Admin BFF.
 *
 * Status at Phase A4 (4 Dec 2026, backend branch `feat/backend-a3-a4`, W6):
 * the B-23/B-24/B-25/B-26/B-27/B-28/B-29/B-30/B-31 rows below are `exists`
 * (approvals, users/sessions, audit export, incidents, notifications,
 * reports/month-end, kill-switch, keys, outbox replay, messaging state).
 * Still `missing`: E87 (RBAC matrix), E88 (audit list), E92 (alerts list),
 * E96 (health), E111 (outbox list), E112 (webhook deliveries). A page whose
 * endpoint is `missing` renders the honest "unavailable — backend not
 * ready" state from the backend's 404, never a fabricated number.
 * `status` is data, not a guess: a page must read it instead of assuming
 * the endpoint exists.
 */
export type EndpointStatus = 'exists' | 'missing' | 'unverified' | 'forbidden'

export type AdminEndpoint = {
  /** Gateway path (BFF routes are `/api/v1/admin/*`; proxies keep their path). */
  path: string
  /** Contract row ID (E01–E131) or `—` where the contract has no row. */
  contractId: string
  status: EndpointStatus
  /** Backend work item that delivers this endpoint (roadmap B-number). */
  backendItem: string
}

const bff = (
  path: string,
  contractId: string,
  backendItem: string,
  status: EndpointStatus = 'missing',
): AdminEndpoint => ({
  path: `/api/v1/admin${path}`,
  contractId,
  status,
  backendItem,
})

/**
 * Proxied endpoint that EXISTS today (contract §3). A `proxy` row is only
 * listed where the contract explicitly keeps it as the Phase A1 route:
 * E08 initiate, E14 single-balance fallback and E02/E03 analytics fallback.
 * Everything else stays on its BFF row above — Admin reads go through the
 * BFF (contract §1, correction 2: the gateway groups for the proxied mounts
 * allow `admin` only, so `read-only` / `compliance` views cannot use them).
 */
const proxy = (path: string, contractId: string, backendItem: string): AdminEndpoint => ({
  path,
  contractId,
  status: 'exists',
  backendItem,
})

export const ADMIN_ENDPOINTS = {
  overview: bff('/overview', 'E01', 'B-01/B-02'),
  settlements: bff('/settlements', 'E04', 'B-06'),
  settlementDetail: (id: string) => bff(`/settlements/${encodeURIComponent(id)}`, 'E06', 'B-06'),
  /** E10 cancel (pre-submission only). MISSING until B-09/B-23 lands. */
  settlementCancel: (id: string) => bff(`/settlements/${encodeURIComponent(id)}/cancel`, 'E10', 'B-09/B-23'),
  /**
   * E09 retry / E11 reverse — MISSING until B-09/B-23 lands, and DISABLED in
   * the Phase A1 UI with the reason "requires dual control — Phase A4".
   * Page code must never call these in A1; they are listed so the
   * disabled-button reason names the exact contract row.
   */
  settlementRetry: (id: string) => bff(`/settlements/${encodeURIComponent(id)}/retry`, 'E09', 'B-09/B-23'),
  settlementReverse: (id: string) => bff(`/settlements/${encodeURIComponent(id)}/reverse`, 'E11', 'B-09/B-23'),
  /**
   * E08 initiate — EXISTS as a proxied route (`POST /api/v1/settlements`,
   * `settlements.create`). Sandbox only in v1. The BFF initiation wrapper
   * is pending B-09/B-23; until it lands the page calls the contract path
   * through the gateway client and surfaces a 404/503 honestly.
   */
  settlementCreate: proxy('/api/v1/settlements', 'E08', 'B-09/B-23'),
  ledgerAccounts: bff('/ledger/accounts', 'E13', 'B-07'),
  /** E14 single-balance — EXISTS proxy; fallback ONLY for a specific account. */
  ledgerBalance: (accountId: string) =>
    proxy(`/api/v1/ledgers/${encodeURIComponent(accountId)}/balances`, 'E14', 'B-07'),
  journalList: bff('/ledger/journals', 'E16', 'B-07'),
  journalDetail: (id: string) => bff(`/ledger/journals/${encodeURIComponent(id)}`, 'E17', 'B-07'),
  ledgerCorrections: bff('/ledger/corrections', 'E21', 'B-07/B-23'),
  /** E19 create correction — same path as E21, POST. MISSING until B-07/B-23. */
  correctionCreate: bff('/ledger/corrections', 'E19', 'B-07/B-23'),
  /** E02/E03 — EXISTS proxy; Overview fallback only when E01 is unavailable. */
  analyticsExecutive: proxy('/api/v1/analytics/executive', 'E02', 'B-01/B-02'),
  analyticsSettlement: proxy('/api/v1/analytics/settlement', 'E03', 'B-01/B-02'),
  rails: bff('/rails', 'E23', 'B-12'),
  railDetail: (rail: string) => bff(`/rails/${encodeURIComponent(rail)}`, 'E24', 'B-12'),
  reconciliationBreaks: bff('/reconciliation/breaks', 'E29', 'B-14'),
  reconciliationRuns: bff('/reconciliation/runs', 'E39', 'B-14'),
  treasury: bff('/treasury', 'E45', 'B-16'),
  reserves: bff('/treasury/reserves', 'E49', 'B-29'),
  pricingFx: bff('/pricing/fx', 'E50', 'B-20'),
  policy: bff('/policy', 'E60', 'B-20'),
  complianceSummary: bff('/compliance/summary', 'E64', 'B-19/B-22'),
  institutions: bff('/institutions', 'E76', 'B-21'),
  users: bff('/users', 'E80', 'B-27', 'exists'),
  /** E81 role change — dual control via E22 (`role-change`), returns 202. */
  userRoles: (id: string) => bff(`/users/${encodeURIComponent(id)}/roles`, 'E81', 'B-27/B-23', 'exists'),
  userSessions: (id: string) => bff(`/users/${encodeURIComponent(id)}/sessions`, 'E82', 'B-27', 'exists'),
  sessionRevoke: (id: string, sessionId: string) =>
    bff(`/users/${encodeURIComponent(id)}/sessions/${encodeURIComponent(sessionId)}/revoke`, 'E83', 'B-27', 'exists'),
  /** E87 RBAC matrix as data — MISSING (B-18/B-27). Never hard-code the matrix in the UI. */
  rbacMatrix: bff('/rbac/matrix', 'E87', 'B-18/B-27'),
  audit: bff('/audit', 'E88', 'B-24'),
  /** E90 audit export — EXISTS (B-24). Deterministic CSV / regulator JSON. */
  auditExport: bff('/audit/export', 'E90', 'B-24', 'exists'),
  alerts: bff('/alerts', 'E92', 'B-25'),
  /** E93 incidents — EXISTS (B-25). E93a create, E94 assign. */
  incidents: bff('/incidents', 'E93', 'B-25', 'exists'),
  incidentDetail: (id: string) => bff(`/incidents/${encodeURIComponent(id)}`, 'E93', 'B-25', 'exists'),
  incidentCreate: bff('/incidents', 'E93a', 'B-25', 'exists'),
  incidentAssign: (id: string) => bff(`/incidents/${encodeURIComponent(id)}/assign`, 'E94', 'B-25/B-31', 'exists'),
  /** E95a notification send log — EXISTS (B-31). Read-only. */
  notifications: bff('/notifications', 'E95a', 'B-31', 'exists'),
  health: bff('/health', 'E96', 'B-30/B-36'),
  reports: bff('/reports', 'E100', 'B-28', 'exists'),
  /** E101 month-end close — dual control + compliance sign-off, returns 202. */
  monthEndClose: bff('/reports/month-end/close', 'E101', 'B-28', 'exists'),
  monthEnd: (period: string) => bff(`/reports/month-end/${encodeURIComponent(period)}`, 'E102', 'B-28', 'exists'),
  monthEndList: bff('/reports/month-end', 'E102', 'B-28', 'exists'),
  pauseState: bff('/config/pause-state', 'E103', 'B-26', 'exists'),
  /** E104 kill-switch — founder/CTO only, dual control, returns 202. */
  killSwitch: bff('/kill-switch', 'E104', 'B-26', 'exists'),
  /** E105 kill-switch release — founder/CTO only, dual control, returns 202. */
  killSwitchRelease: bff('/kill-switch/release', 'E105', 'B-26', 'exists'),
  securityKeys: bff('/security/keys', 'E107', 'B-29', 'exists'),
  /** E108 key rotate-request — dual control, returns 202. Rotation itself is a backend/Vault operation. */
  keyRotate: (id: string) => bff(`/security/keys/${encodeURIComponent(id)}/rotate-request`, 'E108', 'B-29/B-23', 'exists'),
  eventsOutbox: bff('/events/outbox', 'E111', 'B-30'),
  /** E111b outbox replay via Admin — dual control (`outbox.replay`), returns 202. */
  outboxReplay: (id: string) => bff(`/events/outbox/${encodeURIComponent(id)}/replay`, 'E111b', 'B-30', 'exists'),
  webhookDeliveries: bff('/webhooks/deliveries', 'E112', 'B-30'),
  /** E114 messaging-gateway state — EXISTS (B-30). Kafka lag has no source: null + unavailable. */
  eventsMessaging: bff('/events', 'E114', 'B-30', 'exists'),
  /** E22 approvals — dual control (B-23). List/get/approve/reject + create (E22b). */
  approvals: bff('/approvals', 'E22', 'B-23', 'exists'),
  approvalCreate: bff('/approvals', 'E22b', 'B-23', 'exists'),
  approvalDetail: (id: string) => bff(`/approvals/${encodeURIComponent(id)}`, 'E22', 'B-23', 'exists'),
  approvalApprove: (id: string) => bff(`/approvals/${encodeURIComponent(id)}/approve`, 'E22', 'B-23', 'exists'),
  approvalReject: (id: string) => bff(`/approvals/${encodeURIComponent(id)}/reject`, 'E22', 'B-23', 'exists'),
  integrations: bff('/integrations', 'E115', 'B-46'),
  corridors: bff('/corridors', 'E126', 'B-47'),
} as const

/**
 * Proxied endpoints the contract marks EXISTS today. Admin pages must NOT
 * call these directly in v1: reads for `read-only` / `compliance` roles can
 * only be served through the BFF (contract §1, correction 2 — the gateway
 * groups for these mounts allow `admin` only), and the server-managed
 * session (N-05) does not exist yet. Listed here so the boundary is explicit
 * in code, not just in the contract document.
 */
export const PROXIED_ENDPOINTS_NOT_FOR_DIRECT_USE = {
  settlementsList: { path: '/api/v1/settlements', contractId: 'E05', note: 'Use E04 via the BFF.' },
  ledgerBalance: { path: '/api/v1/ledgers/{accountId}/balances', contractId: 'E14', note: 'Use E13 via the BFF.' },
  reconciliationVariances: { path: '/api/v1/reconciliation/variances', contractId: 'E28', note: 'Use E29 via the BFF.' },
  treasuryPositions: { path: '/api/v1/treasury/positions', contractId: 'E40', note: 'Use E45 via the BFF.' },
  institutionsList: { path: '/api/v1/institutions', contractId: 'E72', note: 'Use E76 via the BFF.' },
} as const
