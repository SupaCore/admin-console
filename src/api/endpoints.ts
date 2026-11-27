/**
 * Admin BFF endpoint paths (BFF contract §3, `SupaCore-Admin-BFF-Contract.md`).
 *
 * Page code imports paths from here — never hard-codes a URL, never calls a
 * backend service directly. Every path below goes through the api-gateway
 * (`VITE_API_URL`); the gateway proxies or hands to the Admin BFF.
 *
 * Status at Phase A0 (27 Nov 2026, backend HEAD `6c974c4`): the Admin BFF
 * does not exist yet — there is no `/api/v1/admin/*` mount in the gateway
 * (contract §4, roadmap B-02). Every BFF row below is therefore `missing`,
 * and every A1–A26 page renders the honest "unavailable — backend not
 * ready" state until its backend row lands. `status` is data, not a guess:
 * a page must read it instead of assuming the endpoint exists.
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

const bff = (path: string, contractId: string, backendItem: string): AdminEndpoint => ({
  path: `/api/v1/admin${path}`,
  contractId,
  status: 'missing',
  backendItem,
})

export const ADMIN_ENDPOINTS = {
  overview: bff('/overview', 'E01', 'B-01/B-02'),
  settlements: bff('/settlements', 'E04', 'B-06'),
  settlementDetail: (id: string) => bff(`/settlements/${encodeURIComponent(id)}`, 'E06', 'B-06'),
  ledgerAccounts: bff('/ledger/accounts', 'E13', 'B-07'),
  journalDetail: (id: string) => bff(`/ledger/journals/${encodeURIComponent(id)}`, 'E17', 'B-07'),
  ledgerCorrections: bff('/ledger/corrections', 'E21', 'B-07/B-23'),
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
  users: bff('/users', 'E80', 'B-27'),
  audit: bff('/audit', 'E88', 'B-24'),
  alerts: bff('/alerts', 'E92', 'B-25'),
  health: bff('/health', 'E96', 'B-30/B-36'),
  reports: bff('/reports', 'E100', 'B-28'),
  pauseState: bff('/config/pause-state', 'E103', 'B-26'),
  securityKeys: bff('/security/keys', 'E107', 'B-29'),
  eventsOutbox: bff('/events/outbox', 'E111', 'B-30'),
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
