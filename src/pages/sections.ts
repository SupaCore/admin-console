import type { AdminEndpoint } from '../api'
import { ADMIN_ENDPOINTS } from '../api'

/**
 * Section metadata for Admin sections A1–A26 (roadmap §2.3) — data only,
 * no components. `BackendNotReady` renders a section from this table; when
 * a phase lands the section's endpoint, its route swaps the stub for the
 * real page. The endpoint `status` is data: every BFF row is `missing`
 * until the backend builds it (contract §3, roadmap B-02).
 */
export type SectionKey =
  | 'settlements'
  | 'settlement-detail'
  | 'ledger'
  | 'journal-detail'
  | 'ledger-corrections'
  | 'rails'
  | 'rail-detail'
  | 'reconciliation'
  | 'reconciliation-runs'
  | 'treasury'
  | 'reserves'
  | 'pricing'
  | 'policy'
  | 'compliance'
  | 'institutions'
  | 'users'
  | 'audit'
  | 'alerts'
  | 'health'
  | 'reports'
  | 'config'
  | 'security-keys'
  | 'events'
  | 'network'
  | 'corridors'

type SectionMeta = {
  title: string
  description: string
  endpoint: AdminEndpoint
}

export const SECTION_META: Record<SectionKey, SectionMeta> = {
  settlements: {
    title: 'Settlements',
    description: 'Filterable list: status, rail, corridor, institution, date, idempotency key.',
    endpoint: ADMIN_ENDPOINTS.settlements,
  },
  'settlement-detail': {
    title: 'Settlement detail',
    description:
      'Full composed-flow timeline, per-step status and error, journal, rail reference, reconciliation and audit links.',
    endpoint: ADMIN_ENDPOINTS.settlementDetail(':id'),
  },
  ledger: {
    title: 'Ledger — accounts & balances',
    description: 'Accounts by institution and currency, available balance. Missing account vs zero balance distinguished.',
    endpoint: ADMIN_ENDPOINTS.ledgerAccounts,
  },
  'journal-detail': {
    title: 'Journal detail',
    description: 'Journal lines, hash, linked settlement, reversal/correction record. Immutable — no edit UI.',
    endpoint: ADMIN_ENDPOINTS.journalDetail(':id'),
  },
  'ledger-corrections': {
    title: 'Ledger — corrections & reversals',
    description:
      'Controlled reversal/correction requests with the original journal, reason, maker, approver and compensating journal.',
    endpoint: ADMIN_ENDPOINTS.ledgerCorrections,
  },
  rails: {
    title: 'Rails & corridors',
    description: 'Per rail and corridor: environment, health, GetStatus liveness, auth status, go-live gate state.',
    endpoint: ADMIN_ENDPOINTS.rails,
  },
  'rail-detail': {
    title: 'Rail / corridor controls',
    description: 'Enable/disable/pause per rail or corridor, with who paused it, when, why, and what it affects.',
    endpoint: ADMIN_ENDPOINTS.railDetail(':rail'),
  },
  reconciliation: {
    title: 'Reconciliation — breaks',
    description: 'Breaks list: internal ID ↔ rail ref ↔ batch, variance, age, status, both sides compared.',
    endpoint: ADMIN_ENDPOINTS.reconciliationBreaks,
  },
  'reconciliation-runs': {
    title: 'Reconciliation — runs & rail reports',
    description: 'Run history, rail-report ingestion status, cross-institution runs, network summary.',
    endpoint: ADMIN_ENDPOINTS.reconciliationRuns,
  },
  treasury: {
    title: 'Treasury & liquidity',
    description: 'Prefunded balances, credit lines, funding movements, exposure — each movement linked to a ledger journal.',
    endpoint: ADMIN_ENDPOINTS.treasury,
  },
  reserves: {
    title: 'Reserves & attestations',
    description: 'Reserve verification, attestations, ratios per asset.',
    endpoint: ADMIN_ENDPOINTS.reserves,
  },
  pricing: {
    title: 'FX, fees & routing',
    description: 'FX rates/quotes (read), fee schedules (read + request-change), routing rules and risk limits (read + request-change).',
    endpoint: ADMIN_ENDPOINTS.pricingFx,
  },
  policy: {
    title: 'Policy & limits',
    description: 'Policy rules, amount/currency limits, per-institution limits — read + request-change, with effective version/date.',
    endpoint: ADMIN_ENDPOINTS.policy,
  },
  compliance: {
    title: 'Compliance oversight',
    description:
      'Screening summary, sanctions matches, holds overview, Travel Rule status, watchlist version/date. Casework lives in Compliance Console.',
    endpoint: ADMIN_ENDPOINTS.complianceSummary,
  },
  institutions: {
    title: 'Institutions & onboarding',
    description: 'List/detail, KYB status and expiry, rails/corridors enabled, approve/suspend, onboarding and certification state.',
    endpoint: ADMIN_ENDPOINTS.institutions,
  },
  users: {
    title: 'Users & RBAC',
    description: 'Full role matrix, role assignment, MFA status, last login, sessions, least privilege, segregation of duties.',
    endpoint: ADMIN_ENDPOINTS.users,
  },
  audit: {
    title: 'Audit trail',
    description: 'Append-only list: actor, institution, action, target, timestamp, result. Filter, export. No delete, no edit.',
    endpoint: ADMIN_ENDPOINTS.audit,
  },
  alerts: {
    title: 'Alerts & incidents',
    description: 'Failed settlements, ledger discrepancies, liquidity shortages, delayed events, incident log with status and owner.',
    endpoint: ADMIN_ENDPOINTS.alerts,
  },
  health: {
    title: 'System health',
    description: 'Per-service health/readiness (dependency-checked /ready), gateway status, outbox dead-letters, Kafka/event failures.',
    endpoint: ADMIN_ENDPOINTS.health,
  },
  reports: {
    title: 'Reporting & statements',
    description: 'Period reports and month-end close: backend-computed figures only, reconciliation sign-off state, export.',
    endpoint: ADMIN_ENDPOINTS.reports,
  },
  config: {
    title: 'Configuration & kill-switch',
    description: 'What can be paused/killed, who can do it, what it affects, pause history. The kill-switch is a backend control.',
    endpoint: ADMIN_ENDPOINTS.pauseState,
  },
  'security-keys': {
    title: 'Keys & certificates',
    description: 'mTLS certs, MLE keys, OAuth credentials, webhook secrets — status, expiry, rotation state. Secrets are never shown.',
    endpoint: ADMIN_ENDPOINTS.securityKeys,
  },
  events: {
    title: 'Events, outbox & messaging',
    description: 'Outbox dead-letters and replay, Kafka consumer lag/failures, messaging-gateway cross-border state, notification log.',
    endpoint: ADMIN_ENDPOINTS.eventsOutbox,
  },
  network: {
    title: 'Network & Integration Management',
    description:
      'Global integration registry: every integration (rails, SWIFT/ISO 20022, CBDC, stablecoins, blockchains/DLT, custody) with status. Planned is shown as planned, never as live.',
    endpoint: ADMIN_ENDPOINTS.integrations,
  },
  corridors: {
    title: 'Corridor Registry',
    description:
      'Corridors as entities independent of any one rail: jurisdictions, institutions, assets, currencies, rails, settlement methods, limits.',
    endpoint: ADMIN_ENDPOINTS.corridors,
  },
}
