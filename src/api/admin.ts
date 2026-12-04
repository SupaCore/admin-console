/**
 * Phase A1 domain types + calls (BFF contract §3, rows E01–E22).
 *
 * Every shape below is CONTRACT (the BFF rows are MISSING at backend HEAD
 * `6c974c4` except E02/E03/E08/E14, which are EXISTS proxy rows). Page code
 * imports these functions, never raw paths. The functions return exactly
 * what the backend returned — no frontend-calculated totals, no FX, no
 * fees. A field the backend did not return stays `undefined` so the page
 * can render "unavailable" instead of a fake zero.
 */
import { ADMIN_ENDPOINTS } from './endpoints'
import { get, getList, post } from './client'
import { buildListQuery } from './pagination'
import type { ListPage, PageParams } from './types'

/* ------------------------------------------------------------------ E01 */

export type OverviewData = {
  settlementsByStatus?: Record<string, number>
  valueByRail?: Array<{ rail: string; currency: string; amountMinor: number }>
  valueByCorridor?: Array<{ corridor: string; currency: string; amountMinor: number }>
  openBreaks?: { count: number; oldestAgeDays: number }
  failedEvents?: { count: number }
  railHealth?: { up: number; down: number; unknown: number }
}

export function fetchOverview(): Promise<OverviewData> {
  return get<OverviewData>(ADMIN_ENDPOINTS.overview.path)
}

/**
 * E02/E03 fallback, used ONLY when E01 is unavailable. The caller must say
 * so in the UI ("Overview source: analytics fallback — E01 unavailable").
 * The analytics shapes are CONTRACT (handlers not read); the caller reads
 * only the fields below and treats anything absent as unavailable.
 */
export async function fetchOverviewFallback(): Promise<OverviewData> {
  const [executive, settlement] = await Promise.all([
    get<Record<string, unknown>>(ADMIN_ENDPOINTS.analyticsExecutive.path).catch(() => null),
    get<Record<string, unknown>>(ADMIN_ENDPOINTS.analyticsSettlement.path).catch(() => null),
  ])
  const from = <K extends keyof OverviewData>(
    row: Record<string, unknown> | null,
    key: K,
  ): OverviewData[K] | undefined => (row?.[key] as OverviewData[K] | undefined) ?? undefined
  return {
    settlementsByStatus: from(executive, 'settlementsByStatus') ?? from(settlement, 'settlementsByStatus'),
    valueByRail: from(executive, 'valueByRail') ?? from(settlement, 'valueByRail'),
    valueByCorridor: from(executive, 'valueByCorridor') ?? from(settlement, 'valueByCorridor'),
    openBreaks: from(executive, 'openBreaks') ?? from(settlement, 'openBreaks'),
    failedEvents: from(executive, 'failedEvents') ?? from(settlement, 'failedEvents'),
    railHealth: from(executive, 'railHealth') ?? from(settlement, 'railHealth'),
  }
}

/* ------------------------------------------------------------- E04 / E06 */

export type FxBreakdown = {
  quoteId?: string
  rate?: string
  fromCurrency?: string
  toCurrency?: string
  expiresAt?: string
} | null

export type FeeBreakdown = {
  amountMinor?: number
  currency?: string
  scheduleId?: string
} | null

export type SettlementSummary = {
  id: string
  institutionId: string
  rail: string
  corridor: string
  amountMinor: number
  currency: string
  fx?: FxBreakdown
  fees?: FeeBreakdown
  status: string
  idempotencyKey?: string
  createdAt?: string
  updatedAt?: string
}

export type SettlementFilters = {
  status?: string
  rail?: string
  corridor?: string
  institutionId?: string
  from?: string
  to?: string
  /** Idempotency key / payment ID search (contract `q`). */
  q?: string
}

export function fetchSettlements(
  filters: SettlementFilters,
  pageParams: PageParams = {},
): Promise<ListPage<SettlementSummary>> {
  return getList<SettlementSummary>(
    ADMIN_ENDPOINTS.settlements.path,
    buildListQuery(pageParams, filters),
  )
}

/** The composed-flow steps, in contract order (E06). Note: the contract
 * calls this "the 13 composed steps" but enumerates 14 names (ValidateAsset
 * → … → Audit); the page renders the enumerated list, and the count
 * discrepancy is recorded in the A1 PR for the backend to resolve. */
export const COMPOSED_FLOW_STEPS = [
  'ValidateAsset',
  'PlanRoute',
  'AssessRisk',
  'ReserveLiquidity',
  'FX',
  'Policy',
  'Compliance',
  'Fees',
  'Rail dispatch',
  'Journal',
  'Treasury',
  'Reconciliation',
  'Commit',
  'Audit',
] as const

export type TimelineStepStatus = 'pending' | 'running' | 'done' | 'failed' | 'skipped'

export type TimelineStep = {
  step: string
  status: TimelineStepStatus
  error?: { code: string; message: string } | null
  startedAt?: string | null
  endedAt?: string | null
}

export type SettlementDetail = SettlementSummary & {
  timeline?: TimelineStep[]
  journalId?: string | null
  railReference?: string | null
  reconciliationId?: string | null
  auditRecordIds?: string[]
}

export function fetchSettlement(id: string): Promise<SettlementDetail> {
  return get<SettlementDetail>(ADMIN_ENDPOINTS.settlementDetail(id).path)
}

/** E08 initiate (sandbox only). `body` is sent exactly as the caller built it.
 * Wire field is `amount`, NOT `amountMinor`: the settlement service decodes
 * `Settlement.Amount` from JSON field `amount` (backend
 * `services/settlement-engine/store.go:20`, `json:"amount"`), has no
 * `amountMinor` handling and no custom unmarshaller, so an `amountMinor`
 * body decodes to Amount 0 and is rejected 400 "amount must be positive".
 * The value is still a minor-unit integer — only the field name differs
 * from the console's read shapes, where the BFF maps upstream `amount`
 * back to `amountMinor` (BFF `settlements.go:120`). Contract E08 body. */
export function initiateSettlement(body: {
  institutionId: string
  amount: number
  currency: string
  assetClass: string
  assetId?: string
  /** Source account (UUID). Required — the engine does not default accounts. */
  fromAccountId: string
  /** Destination account (UUID). Required — the engine screens `toAccountId` as the counterparty. */
  toAccountId: string
}): Promise<{ id?: string } & Record<string, unknown>> {
  return post(ADMIN_ENDPOINTS.settlementCreate.path, body)
}

/** E10 cancel, pre-submission only. 422 `too late to cancel` after submission. */
export function cancelSettlement(
  id: string,
  reason: string,
  options: { idempotencyKey?: string; correlationId?: string } = {},
): Promise<unknown> {
  return post(
    ADMIN_ENDPOINTS.settlementCancel(id).path,
    { reason },
    { idempotencyKey: options.idempotencyKey, correlationId: options.correlationId },
  )
}

/* ------------------------------------------------------------- E13 / E14 */

export type LedgerAccount = {
  accountId: string
  institutionId: string
  currency: string
  type: string
  /** Missing field = balance unknown (render "unavailable"); 0 = zero balance. */
  availableMinor?: number | null
  status?: string
}

export type LedgerFilters = {
  institutionId?: string
  currency?: string
}

export function fetchLedgerAccounts(
  filters: LedgerFilters,
  pageParams: PageParams = {},
): Promise<ListPage<LedgerAccount>> {
  return getList<LedgerAccount>(
    ADMIN_ENDPOINTS.ledgerAccounts.path,
    buildListQuery(pageParams, filters),
  )
}

/**
 * E14 single-balance fallback, ONLY where a specific account is requested
 * (`?accountId=` on /ledger). Returns the balance shape exactly as the
 * proxied route returns it; a 404 means the account does not exist (missing
 * account), which is different from `availableMinor: 0` (zero balance).
 */
export function fetchLedgerBalance(accountId: string): Promise<{
  accountId: string
  availableMinor?: number | null
  currency?: string
  institutionId?: string
}> {
  return get(ADMIN_ENDPOINTS.ledgerBalance(accountId).path)
}

/* ------------------------------------------------------------- E16 / E17 */

export type JournalLine = {
  accountId: string
  side: 'DEBIT' | 'CREDIT'
  amountMinor: number
  currency: string
}

export type JournalDetail = {
  journalId: string
  lines: JournalLine[]
  hash?: string | null
  settlementId?: string | null
  reversalOfJournalId?: string | null
  compensatingJournalId?: string | null
  createdAt?: string
}

export function fetchJournal(id: string): Promise<JournalDetail> {
  return get<JournalDetail>(ADMIN_ENDPOINTS.journalDetail(id).path)
}

/* ------------------------------------------------------------- E19 / E21 */

export type CorrectionRequest = {
  id: string
  journalId: string
  reason: string
  makerId?: string
  maker?: string
  approverId?: string | null
  approver?: string | null
  status: string
  compensatingJournalId?: string | null
  createdAt?: string
  decidedAt?: string | null
}

export type CorrectionFilters = {
  status?: string
  journalId?: string
}

export function fetchCorrections(
  filters: CorrectionFilters,
  pageParams: PageParams = {},
): Promise<ListPage<CorrectionRequest>> {
  return getList<CorrectionRequest>(
    ADMIN_ENDPOINTS.ledgerCorrections.path,
    buildListQuery(pageParams, filters),
  )
}

/** E19 — maker-only request. Never edits the journal; creates a pending approval. */
export function createCorrection(
  body: { journalId: string; reason: string },
  options: { idempotencyKey?: string; correlationId?: string } = {},
): Promise<CorrectionRequest> {
  return post<CorrectionRequest>(ADMIN_ENDPOINTS.correctionCreate.path, body, {
    idempotencyKey: options.idempotencyKey,
    correlationId: options.correlationId,
  })
}
