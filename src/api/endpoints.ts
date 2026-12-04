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
  /* --- A2+A3 additions (W2, Phase A2+A3) --- */
  /** E25/E26 — rail pause / resume (MISSING until B-15/B-23). Dual control. */
  railPause: (rail: string) => bff(`/rails/${encodeURIComponent(rail)}/pause`, 'E25', 'B-15/B-23'),
  railResume: (rail: string) => bff(`/rails/${encodeURIComponent(rail)}/resume`, 'E26', 'B-15/B-23'),
  /** E27 — corridor pause / resume (MISSING until B-15/B-23). Dual control. */
  corridorPause: (corridor: string) => bff(`/corridors/${encodeURIComponent(corridor)}/pause`, 'E27', 'B-15/B-23'),
  corridorResume: (corridor: string) => bff(`/corridors/${encodeURIComponent(corridor)}/resume`, 'E27', 'B-15/B-23'),
  /** E31 — one reconciliation break (MISSING until B-14). */
  reconciliationBreakDetail: (id: string) =>
    bff(`/reconciliation/breaks/${encodeURIComponent(id)}`, 'E31', 'B-14'),
  /** E30 — resolve a variance (proxy, EXISTS). Writes an audit record. */
  varianceResolve: (id: string) =>
    proxy(`/api/v1/reconciliation/variances/${encodeURIComponent(id)}/resolve`, 'E30', 'B-14'),
  /** E33 — start a reconciliation run (proxy, EXISTS). */
  reconRunStart: proxy('/api/v1/reconciliation/run', 'E33', 'B-14'),
  /** E34 — fetch a real rail report (proxy, EXISTS). Never caller-supplied balances. */
  railReportFetch: proxy('/api/v1/reconciliation/rail-report/fetch', 'E34', 'B-14'),
  /** E36 — network summary (proxy, EXISTS). */
  reconNetworkSummary: proxy('/api/v1/reconciliation/network/summary', 'E36', 'B-14'),
  /** E46 — attestations (proxy, EXISTS). E48 — ratio per asset (proxy, EXISTS). */
  reserveAttestations: proxy('/api/v1/reserves/attestations', 'E46', 'B-17'),
  reserveRatio: (assetId: string) =>
    proxy(`/api/v1/reserves/ratios/${encodeURIComponent(assetId)}`, 'E48', 'B-17'),
  /** E47 — verify reserves (proxy, EXISTS). */
  reserveVerify: proxy('/api/v1/reserves/verify', 'E47', 'B-17'),
  /** E51 — fee schedules (proxy, EXISTS, admin only). Read-only in v1. */
  feeSchedules: proxy('/api/v1/fees/schedules', 'E51', 'B-20'),
  /** E55 — routing rules (MISSING until B-20). Read-only in v1. */
  pricingRouting: bff('/pricing/routing', 'E55', 'B-20'),
  /** E57/E58/E59 — change requests (MISSING until B-20). Request-change only.
   * `bff()` prefixes `/api/v1/admin`, so this is `/api/v1/admin/change-requests`. */
  changeRequests: bff('/change-requests', 'E57', 'B-20'),
  changeRequestDetail: (id: string) =>
    bff(`/change-requests/${encodeURIComponent(id)}`, 'E59', 'B-20'),
  /** E61 — risk limits (proxy, EXISTS). Read-only in v1; never PUT directly. */
  riskLimits: proxy('/api/v1/risk/limits', 'E61', 'B-20'),
  /** E65–E68 — compliance oversight reads (MISSING until B-19/B-22). */
  complianceHolds: bff('/compliance/holds', 'E65', 'B-19'),
  complianceScreening: bff('/compliance/screening', 'E66', 'B-19'),
  complianceTravelRule: bff('/compliance/travel-rule', 'E67', 'B-22'),
  complianceWatchlist: bff('/compliance/watchlist', 'E68', 'B-22'),
  /** E76 — institution detail (MISSING until B-21). */
  institutionDetail: (id: string) => bff(`/institutions/${encodeURIComponent(id)}`, 'E76', 'B-21'),
  /** E77 — onboarding list (proxy, EXISTS). Status view only in v1. */
  onboardingList: proxy('/api/v1/certification/onboarding', 'E77', 'B-21'),
  /** E75 — approve/suspend (proxy, EXISTS). Suspend is dual control in A4. */
  institutionStatus: (id: string) =>
    proxy(`/api/v1/institutions/${encodeURIComponent(id)}/status`, 'E75', 'B-21'),
  /** E116/E121/E122/E124/E125 — Integration Registry reads (MISSING until B-46). */
  integrationDetail: (id: string) => bff(`/integrations/${encodeURIComponent(id)}`, 'E116', 'B-46'),
  integrationHealth: (id: string) =>
    bff(`/integrations/${encodeURIComponent(id)}/health`, 'E121', 'B-46/B-12'),
  integrationCapabilities: (id: string) =>
    bff(`/integrations/${encodeURIComponent(id)}/capabilities`, 'E122', 'B-48'),
  networkSummary: bff('/network/summary', 'E125', 'B-46'),
  /** E127/E131 — Corridor Registry reads (MISSING until B-47). */
  corridorDetail: (id: string) => bff(`/corridors/${encodeURIComponent(id)}`, 'E127', 'B-47'),
  corridorRails: (id: string) => bff(`/corridors/${encodeURIComponent(id)}/rails`, 'E131', 'B-47'),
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
