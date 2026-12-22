/**
 * Admin BFF endpoint paths (BFF contract §3, `SupaCore-Admin-BFF-Contract.md`).
 *
 * Page code imports paths from here — never hard-codes a URL, never calls a
 * backend service directly. Every path below goes through the api-gateway
 * (`VITE_API_URL`); the gateway proxies or hands to the Admin BFF.
 *
 * Status verified against the Admin BFF switch (master-redesign audit,
 * 14 Dec 2026, backend 078e59e6): overview, settlements, ledger, rails,
 * reconciliation, treasury, pricing, policy, institutions and the RBAC
 * matrix are live BFF routes and are marked `exists`. A page whose
 * endpoint is genuinely `missing` renders the honest "unavailable —
 * backend not ready" state, never a fabricated number. `status` is
 * data, not a guess.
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
 * E08 initiate, E14 single-balance fallback, E02/E03 analytics fallback,
 * E75 institution status, and issuance mint/redeem (staff filing is 403
 * by design — the issuer executes). Everything else stays on its BFF
 * row — Admin reads go through the BFF (contract §1, correction 2: the
 * gateway groups for the proxied mounts allow `admin` only, so
 * `read-only` / `compliance` views cannot use them).
 *
 * 14 Dec 2026 batch: E30/E33/E34/E36 (reconciliation), E47 (reserve
 * verify), E51 (fee schedules) and E61 (risk limits) moved from their
 * proxy mounts to Admin BFF routes with the SAME suffix structure under
 * `/api/v1/admin` (e.g. `/api/v1/risk/limits` → `/api/v1/admin/risk/limits`),
 * added by the backend in the same batch. If the backend names any of
 * these differently, this file is the one place to reconcile.
 */
const proxy = (path: string, contractId: string, backendItem: string): AdminEndpoint => ({
  path,
  contractId,
  status: 'exists',
  backendItem,
})

export const ADMIN_ENDPOINTS = {
  overview: bff('/overview', 'E01', 'B-01/B-02', 'exists'),
  settlements: bff('/settlements', 'E04', 'B-06', 'exists'),
  settlementDetail: (id: string) => bff(`/settlements/${encodeURIComponent(id)}`, 'E06', 'B-06', 'exists'),
  /** E10 cancel (pre-submission only). MISSING until B-09/B-23 lands. */
  settlementCancel: (id: string) => bff(`/settlements/${encodeURIComponent(id)}/cancel`, 'E10', 'B-09/B-23', 'exists'),
  /**
   * E09 retry / E11 reverse — MISSING until B-09/B-23 lands, and DISABLED in
   * the Phase A1 UI with the reason "requires dual control — Phase A4".
   * Page code must never call these in A1; they are listed so the
   * disabled-button reason names the exact contract row.
   */
  settlementRetry: (id: string) => bff(`/settlements/${encodeURIComponent(id)}/retry`, 'E09', 'B-09/B-23', 'exists'),
  settlementReverse: (id: string) => bff(`/settlements/${encodeURIComponent(id)}/reverse`, 'E11', 'B-09/B-23', 'exists'),
  /**
   * E08 initiate — EXISTS as a proxied route (`POST /api/v1/settlements`,
   * `settlements.create`). Sandbox only in v1. The BFF initiation wrapper
   * is pending B-09/B-23; until it lands the page calls the contract path
   * through the gateway client and surfaces a 404/503 honestly.
   */
  settlementCreate: proxy('/api/v1/settlements', 'E08', 'B-09/B-23'),
  ledgerAccounts: bff('/ledger/accounts', 'E13', 'B-07', 'exists'),
  ledgerAccountDetail: (id: string) => bff(`/ledger/accounts/${encodeURIComponent(id)}`, 'E13', 'B-07', 'exists'),
  /**
   * Ledger account create — gateway proxy route. The Admin BFF session
   * is injected by the gateway for this exact POST (session-inject
   * allowlist), so the browser sends only the session cookie, CSRF
   * token and Idempotency-Key; it never holds a bearer token.
   */
  ledgerAccountCreate: proxy('/api/v1/ledgers/accounts', '—', 'Ledger account form'),
  /** E14 single-balance — EXISTS proxy; fallback ONLY for a specific account. */
  ledgerBalance: (accountId: string) =>
    proxy(`/api/v1/ledgers/${encodeURIComponent(accountId)}/balances`, 'E14', 'B-07'),
  journalList: bff('/ledger/journals', 'E16', 'B-07', 'exists'),
  journalDetail: (id: string) => bff(`/ledger/journals/${encodeURIComponent(id)}`, 'E17', 'B-07', 'exists'),
  ledgerCorrections: bff('/ledger/corrections', 'E21', 'B-07/B-23', 'exists'),
  ledgerCorrectionDetail: (id: string) => bff(`/ledger/corrections/${encodeURIComponent(id)}`, 'E21', 'B-07/B-23', 'exists'),
  /** E19 create correction — same path as E21, POST. MISSING until B-07/B-23. */
  correctionCreate: bff('/ledger/corrections', 'E19', 'B-07/B-23', 'exists'),
  /** E02/E03 — EXISTS proxy; Overview fallback only when E01 is unavailable. */
  analyticsExecutive: proxy('/api/v1/analytics/executive', 'E02', 'B-01/B-02'),
  analyticsSettlement: proxy('/api/v1/analytics/settlement', 'E03', 'B-01/B-02'),
  rails: bff('/rails', 'E23', 'B-12', 'exists'),
  railDetail: (rail: string) => bff(`/rails/${encodeURIComponent(rail)}`, 'E24', 'B-12', 'exists'),
  reconciliationBreaks: bff('/reconciliation/breaks', 'E29', 'B-14', 'exists'),
  reconciliationRuns: bff('/reconciliation/runs', 'E39', 'B-14', 'exists'),
  treasury: bff('/treasury', 'E45', 'B-16', 'exists'),
  /** E43/E44 — fund / transfer filing under dual control (D-57 PR-B). EXISTS:
   * the maker files a PENDING approval (202, nothing moves); a second,
   * different admin approves in the approvals queue before execution. */
  treasuryFund: bff('/treasury/fund', 'E43', 'B-16/D-57', 'exists'),
  treasuryTransfer: bff('/treasury/transfer', 'E44', 'B-16/D-57', 'exists'),
  reserves: bff('/treasury/reserves', 'E49', 'B-29', 'exists'),
  pricingFx: bff('/pricing/fx', 'E50', 'B-20', 'exists'),
  policy: bff('/policy', 'E60', 'B-20', 'exists'),
  complianceSummary: bff('/compliance/summary', 'E64', 'B-19/B-22', 'exists'),
  /** Cases are their own list/detail reads — the summary does not embed them. */
  complianceCases: bff('/compliance/cases', 'E64', 'B-19/B-22', 'exists'),
  complianceCaseDetail: (id: string) => bff(`/compliance/cases/${encodeURIComponent(id)}`, 'E64', 'B-19/B-22', 'exists'),
  institutions: bff('/institutions', 'E76', 'B-21', 'exists'),
  users: bff('/users', 'E80', 'B-27', 'exists'),
  /** E81 role change — dual control via E22 (`role-change`), returns 202. */
  userRoles: (id: string) => bff(`/users/${encodeURIComponent(id)}/roles`, 'E81', 'B-27/B-23', 'exists'),
  /**
   * User lifecycle (admin-backend-leftovers patch, 19 Dec 2026) —
   * invite / disable / MFA reset, all dual control (202). Filing
   * fails closed 503 naming the missing KEYCLOAK_ADMIN_* config
   * until the Keycloak Admin service account is provisioned.
   * 'unverified' until that backend patch merges and deploys.
   */
  userInvite: bff('/users/invite', '—', 'Admin leftovers', 'unverified'),
  userDisable: (id: string) => bff(`/users/${encodeURIComponent(id)}/disable`, '—', 'Admin leftovers', 'unverified'),
  userMfaReset: (id: string) => bff(`/users/${encodeURIComponent(id)}/mfa-reset`, '—', 'Admin leftovers', 'unverified'),
  userSessions: (id: string) => bff(`/users/${encodeURIComponent(id)}/sessions`, 'E82', 'B-27', 'exists'),
  sessionRevoke: (id: string, sessionId: string) =>
    bff(`/users/${encodeURIComponent(id)}/sessions/${encodeURIComponent(sessionId)}/revoke`, 'E83', 'B-27', 'exists'),
  /** E87 RBAC matrix as data — EXISTS (audit 14 Dec). Never hard-code the matrix in the UI. */
  rbacMatrix: bff('/rbac/matrix', 'E87', 'B-18/B-27', 'exists'),
  audit: bff('/audit', 'E88', 'B-24', 'exists'),
  /** E90 audit export — EXISTS (B-24). Deterministic CSV / regulator JSON. */
  auditExport: bff('/audit/export', 'E90', 'B-24', 'exists'),
  alerts: bff('/alerts', 'E92', 'B-25', 'exists'),
  /** Wave 5: alert acknowledge / resolve (NOC lifecycle, admin/operator). */
  alertAck: (id: string) => bff(`/alerts/${encodeURIComponent(id)}/ack`, 'E92', 'Wave 5', 'exists'),
  alertResolve: (id: string) => bff(`/alerts/${encodeURIComponent(id)}/resolve`, 'E92', 'Wave 5', 'exists'),
  /** E93 incidents — EXISTS (B-25). E93a create, E94 assign. */
  incidents: bff('/incidents', 'E93', 'B-25', 'exists'),
  incidentDetail: (id: string) => bff(`/incidents/${encodeURIComponent(id)}`, 'E93', 'B-25', 'exists'),
  incidentCreate: bff('/incidents', 'E93a', 'B-25', 'exists'),
  incidentAssign: (id: string) => bff(`/incidents/${encodeURIComponent(id)}/assign`, 'E94', 'B-25/B-31', 'exists'),
  /** E95a notification send log — EXISTS (B-31). Read-only. */
  notifications: bff('/notifications', 'E95a', 'B-31', 'exists'),
  /**
   * Wave 5 manual send — the only human send path. Admin/operator;
   * notification-service enforces category, recipient validation,
   * reason, audit, delivery tracking and duplicate protection.
   */
  notificationManualSend: bff('/notifications/manual-send', 'E95', 'Wave 5', 'exists'),
  notificationRetry: (id: string) =>
    bff(`/notifications/${encodeURIComponent(id)}/retry`, 'E95', 'Wave 5', 'exists'),
  /** Wave 0 persisted per-user settings (backend 12eeb175, migration 000006). */
  settings: bff('/settings', '—', 'Wave 0', 'exists'),
  /** Profile is a separate flat GET/PUT — never nested inside /settings. */
  settingsProfile: bff('/settings/profile', '—', 'Wave 0', 'exists'),
  settingsPassword: bff('/settings/password', '—', 'Wave 0', 'exists'),
  /**
   * On-call escalation contacts/policies/escalations (A5 chunk 4,
   * ADR A5 §5.2/§5.3, D-57). No BFF contract row yet — contractId
   * '—'. Backend: notification-service via Admin BFF; writes are
   * admin-only, ack is admin/operator. Status 'unverified' until
   * the backend PR merges and deploys.
   */
  oncallContacts: bff('/oncall/contacts', '—', 'A5 chunk 4', 'exists'),
  oncallContact: (id: string) => bff(`/oncall/contacts/${encodeURIComponent(id)}`, '—', 'A5 chunk 4', 'unverified'),
  oncallPolicies: bff('/oncall/policies', '—', 'A5 chunk 4', 'exists'),
  oncallPolicy: (severity: string) => bff(`/oncall/policies/${encodeURIComponent(severity)}`, '—', 'A5 chunk 4', 'unverified'),
  oncallEscalations: bff('/oncall/escalations', '—', 'A5 chunk 4', 'exists'),
  oncallEscalationCreate: bff('/oncall/escalations', '—', 'A5 chunk 4', 'exists'),
  oncallEscalationAck: (id: string) => bff(`/oncall/escalations/${encodeURIComponent(id)}/ack`, '—', 'A5 chunk 4', 'unverified'),
  health: bff('/health', 'E96', 'B-30/B-36', 'exists'),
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
  eventsOutbox: bff('/events/outbox', 'E111', 'B-30', 'exists'),
  /** E111b outbox replay via Admin — dual control (`outbox.replay`), returns 202. */
  outboxReplay: (id: string) => bff(`/events/outbox/${encodeURIComponent(id)}/replay`, 'E111b', 'B-30', 'exists'),
  webhookDeliveries: bff('/webhooks/deliveries', 'E112', 'B-30', 'exists'),
  /** E114 messaging-gateway state — EXISTS (B-30). Kafka lag has no source: null + unavailable. */
  eventsMessaging: bff('/events', 'E114', 'B-30', 'exists'),
  /** E22 approvals — dual control (B-23). List/get/approve/reject + create (E22b). */
  approvals: bff('/approvals', 'E22', 'B-23', 'exists'),
  approvalCreate: bff('/approvals', 'E22b', 'B-23', 'exists'),
  approvalDetail: (id: string) => bff(`/approvals/${encodeURIComponent(id)}`, 'E22', 'B-23', 'exists'),
  approvalApprove: (id: string) => bff(`/approvals/${encodeURIComponent(id)}/approve`, 'E22', 'B-23', 'exists'),
  approvalReject: (id: string) => bff(`/approvals/${encodeURIComponent(id)}/reject`, 'E22', 'B-23', 'exists'),
  integrations: bff('/integrations', 'E115', 'B-46', 'exists'),
  integrationCreate: bff('/integrations', 'E117', 'B-46', 'exists'),
  corridors: bff('/corridors', 'E126', 'B-47', 'exists'),
  corridorCreate: bff('/corridors', 'E128', 'B-47', 'exists'),
  /* --- A2+A3 additions (W2, Phase A2+A3) --- */
  /** E25/E26 — rail pause / resume (MISSING until B-15/B-23). Dual control. */
  /**
   * Rail create/edit aliases (admin-backend-leftovers patch): a rail
   * row IS an integration-registry row, so POST /rails and
   * PATCH /rails/{rail} are the integration handlers under rail
   * names — create is dual control (202), material edits dual,
   * name/notes/version direct. 'unverified' until merge+deploy.
   */
  railCreate: bff('/rails', 'E117', 'Admin leftovers', 'unverified'),
  railPatch: (rail: string) => bff(`/rails/${encodeURIComponent(rail)}`, 'E118', 'Admin leftovers', 'unverified'),
  railPause: (rail: string) => bff(`/rails/${encodeURIComponent(rail)}/pause`, 'E25', 'B-15/B-23', 'exists'),
  railResume: (rail: string) => bff(`/rails/${encodeURIComponent(rail)}/resume`, 'E26', 'B-15/B-23', 'exists'),
  /** E27 — corridor pause / resume (MISSING until B-15/B-23). Dual control. */
  corridorPause: (corridor: string) => bff(`/corridors/${encodeURIComponent(corridor)}/pause`, 'E27', 'B-15/B-23', 'exists'),
  corridorResume: (corridor: string) => bff(`/corridors/${encodeURIComponent(corridor)}/resume`, 'E27', 'B-15/B-23', 'exists'),
  corridorActivate: (id: string) => bff(`/corridors/${encodeURIComponent(id)}/activate`, 'E129', 'B-47', 'exists'),
  corridorSuspend: (id: string) => bff(`/corridors/${encodeURIComponent(id)}/suspend`, 'E130', 'B-47', 'exists'),
  /** E31 — one reconciliation break (MISSING until B-14). */
  reconciliationBreakDetail: (id: string) =>
    bff(`/reconciliation/breaks/${encodeURIComponent(id)}`, 'E31', 'B-14', 'exists'),
  /** E30 — resolve a variance (BFF, 14 Dec batch). Writes an audit record. */
  varianceResolve: (id: string) =>
    bff(`/reconciliation/variances/${encodeURIComponent(id)}/resolve`, 'E30', 'B-14', 'exists'),
  /** E33 — start a reconciliation run (BFF, 14 Dec batch). */
  reconRunStart: bff('/reconciliation/run', 'E33', 'B-14', 'exists'),
  /** E34 — fetch a real rail report (BFF, 14 Dec batch). Never caller-supplied balances. */
  railReportFetch: bff('/reconciliation/rail-report/fetch', 'E34', 'B-14', 'exists'),
  /** E36 — network summary (BFF, 14 Dec batch). */
  reconNetworkSummary: bff('/reconciliation/network/summary', 'E36', 'B-14', 'exists'),
  /** E46 — attestations via BFF; assetId query is required by the backend. */
  reserveAttestations: bff('/treasury/reserves', 'E46', 'B-17', 'exists'),
  reserveRatio: (assetId: string) =>
    bff(`/treasury/reserves/ratios/${encodeURIComponent(assetId)}`, 'E48', 'B-17', 'exists'),
  /** E47 — verify reserves (BFF, 14 Dec batch). */
  reserveVerify: bff('/reserves/verify', 'E47', 'B-17', 'exists'),
  /** E51 — fee schedules (BFF, 14 Dec batch). Read-only in v1. */
  feeSchedules: bff('/fees/schedules', 'E51', 'B-20', 'exists'),
  /** E55 — routing rules (MISSING until B-20). Read-only in v1. */
  pricingRouting: bff('/pricing/routing', 'E55', 'B-20', 'exists'),
  /** E57/E58/E59 — change requests (MISSING until B-20). Request-change only.
   * `bff()` prefixes `/api/v1/admin`, so this is `/api/v1/admin/change-requests`. */
  changeRequests: bff('/change-requests', 'E57', 'B-20', 'exists'),
  changeRequestDetail: (id: string) =>
    bff(`/change-requests/${encodeURIComponent(id)}`, 'E59', 'B-20', 'exists'),
  /** E61 — risk limits (BFF, 14 Dec batch). Read-only in v1; never PUT directly. */
  riskLimits: bff('/risk/limits', 'E61', 'B-20', 'exists'),
  /** E65–E68 — compliance oversight reads (MISSING until B-19/B-22). */
  complianceHolds: bff('/compliance/holds', 'E65', 'B-19', 'exists'),
  complianceScreening: bff('/compliance/screening', 'E66', 'B-19', 'exists'),
  complianceTravelRule: bff('/compliance/travel-rule', 'E67', 'B-22', 'exists'),
  complianceWatchlist: bff('/compliance/watchlist', 'E68', 'B-22', 'exists'),
  /** E76 — institution detail (MISSING until B-21). */
  institutionDetail: (id: string) => bff(`/institutions/${encodeURIComponent(id)}`, 'E76', 'B-21', 'exists'),
  /** E77 — onboarding list (proxy, EXISTS). Status view only in v1. */
  onboardingList: bff('/onboarding?pageSize=100', 'E77', 'Wave 0', 'exists'),
  /**
   * E75 — institution update save (Wave B BFF route). The console
   * holds only the server-managed session cookie, so saving via
   * the raw `/api/v1/institutions/{id}/status` proxy mount 401d
   * ("No admin session"). The BFF route rides the admin session
   * and files the dual-control approval (202) — nothing executes
   * until a second admin decides in Approvals.
   */
  institutionStatus: (id: string) =>
    bff(`/institutions/${encodeURIComponent(id)}/status`, 'E75', 'Wave B', 'exists'),
  /**
   * KYB backfill — admin-only, idempotent. Creates the missing
   * waiting KYB decision record (and compliance-engine DRAFT) for
   * every institution that has none; existing records are never
   * overwritten and no approval is invented. 200 when every
   * institution was handled, 207 with a `failed` list otherwise.
   */
  institutionKybBackfill: bff('/institutions/kyb-backfill', '—', 'KYB backfill', 'exists'),
  /** E116/E121/E122/E124/E125 — Integration Registry reads (MISSING until B-46). */
  integrationDetail: (id: string) => bff(`/integrations/${encodeURIComponent(id)}`, 'E116', 'B-46', 'exists'),
  integrationHealth: (id: string) =>
    bff(`/integrations/${encodeURIComponent(id)}/health`, 'E121', 'B-46/B-12', 'exists'),
  integrationCapabilities: (id: string) =>
    bff(`/integrations/${encodeURIComponent(id)}/capabilities`, 'E122', 'B-48', 'exists'),
  networkSummary: bff('/network/summary', 'E125', 'B-46', 'exists'),
  integrationPatch: (id: string) => bff(`/integrations/${encodeURIComponent(id)}`, 'E118', 'B-46', 'exists'),
  integrationActivate: (id: string) => bff(`/integrations/${encodeURIComponent(id)}/activate`, 'E119', 'B-46', 'exists'),
  integrationSuspend: (id: string) => bff(`/integrations/${encodeURIComponent(id)}/suspend`, 'E120', 'B-46', 'exists'),
  /** E127/E131 — Corridor Registry reads (MISSING until B-47). */
  corridorDetail: (id: string) => bff(`/corridors/${encodeURIComponent(id)}`, 'E127', 'B-47', 'exists'),
  /** Corridor edit PATCH (admin-backend-leftovers): notes-only applies
   * at once; any material field files corridor.update (202). */
  corridorPatch: (id: string) => bff(`/corridors/${encodeURIComponent(id)}`, '—', 'Admin leftovers', 'unverified'),
  corridorRails: (id: string) => bff(`/corridors/${encodeURIComponent(id)}/rails`, 'E131', 'B-47', 'exists'),
  /* --- Wave 1 operations (assets / institutions create / KYB / onboarding) --- */
  /** Wave 0 BFF asset surface (backend 12eeb175). List/create exist;
   * suspend/resume file a pending independent approval (202, CR-02). */
  assets: bff('/assets', '—', 'Wave 0', 'exists'),
  /** PUT files a maker-checker asset update (202, kind asset-update);
   * nothing changes until a distinct checker approves. */
  assetUpdate: (id: string) =>
    bff(`/assets/${encodeURIComponent(id)}`, '—', 'Wave 0', 'exists'),
  assetSuspend: (id: string) =>
    bff(`/assets/${encodeURIComponent(id)}/suspend`, '—', 'Wave 0', 'exists'),
  assetResume: (id: string) =>
    bff(`/assets/${encodeURIComponent(id)}/resume`, '—', 'Wave 0', 'exists'),
  assetApprovals: bff('/assets/approvals?status=pending', '—', 'Wave 0', 'exists'),
  assetApprovalDecide: (id: string, decision: 'approve' | 'reject') =>
    bff(`/assets/approvals/${encodeURIComponent(id)}/${decision}`, '—', 'Wave 0', 'exists'),
  /**
   * Issuer authorisation for one asset. GET returns the record, or
   * 404 when none has been filed. POST files a maker-checker
   * approval (202, kind `issuer-authorisation`, action `file`);
   * the record lands as ISSUER_PENDING only after a different
   * checker approves it in Pending asset approvals. Each lifecycle
   * transition below likewise files an approval (202) — nothing
   * changes on filing. 'unverified' until the paired BFF routes
   * merge and deploy; the UI surfaces failures honestly and never
   * treats an unavailable readback as "none filed".
   */
  issuerAuthorisation: (id: string) =>
    bff(`/assets/${encodeURIComponent(id)}/issuer-authorisation`, '—', 'Issuer authorisation', 'unverified'),
  issuerAuthorisationTransition: (
    id: string,
    action:
      | 'approve-issuer'
      | 'activate-issuer'
      | 'suspend-issuer'
      | 'resume-issuer'
      | 'retire-issuer',
  ) =>
    bff(
      `/assets/${encodeURIComponent(id)}/issuer-authorisation/${action}`,
      '—',
      'Issuer authorisation',
      'unverified',
    ),
  /** Issuance mint/redeem filing. Gateway group is issuer-role only and the
   * service matrix denies staff direct mint/redeem (B2) — a staff filing is
   * rejected 403 and the page says so plainly; the issuer executes. */
  issuanceMint: proxy('/api/v1/issuance/mint', '—', 'Wave 1'),
  issuanceRedeem: proxy('/api/v1/issuance/redeem', '—', 'Wave 1'),
  /** KYB approval — RETIRED in Admin: the Compliance Console
   * dual-control decision is canonical; this route now answers
   * 409 and the console never calls it. */
  kybApprove: (institutionId: string) =>
    bff(`/compliance/kyb/${encodeURIComponent(institutionId)}/approve`, '—', 'Onboarding flow', 'missing'),
  /** Onboarding cases via the Wave 0 BFF surface (backend 12eeb175):
   * create / submit / decide / step-complete, admin session. */
  onboardingCreate: bff('/onboarding', '—', 'Wave 0', 'exists'),
  onboardingSubmit: (id: string) =>
    bff(`/onboarding/${encodeURIComponent(id)}/submit`, '—', 'Wave 0', 'exists'),
  onboardingDecide: (id: string, decision: 'approve' | 'reject' | 'request-changes') =>
    bff(
      `/onboarding/${encodeURIComponent(id)}/${decision}`,
      '—',
      'Wave 0',
      'exists',
    ),
  /* --- Wave 4 (compliance decisions / settings) --- */
  complianceApprovals: bff('/compliance/approvals', '—', 'Wave 0', 'exists'),
  complianceApprovalDecide: (id: string, decision: 'approve' | 'reject') =>
    bff(`/compliance/approvals/${encodeURIComponent(id)}/${decision}`, '—', 'Wave 0', 'exists'),
  onboardingStepComplete: (id: string, step: string) =>
    bff(
      `/onboarding/${encodeURIComponent(id)}/steps/${encodeURIComponent(step)}/complete`,
      '—',
      'Wave 0',
      'exists',
    ),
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
