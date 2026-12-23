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
import { get, getList, post, put, requestEnvelope } from './client'
import { errorFromResponse } from './errors'
import { newRequestId } from './ids'
import { buildListQuery } from './pagination'
import { getApiBaseUrl } from '../config/env'
import type { ListPage, PageParams } from './types'

/* ------------------------------------------------------------------ E01 */

export type OverviewData = {
  /** Analytics executive embedded by the BFF in /admin/overview
   * (server-to-service fetch). Null/absent when analytics was
   * unavailable to the BFF — never a fabricated zero. */
  analyticsExecutive?: AnalyticsExecutive
  /**
   * BFF today block (23 Dec 2026): settlements created on the
   * current UTC day, from the settlement record itself — settled
   * (COMPLETED) volume grouped by currency, never summed across
   * currencies. Null/absent on an older engine: fall back honestly.
   */
  today?: {
    date?: string
    timezone?: string
    settlements?: number
    settledCount?: number
    settledVolumeByCurrency?: Array<{
      currency: string
      currencyLabel?: string
      amountMinor: number
      amountMajor?: string | null
    }>
    source?: string
  }
  settlementsByStatus?: Record<string, number>
  /** Backend PR #321: whose settlements the by-status counts cover
   * ('all institutions' / 'your institution only'); null when the
   * counts themselves are unavailable. */
  settlementsScope?: string | null
  settlementsTotal?: number | null
  valueByRail?: Array<{ rail: string; currency: string; amountMinor: number }>
  valueByCorridor?: Array<{ corridor: string; currency: string; amountMinor: number }>
  openBreaks?: { count: number; oldestAgeDays: number }
  failedEvents?: { count: number }
  /**
   * Walk21 backend shape: integration-registry health counts.
   * `healthy/degraded/unhealthy/unknown` count integrations;
   * `rails` is the distinct rail count. The older analytics
   * up/down/unknown shape is kept optional for the fallback path.
   * A null field means that source failed — unavailable, not zero.
   */
  railHealth?: {
    up?: number
    down?: number
    unknown?: number | null
    rails?: number | null
    integrations?: number | null
    healthy?: number | null
    degraded?: number | null
    unhealthy?: number | null
    byHealth?: Record<string, number> | null
    byStatus?: Record<string, number> | null
  }
  /** Walk21 headline full-set counts; null = source unavailable. */
  counts?: {
    institutions?: number | null
    institutionsByStatus?: Record<string, number> | null
    kybByStatus?: Record<string, number> | null
    kybPending?: number | null
    directoryPending?: number | null
    directoryKybPending?: number | null
    corridors?: number | null
    corridorsByStatus?: Record<string, number> | null
    network?: number | null
    networkByStatus?: Record<string, number> | null
    rails?: number | null
    reconOpenBreaks?: number | null
  }
}

/**
 * Normalise an overview-shaped body at the API boundary: Go nil
 * pointers/slices/maps serialise as JSON null, and pages guard
 * `undefined` for "unavailable" — a null railHealth crashed the
 * dashboard reading `.up` (2026-12-14). Null fields become undefined,
 * null array rows are dropped.
 */
function normaliseOverview<T extends OverviewData>(data: T | null | undefined): T {
  const rows = <R,>(value: R[] | null | undefined): R[] | undefined =>
    Array.isArray(value) ? value.filter((row) => row !== null && row !== undefined) : undefined
  const obj = <O,>(value: O | null | undefined): O | undefined =>
    value !== null && typeof value === 'object' ? value : undefined
  // Settlement rows carry status `completed`; overview counts have used
  // `confirmed` for the same terminal state (founder walk 2026-12-16:
  // Completed 0 beside a list full of Completed). Merge both keys into
  // `confirmed` (the label Overview renders as Completed) so the card
  // and donut count every completed settlement the backend reported.
  const byStatus = obj(data?.settlementsByStatus)
  const settlementsByStatus =
    byStatus && (byStatus.completed != null || byStatus.confirmed != null)
      ? {
          ...byStatus,
          confirmed: (byStatus.confirmed ?? 0) + (byStatus.completed ?? 0),
          completed: undefined,
        }
      : byStatus
  return {
    ...(data ?? ({} as T)),
    analyticsExecutive: normaliseAnalyticsExecutive(
      (data as OverviewData | null | undefined)?.analyticsExecutive,
    ),
    today: (() => {
      const today = obj(data?.today)
      if (!today) return undefined
      return {
        ...today,
        settledVolumeByCurrency: rows(today.settledVolumeByCurrency) ?? [],
      }
    })(),
    settlementsByStatus,
    valueByRail: rows(data?.valueByRail),
    valueByCorridor: rows(data?.valueByCorridor),
    openBreaks: obj(data?.openBreaks),
    failedEvents: obj(data?.failedEvents),
    railHealth: obj(data?.railHealth),
    counts: obj(data?.counts),
  }
}

export function fetchOverview(): Promise<OverviewData> {
  return get<OverviewData>(ADMIN_ENDPOINTS.overview.path).then(normaliseOverview)
}

/** One day in the analytics executive daily series (E02). */
export type AnalyticsDailyPoint = {
  date: string
  volume: number
  count?: number
  success?: number
  failed?: number
}

/** Typed subset of GET /api/v1/analytics/executive (E02). */
export type AnalyticsExecutive = {
  totalVolume?: number
  dailyVolume?: number
  settlementSuccessRate?: number
  avgLatencyMs?: number
  latencyP50Ms?: number
  latencyP95Ms?: number
  daily?: AnalyticsDailyPoint[]
  settlementsByStatus?: Record<string, number>
  valueByRail?: Array<{ rail: string; currency: string; amountMinor: number }>
  valueByCorridor?: Array<{ corridor: string; currency: string; amountMinor: number }>
  openBreaks?: { count: number; oldestAgeDays: number }
  failedEvents?: { count: number }
  railHealth?: OverviewData['railHealth']
  counts?: OverviewData['counts']
}

/**
 * Normalise an analytics-executive body from either source: the BFF
 * embeds it in /admin/overview (analyticsExecutive, fetched
 * server-to-service) and the direct proxy returns it bare. A null /
 * non-object body is unavailable (undefined), never zeros; numeric
 * fields the backend did not return stay undefined.
 */
export function normaliseAnalyticsExecutive(
  data: AnalyticsExecutive | null | undefined,
): AnalyticsExecutive | undefined {
  if (!data || typeof data !== 'object') return undefined
  // AnalyticsExecutive has no nested analyticsExecutive of its own;
  // drop the overview-level field normaliseOverview adds.
  const overview: OverviewData = normaliseOverview(data)
  delete overview.analyticsExecutive
  // Numeric strings are accepted too: a figure the backend sent as
  // "7000" must not silently become unavailable (or read as zero).
  const num = (value: unknown): number | undefined => {
    if (typeof value === 'number' && Number.isFinite(value)) return value
    if (typeof value === 'string' && value.trim() && Number.isFinite(Number(value))) {
      return Number(value)
    }
    return undefined
  }
  return {
    ...overview,
    dailyVolume: num(data.dailyVolume),
    settlementSuccessRate: num(data.settlementSuccessRate),
    daily: Array.isArray(data.daily)
      ? data.daily.filter((point) => point !== null && typeof point === 'object')
      : undefined,
  }
}

export function fetchAnalyticsExecutive(): Promise<AnalyticsExecutive> {
  return get<AnalyticsExecutive>(ADMIN_ENDPOINTS.analyticsExecutive.path).then(
    (data) => normaliseAnalyticsExecutive(data) ?? {},
  )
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
  return normaliseOverview({
    settlementsByStatus: from(executive, 'settlementsByStatus') ?? from(settlement, 'settlementsByStatus'),
    valueByRail: from(executive, 'valueByRail') ?? from(settlement, 'valueByRail'),
    valueByCorridor: from(executive, 'valueByCorridor') ?? from(settlement, 'valueByCorridor'),
    openBreaks: from(executive, 'openBreaks') ?? from(settlement, 'openBreaks'),
    failedEvents: from(executive, 'failedEvents') ?? from(settlement, 'failedEvents'),
    railHealth: from(executive, 'railHealth') ?? from(settlement, 'railHealth'),
    counts: from(executive, 'counts') ?? from(settlement, 'counts'),
  })
}

/* ------------------------------------------------------------- E04 / E06 */

export type FxBreakdown = {
  quoteId?: string
  rate?: string
  fromCurrency?: string
  toCurrency?: string
  expiresAt?: string
} | null | undefined

export type FeeBreakdown = {
  amountMinor?: number
  currency?: string
  scheduleId?: string
  /** Fee assessment ID when recorded but the amount is unavailable. */
  assessmentId?: string
} | null | undefined

export type SettlementSummary = {
  id: string
  institutionId: string
  /** Empty string when the backend did not report a rail — pages render
   * "Not reported", never a blank cell. */
  rail: string
  /** Empty string when the backend did not report a corridor. */
  corridor: string
  amountMinor: number
  currency: string
  /** Target (buy-leg) currency; absent/equal means same-currency. */
  targetCurrency?: string
  /** Present from the BFF on every row; false+false = internal
   * settlement (no rail dispatch, no corridor). Absent on old data. */
  crossBorder?: boolean
  crossChain?: boolean
  fx?: FxBreakdown
  fees?: FeeBreakdown
  status: string
  idempotencyKey?: string
  createdAt?: string
  updatedAt?: string
  /** Present only when the backend returns them (under these or the
   * alias names normalised below); never synthesised from other fields. */
  submittedAt?: string
  completedAt?: string
  settledAt?: string
  failedAt?: string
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

/**
 * Normalise one settlement row at the API boundary.
 *
 * Founder walk (16 Dec 2026): every live row rendered blank RAIL and
 * CORRIDOR, and detail showed no FX/fee/updated values. The contract
 * fields are `rail`/`corridor`/`fx`/`fees`/`updatedAt`, but the wire
 * may carry the same facts under the alias names used elsewhere in
 * the backend (`railId`, `corridorId`, `amount`, `feeMinor`,
 * `fxRate`, snake_case timestamps, …). Map those aliases here so a
 * present fact is never shown as missing; a fact absent under every
 * name stays empty/undefined so pages render "Not reported" instead
 * of a blank or a fabricated value. Nothing is calculated.
 */
export function normaliseSettlement<T extends SettlementSummary>(row: T): T {
  const raw = row as unknown as Record<string, unknown>
  const text = (...keys: string[]): string | undefined => {
    for (const key of keys) {
      const value = raw[key]
      if (typeof value === 'string' && value.trim()) return value.trim()
      if (typeof value === 'number' && Number.isFinite(value)) return String(value)
    }
    return undefined
  }
  const num = (...keys: string[]): number | undefined => {
    for (const key of keys) {
      const value = raw[key]
      if (typeof value === 'number' && Number.isFinite(value)) return value
    }
    return undefined
  }
  const fxRaw =
    row.fx && typeof row.fx === 'object' ? (row.fx as Record<string, unknown>) : undefined
  const fx: FxBreakdown =
    fxRaw || text('fxRate', 'fxQuoteId', 'quoteId')
      ? {
          quoteId:
            (typeof fxRaw?.quoteId === 'string' ? fxRaw.quoteId : undefined) ??
            text('fxQuoteId', 'quoteId'),
          rate:
            fxRaw?.rate != null ? String(fxRaw.rate) : text('fxRate'),
          fromCurrency:
            (typeof fxRaw?.fromCurrency === 'string' ? fxRaw.fromCurrency : undefined) ??
            text('fxFromCurrency', 'sourceCurrency', 'fromCurrency'),
          toCurrency:
            (typeof fxRaw?.toCurrency === 'string' ? fxRaw.toCurrency : undefined) ??
            text('fxToCurrency', 'destinationCurrency', 'toCurrency'),
          expiresAt:
            (typeof fxRaw?.expiresAt === 'string' ? fxRaw.expiresAt : undefined) ??
            text('fxExpiresAt', 'quoteExpiresAt'),
        }
      : (row.fx ?? undefined)
  const feesRaw =
    row.fees && typeof row.fees === 'object'
      ? (row.fees as Record<string, unknown>)
      : raw.fee && typeof raw.fee === 'object'
        ? (raw.fee as Record<string, unknown>)
        : undefined
  const feeAmount =
    (typeof feesRaw?.amountMinor === 'number' ? feesRaw.amountMinor : undefined) ??
    (typeof feesRaw?.amount === 'number' ? feesRaw.amount : undefined) ??
    num('feeMinor', 'feeAmountMinor', 'feeAmount')
  const fees: FeeBreakdown =
    feesRaw || feeAmount != null
      ? {
          amountMinor: feeAmount,
          currency:
            (typeof feesRaw?.currency === 'string' ? feesRaw.currency : undefined) ??
            text('feeCurrency'),
          scheduleId:
            (typeof feesRaw?.scheduleId === 'string' ? feesRaw.scheduleId : undefined) ??
            text('feeScheduleId', 'scheduleId'),
          assessmentId:
            (typeof feesRaw?.assessmentId === 'string' ? feesRaw.assessmentId : undefined) ??
            text('feeAssessmentId', 'assessmentId'),
        }
      : (row.fees ?? undefined)
  return {
    ...row,
    institutionId: row.institutionId ?? text('institution_id') ?? '',
    rail: text('rail', 'railId', 'paymentRail', 'railName', 'selectedRail') ?? '',
    corridor: text('corridor', 'corridorId', 'corridorCode', 'route') ?? '',
    amountMinor: row.amountMinor ?? num('amount') ?? 0,
    currency: row.currency ?? text('currencyCode') ?? '',
    status: row.status ?? '',
    fx,
    fees,
    idempotencyKey: row.idempotencyKey ?? text('idempotency_key'),
    createdAt: row.createdAt ?? text('created_at'),
    updatedAt: row.updatedAt ?? text('updated_at', 'lastUpdatedAt'),
    submittedAt: row.submittedAt ?? text('submitted_at'),
    completedAt: row.completedAt ?? text('completed_at'),
    settledAt: row.settledAt ?? text('settled_at'),
    failedAt: row.failedAt ?? text('failed_at'),
  }
}

/**
 * Honest absence labels (founder screenshot 16 Dec 2026): a
 * same-currency internal settlement never quotes FX, never
 * dispatches a rail and declares no corridor — that is "none", not
 * "not reported". Only claim "none" when the backend said so
 * (crossBorder/crossChain false, or an equal target currency);
 * unknown stays "not reported".
 */
export function isInternalSettlement(row: SettlementSummary): boolean {
  return row.crossBorder === false && row.crossChain === false
}

export function fxAbsenceLabel(row: SettlementSummary): string {
  if (row.targetCurrency && row.targetCurrency !== row.currency) return 'FX not reported'
  if (row.targetCurrency || isInternalSettlement(row)) return 'No FX — same currency'
  return 'FX not reported'
}

export function feeAbsenceLabel(row: SettlementSummary): string {
  return row.fees?.assessmentId ? 'Fee assessed — amount unavailable' : 'Fee not reported'
}

export async function fetchSettlements(
  filters: SettlementFilters,
  pageParams: PageParams = {},
): Promise<ListPage<SettlementSummary>> {
  const result = await getList<SettlementSummary>(
    ADMIN_ENDPOINTS.settlements.path,
    buildListQuery(pageParams, filters),
  )
  return { ...result, items: result.items.map(normaliseSettlement) }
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
  return get<SettlementDetail>(ADMIN_ENDPOINTS.settlementDetail(id).path).then((detail) => {
    const raw = detail as unknown as Record<string, unknown>
    const text = (...keys: string[]): string | undefined => {
      for (const key of keys) {
        const value = raw[key]
        if (typeof value === 'string' && value.trim()) return value.trim()
      }
      return undefined
    }
    return {
      ...normaliseSettlement(detail),
      // Go nil slices serialise as JSON null; a null timeline means
      // "no per-step detail reported", which the page derives from
      // the overall status instead of rendering 14 blanks.
      timeline: Array.isArray(detail.timeline) ? detail.timeline : undefined,
      journalId: detail.journalId ?? text('journal_id') ?? null,
      railReference: detail.railReference ?? text('rail_reference', 'externalReference') ?? null,
      reconciliationId: detail.reconciliationId ?? text('reconciliation_id') ?? null,
      auditRecordIds: Array.isArray(detail.auditRecordIds) ? detail.auditRecordIds : undefined,
    }
  })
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
}, options: { idempotencyKey?: string; correlationId?: string } = {}): Promise<{ id?: string } & Record<string, unknown>> {
  return post(ADMIN_ENDPOINTS.settlementCreate.path, body, {
    idempotencyKey: options.idempotencyKey,
    correlationId: options.correlationId,
  })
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
  id?: string
  detailRoute?: string | null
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

export function fetchLedgerAccount(id: string): Promise<LedgerAccount> {
  return get<LedgerAccount & { id?: string }>(ADMIN_ENDPOINTS.ledgerAccountDetail(id).path).then(
    (row) => ({ ...row, accountId: row.accountId ?? row.id ?? id }),
  )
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

export type CreateLedgerAccountBody = {
  institutionId: string
  currency: string
  type: string
  /** Minor units. The ledger rejects any non-zero opening balance. */
  initialBalance: number
}

type LedgerAccountCreateResponse = {
  id?: string
  accountId?: string
  institutionId?: string
  currency?: string
  type?: string
  availableMinor?: number | null
  available?: number | null
  balance?: number | null
  status?: string
}

/**
 * Create a ledger account through the gateway proxy route.
 *
 * The shared client sends the server-managed session cookie, the
 * `X-CSRF-Token` header from the XSRF cookie, and the caller's
 * Idempotency-Key. The ledger response names the new account `id`
 * while Admin BFF list rows name it `accountId`; normalise here so
 * page code and readback use one shape.
 */
export function createLedgerAccount(
  body: CreateLedgerAccountBody,
  options: { idempotencyKey: string },
): Promise<LedgerAccount> {
  return post<LedgerAccountCreateResponse>(ADMIN_ENDPOINTS.ledgerAccountCreate.path, body, {
    idempotencyKey: options.idempotencyKey,
  }).then((created) => ({
    accountId: created.accountId ?? created.id ?? '',
    institutionId: created.institutionId ?? body.institutionId,
    currency: created.currency ?? body.currency,
    type: created.type ?? body.type,
    availableMinor: created.availableMinor ?? created.available ?? created.balance ?? null,
    status: created.status,
  }))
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

export type JournalSummary = {
  journalId: string
  lines?: JournalLine[]
  hash?: string | null
  settlementId?: string | null
  reversalOfJournalId?: string | null
  compensatingJournalId?: string | null
  status?: string | null
  currency?: string | null
  /** Totals only when the list row reports them; absent = unavailable, never zero. */
  debitMinor?: number | null
  creditMinor?: number | null
  totalDebitMinor?: number | null
  totalCreditMinor?: number | null
  createdAt?: string
}

type JournalSummaryWire = Omit<JournalSummary, 'journalId' | 'lines'> & {
  journalId?: string
  id?: string
  lines?: JournalLine[] | null
}

/** E16 — journal list. Endpoint exists in the registry; rows are normalised
 * defensively (id/journalId, Go nil lines) and absent totals stay absent. */
export async function fetchJournals(
  pageParams: PageParams = {},
): Promise<ListPage<JournalSummary>> {
  const result = await getList<JournalSummaryWire>(
    ADMIN_ENDPOINTS.journalList.path,
    buildListQuery(pageParams),
  )
  return {
    ...result,
    items: result.items.map((row) => ({
      ...row,
      journalId: row.journalId ?? row.id ?? '',
      lines: row.lines ?? undefined,
    })),
  }
}

export function fetchJournal(id: string): Promise<JournalDetail> {
  // Go nil slices serialise as JSON `null`: a journal with no lines
  // arrives as `lines: null`, and the detail page reads `lines.length`
  // unguarded. Normalise to `[]` here so no caller can crash on it.
  return get<JournalDetail>(ADMIN_ENDPOINTS.journalDetail(id).path).then((journal) => ({
    ...journal,
    lines: journal.lines ?? [],
  }))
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
  /** Dual-control approval that decides this request, when reported.
   * Absent = decide in the Approvals queue; never guess an approval ID. */
  approvalId?: string | null
  /** Amount/account impact, only when the backend reports it. */
  amountMinor?: number | null
  currency?: string | null
  accountId?: string | null
  debitMinor?: number | null
  creditMinor?: number | null
  detailRoute?: string | null
}

export type CorrectionFilters = {
  status?: string
  journalId?: string
}

export function fetchCorrection(id: string): Promise<CorrectionRequest> {
  return get<CorrectionRequest>(ADMIN_ENDPOINTS.ledgerCorrectionDetail(id).path)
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

/* ============================================================ Phase A4 === */

/**
 * Phase A4 domain types + calls (BFF contract §3, rows E22/E22b/E80–E114).
 *
 * Shapes are CONTRACT (W6 backend branch `feat/backend-a3-a4`, 4 Dec 2026).
 * Rows the backend has NOT built (E87, E88, E92, E96, E111, E112) are still
 * typed here so the pages exist and fail honestly (404 "not implemented"
 * → the page's unavailable state), exactly as the A1 pages did for their
 * missing rows. No frontend-computed totals, no FX, no fees; a field the
 * backend did not return stays `undefined` so the page renders
 * "unavailable" instead of a fake zero. No secret is ever returned by any
 * of these endpoints — keys/certificates expose status + expiry only.
 */

/* ------------------------------------------------------- E22 / E22b ----- */

export type ApprovalStatus = 'PENDING' | 'APPROVED' | 'EXECUTED' | 'REJECTED' | 'EXPIRED'

export type ApprovalDecision = {
  by: string
  role: string
  at: string
}

export type ApprovalRecord = {
  approvalId: string
  action: string
  /** Backend PR #321 plain action label; prefer over local casing. */
  actionLabel?: string | null
  targetType: string
  targetId: string
  makerId: string
  approverId?: string | null
  status: ApprovalStatus
  reason: string
  createdAt: string
  decidedAt?: string | null
  expiresAt: string
  requiredSignoffs: number
  requiredSignoffRoles?: string[]
  decisions: ApprovalDecision[]
  executedAt?: string | null
  executeError?: string | null
  /** Filed parameters persisted with the approval (backend `payload`).
   * Treasury fund/transfer approvals carry the D-57 intent here; other
   * actions carry their own shape, so callers parse defensively. */
  payload?: unknown
}

/**
 * Known dual-control actions (contract E22b). An unknown action is a 400 —
 * the backend owns this list; the frontend never invents an action name.
 */
export const APPROVAL_ACTIONS = [
  'kill-switch',
  'kill-switch.release',
  'emergency-suspension',
  'role-change',
  'month-end.close',
  'key.rotate-request',
  'change-request.approve',
  'outbox.replay',
  'settlement.retry',
  'settlement.reverse',
  'settlement.cancel',
  'ledger-correction.approve',
  'rail.pause',
  'rail.resume',
  'corridor.create',
  'corridor.update',
  'corridor.activate',
  'corridor.suspend',
  'integration.create',
  'integration.update',
  'integration.activate',
  'integration.suspend',
  'institution.suspend',
  'institution.reinstate',
  'institution.create',
  'treasury.fund',
  'treasury.transfer',
  'user.invite',
  'user.disable',
  'user.mfa-reset',
  'attestation.create',
] as const

export type ApprovalFilters = {
  status?: string
  action?: string
  targetType?: string
  targetId?: string
  makerId?: string
}

/**
 * Normalise one approval record from the wire. The backend serialises Go
 * nil slices as JSON `null`, so a record with no decisions yet arrives as
 * `decisions: null` — and the Approvals page reads `decisions.length`
 * unguarded, which crashed the whole queue (TypeError) on page load.
 * `requiredSignoffs` is normalised the same way (null -> 0) so the
 * "n / m" cell never renders "null". Every approval fetch/decide/create
 * below funnels through this so no caller can see the null shape.
 */
export function normaliseApproval(record: ApprovalRecord): ApprovalRecord {
  // The backend serialises requiredSignoffs as the list of sign-off
  // roles (e.g. ["admin"]); the console displays a count, so an array
  // becomes its length and null/absent becomes 0.
  const signoffs: unknown = record.requiredSignoffs
  return {
    ...record,
    decisions: record.decisions ?? [],
    requiredSignoffs: Array.isArray(signoffs) ? signoffs.length : ((signoffs as number | null) ?? 0),
    requiredSignoffRoles: Array.isArray(signoffs) ? signoffs.map(String) : record.requiredSignoffRoles,
  }
}

export async function fetchApprovals(
  filters: ApprovalFilters,
  pageParams: PageParams = {},
): Promise<ListPage<ApprovalRecord>> {
  const result = await getList<ApprovalRecord>(
    ADMIN_ENDPOINTS.approvals.path,
    buildListQuery(pageParams, filters),
  )
  return { ...result, items: result.items.map(normaliseApproval) }
}

export function fetchApproval(id: string): Promise<ApprovalRecord> {
  return get<ApprovalRecord>(ADMIN_ENDPOINTS.approvalDetail(id).path).then(normaliseApproval)
}

/**
 * E22b — create a pending approval. Returns 202 with the PENDING record.
 * Nothing executes on this call. `emergency: true` is only valid for
 * `emergency-suspension` and requires `payload.incidentId` (contract).
 */
export function createApproval(
  body: {
    action: string
    targetType: string
    targetId: string
    reason: string
    payload?: Record<string, unknown>
    emergency?: boolean
  },
  options: { idempotencyKey?: string; correlationId?: string } = {},
): Promise<ApprovalRecord> {
  return post<ApprovalRecord>(ADMIN_ENDPOINTS.approvalCreate.path, body, {
    idempotencyKey: options.idempotencyKey,
    correlationId: options.correlationId,
  }).then(normaliseApproval)
}

/**
 * E22 approve / reject. Maker approving their own action → 403. Month-end
 * close needs admin + compliance from two different people; a partial
 * sign-off returns 202 and the record stays PENDING. Approve is one-shot:
 * a second approve is 409. An approval that already expired is 422.
 */
export function decideApproval(
  id: string,
  decision: 'approve' | 'reject',
  reason: string,
  options: { idempotencyKey?: string; correlationId?: string } = {},
): Promise<ApprovalRecord> {
  const path =
    decision === 'approve'
      ? ADMIN_ENDPOINTS.approvalApprove(id).path
      : ADMIN_ENDPOINTS.approvalReject(id).path
  return post<ApprovalRecord>(path, { reason }, {
    idempotencyKey: options.idempotencyKey,
    correlationId: options.correlationId,
  }).then(normaliseApproval)
}

/* ------------------------------------------------------------- E80–E83 --- */

/** The seven Admin roles (roadmap §2.6, D-02). Only these may be granted through Admin in v1. */
export const ADMIN_ROLES = [
  'Super Admin',
  'Operations Admin',
  'Settlement Operator',
  'Treasury Operator',
  'Compliance Officer',
  'Auditor',
  'Read-only',
] as const

export type AdminUser = {
  id: string
  subject?: string
  name?: string
  email?: string
  roles?: string[]
  mfa?: boolean
  mfaAtLogin?: string | null
  lastLoginAt?: string | null
  lastSeenAt?: string | null
  liveSessionCount?: number
  status?: string
  enabled?: boolean
}

/** Backend wire shape: subject is the id, lastLogin/liveSessions. */
export function normaliseUser(row: AdminUser & { lastLogin?: string; liveSessions?: number }): AdminUser {
  return { ...row, id: row.id ?? row.subject ?? '', subject: row.subject ?? row.id,
    lastLoginAt: row.lastLoginAt ?? row.lastLogin ?? null,
    liveSessionCount: row.liveSessionCount ?? row.liveSessions }
}

/**
 * E80 — users derived from LIVE gateway sessions (contract). A user with no
 * live session does not appear; the backend states that in
 * `meta.unavailable`, which the page renders — it is not hidden.
 */
export function fetchUsers(pageParams: PageParams = {}): Promise<ListPage<AdminUser>> {
  return getList<AdminUser>(ADMIN_ENDPOINTS.users.path, buildListQuery(pageParams)).then((r) => ({ ...r, items: r.items.map(normaliseUser) }))
}

export type UserSession = {
  sessionId: string
  subject: string
  roles?: string[]
  mfa?: boolean
  createdAt?: string
  lastSeenAt?: string
  expiresAt?: string
}

export function fetchUserSessions(
  userId: string,
  pageParams: PageParams = {},
): Promise<ListPage<UserSession>> {
  return getList<UserSession>(
    ADMIN_ENDPOINTS.userSessions(userId).path,
    buildListQuery(pageParams),
  )
}

/**
 * E81 — request a role change. Dual control: creates a PENDING approval
 * (E22, action `role-change`, 202). On approval the grant is recorded in
 * the BFF role-grant ledger, ALL of the subject's live sessions are
 * revoked, and — when the Keycloak Admin client is configured
 * (admin-backend-leftovers) — the subject's Keycloak realm roles are
 * set to the approved set, so the change takes effect in the directory
 * of record. Unconfigured, the effect stays ledger-only and says so.
 */
export function requestRoleChange(
  userId: string,
  body: { roles: string[]; reason: string },
  options: { idempotencyKey?: string; correlationId?: string } = {},
): Promise<ApprovalRecord> {
  return post<ApprovalRecord>(ADMIN_ENDPOINTS.userRoles(userId).path, body, {
    idempotencyKey: options.idempotencyKey,
    correlationId: options.correlationId,
  }).then(normaliseApproval)
}

/**
 * Invite a user (admin-backend-leftovers). Dual control
 * (`user.invite`, 202): on approval Keycloak creates the user with
 * set-password + set-up-MFA required actions and emails them. Only
 * read-only may be granted at invite — privileged roles need the
 * compliance screening against the created subject, so they are
 * granted afterwards via requestRoleChange. Filing fails closed
 * 503 (naming the missing KEYCLOAK_ADMIN_* config, no approval
 * filed) until the Keycloak Admin service account is provisioned;
 * the error message carries that detail and must be shown as-is.
 */
export function inviteUser(
  body: { email: string; roles?: string[]; reason: string },
  options: { idempotencyKey?: string } = {},
): Promise<ApprovalRecord> {
  return post<ApprovalRecord>(ADMIN_ENDPOINTS.userInvite.path, body, {
    idempotencyKey: options.idempotencyKey,
  }).then(normaliseApproval)
}

/**
 * Disable an account (dual control `user.disable`, 202): on approval
 * Keycloak sets enabled=false and the subject is logged out
 * everywhere. The maker cannot target themselves. Same 503
 * fail-closed contract as inviteUser.
 */
export function disableUser(
  userId: string,
  body: { reason: string },
  options: { idempotencyKey?: string } = {},
): Promise<ApprovalRecord> {
  return post<ApprovalRecord>(ADMIN_ENDPOINTS.userDisable(userId).path, body, {
    idempotencyKey: options.idempotencyKey,
  }).then(normaliseApproval)
}

/**
 * Reset MFA (dual control `user.mfa-reset`, 202): on approval the
 * subject's OTP credentials are deleted, re-enrolment is required at
 * next login, and live sessions are revoked. The maker cannot target
 * themselves. Same 503 fail-closed contract as inviteUser.
 */
export function resetUserMfa(
  userId: string,
  body: { reason: string },
  options: { idempotencyKey?: string } = {},
): Promise<ApprovalRecord> {
  return post<ApprovalRecord>(ADMIN_ENDPOINTS.userMfaReset(userId).path, body, {
    idempotencyKey: options.idempotencyKey,
  }).then(normaliseApproval)
}

/**
 * E83 — revoke one session. Takes effect on the NEXT gateway call with its
 * cookie, not at the next login. Audited before success; on audit failure
 * the session is restored (fail-closed) and the revocation did not happen.
 */
export function revokeSession(
  userId: string,
  sessionId: string,
  options: { idempotencyKey?: string; correlationId?: string } = {},
): Promise<unknown> {
  return post(ADMIN_ENDPOINTS.sessionRevoke(userId, sessionId).path, {}, {
    idempotencyKey: options.idempotencyKey,
    correlationId: options.correlationId,
  })
}

/* ------------------------------------------------------------------ E87 */

export type RbacMatrixRow = {
  action: string
  roles: Record<string, boolean | string>
}

export type RbacMatrix = {
  roles?: string[]
  actions?: RbacMatrixRow[]
  /** Services/operations the backend matrix does not cover → deny by default (403). */
  uncovered?: string[]
}

/**
 * E87 — the effective RBAC matrix as data. MISSING (B-18/B-27): the page
 * renders the honest unavailable state until the backend builds it. The UI
 * renders the matrix from this endpoint, never from a hard-coded copy.
 */
export function fetchRbacMatrix(): Promise<RbacMatrix> {
  return get<RbacMatrix>(ADMIN_ENDPOINTS.rbacMatrix.path)
}

/* ------------------------------------------------------------- E88 / E90 */

export type AuditRecord = {
  recordId: string
  actorId: string | null
  actorName?: string | null
  actorEmail?: string | null
  actorRole?: string | null
  ipAddress?: string | null
  sessionId?: string | null
  before?: unknown
  after?: unknown
  outcome?: string
  institutionId?: string | null
  action: string
  targetType?: string
  targetId?: string | null
  result: string
  reason?: string | null
  requestId?: string | null
  createdAt: string
}

export type AuditFilters = {
  actorId?: string
  action?: string
  targetType?: string
  targetId?: string
  institutionId?: string
  from?: string
  to?: string
  result?: string
}

/**
 * E88 — append-only audit list. MISSING (B-24) at the time this page was
 * built; the page renders the backend's honest 404 until it lands. Denied
 * (403) attempts appear as denied attempts. No delete, no edit.
 */
export function fetchAudit(
  filters: AuditFilters,
  pageParams: PageParams = {},
): Promise<ListPage<AuditRecord>> {
  return getList<AuditRecord>(ADMIN_ENDPOINTS.audit.path, buildListQuery(pageParams, filters))
}

export type AuditExportFormat = 'csv' | 'regulator'

/**
 * E90 — deterministic audit export (CSV + regulator JSON), backend-generated,
 * sorted timestamp ascending then recordId. The export itself is audited
 * (`admin.audit.exported`). CSV is text, not JSON, so this goes through
 * `fetch` directly with the same gateway rules as the client (HttpOnly
 * session cookie, `X-Request-ID`, `Idempotency-Key` is NOT sent — this is
 * a GET). Returns the blob plus a filename for the download link.
 */
export async function downloadAuditExport(
  format: AuditExportFormat,
  filters: AuditFilters,
): Promise<{ blob: Blob; filename: string }> {
  const query = new URLSearchParams()
  query.set('format', format)
  for (const [key, value] of Object.entries(filters)) {
    if (value !== undefined && value !== '') query.set(key, value)
  }
  const response = await fetch(`${getApiBaseUrl()}${ADMIN_ENDPOINTS.auditExport.path}?${query}`, {
    method: 'GET',
    headers: new Headers({
      Accept: format === 'csv' ? 'text/csv' : 'application/json',
      'X-Request-ID': newRequestId(),
    }),
    credentials: 'include',
  })
  if (!response.ok) {
    const text = await response.text()
    let parsed: unknown = null
    try {
      parsed = JSON.parse(text) as unknown
    } catch {
      parsed = null
    }
    throw errorFromResponse(response.status, parsed, response.headers.get('X-Request-ID'))
  }
  const blob = await response.blob()
  const stamp = new Date().toISOString().slice(0, 10)
  return { blob, filename: `supacore-audit-${stamp}.${format === 'csv' ? 'csv' : 'json'}` }
}

/* ------------------------------------------------------- E92–E95a ------- */

export type AlertItem = {
  id: string
  transitionedIds?: string[]
  transitionedCount?: number
  /** Backend PR #323 grouped alert count. */
  count?: number
  groupCount?: number
  severity?: string
  category?: string
  title?: string
  detail?: string
  source?: string
  relatedEntity?: string
  status?: string
  suppressed?: boolean
  acknowledgedAt?: string | null
  resolvedAt?: string | null
  createdAt?: string
  updatedAt?: string
}

export type AlertFilters = {
  severity?: string
  status?: string
  source?: string
}

/**
 * E92 — alert list fed by the metrics/OTel stack. MISSING (B-25): the page
 * renders the backend's honest 404 until it lands. Each alert links to its
 * settlement/ledger/reconciliation record where the backend returns one.
 */
export function fetchAlerts(
  filters: AlertFilters,
  pageParams: PageParams = {},
): Promise<ListPage<AlertItem>> {
  return getList<AlertItem>(ADMIN_ENDPOINTS.alerts.path, buildListQuery(pageParams, filters))
}

export type IncidentItem = {
  id: string
  title?: string
  status?: string
  owner?: string | null
  assignedBy?: string | null
  assignedAt?: string | null
  note?: string | null
  severity?: string | null
  createdAt?: string
}

export type IncidentFilters = {
  status?: string
  owner?: string
  severity?: string
}

export function fetchIncidents(
  filters: IncidentFilters,
  pageParams: PageParams = {},
): Promise<ListPage<IncidentItem>> {
  return getList<IncidentItem>(ADMIN_ENDPOINTS.incidents.path, buildListQuery(pageParams, filters))
}

/** E93a — create an incident from an alert (201). Proxies NOC; audited. */
export function createIncident(
  body: { title: string; alertId?: string; affectedServices?: string[]; rootCause?: string },
  options: { idempotencyKey?: string; correlationId?: string } = {},
): Promise<IncidentItem> {
  return post<IncidentItem>(ADMIN_ENDPOINTS.incidentCreate.path, body, {
    idempotencyKey: options.idempotencyKey,
    correlationId: options.correlationId,
  })
}

/** E94 — assign an incident owner (+ optional note). Audited; fail-closed rollback on audit failure. */
export function assignIncident(
  id: string,
  body: { ownerId: string; note?: string },
  options: { idempotencyKey?: string; correlationId?: string } = {},
): Promise<IncidentItem> {
  return post<IncidentItem>(ADMIN_ENDPOINTS.incidentAssign(id).path, body, {
    idempotencyKey: options.idempotencyKey,
    correlationId: options.correlationId,
  })
}

export type NotificationLogItem = {
  id: string
  institutionId?: string | null
  /** Enriched by the BFF from the institution registry; null when unresolved. */
  institutionName?: string | null
  category?: string | null
  /** The lifecycle/system event that produced this send, verbatim. */
  eventType?: string | null
  channel?: string | null
  status?: string | null
  severity?: string | null
  recipient?: string | null
  to?: string | null
  subject?: string | null
  createdAt?: string | null
  sentAt?: string | null
  queuedAt?: string | null
  updatedAt?: string | null
}

export type NotificationFilters = {
  institutionId?: string
  category?: string
  channel?: string
  status?: string
}

/** E95a — notification send log (read-only). Who was paged, by what channel, with what severity. */
export function fetchNotifications(
  filters: NotificationFilters,
  pageParams: PageParams = {},
): Promise<ListPage<NotificationLogItem>> {
  return getList<NotificationLogItem>(
    ADMIN_ENDPOINTS.notifications.path,
    buildListQuery(pageParams, filters),
  )
}

/* ------------------------------------------------------------------ E96 */

export type HealthService = {
  /** Backend field is `name` (the service identifier). */
  name: string
  status: string
  httpStatus?: number
  checkedAt?: string | null
  /** Last successful dependency-checked `/ready` — a down service shows this, never "unknown" without a timestamp. */
  lastSuccessfulCheckAt?: string | null
  deploymentLabel?: string
}

export type HealthData = {
  services?: HealthService[]
  gateway?: { status?: string; service?: string; checkedAt?: string | null }
  notes?: string[]
}

/**
 * E96 — per-service health/readiness from dependency-checked `/ready`,
 * gateway status, outbox dead-letters, Kafka/event failures, webhook
 * delivery failures. MISSING (B-30/B-36): the page renders the backend's
 * honest 404 until it lands. Admin health uses `/ready`, never `/health`
 * alone.
 */
export function fetchHealth(): Promise<HealthData> {
  return get<HealthData>(ADMIN_ENDPOINTS.health.path)
}

/* ------------------------------------------------------- E100–E102 ------ */

export type ReportDay = {
  date: string
  volume?: number
  count?: number
  success?: number
  failed?: number
  completedCount?: number
  failedCount?: number
  /** Per-day currency split when the backend sends it (additive). */
  volumeByCurrency?: Record<string, number> | null
  currency?: string
}

export type PeriodReport = {
  period?: string
  from?: string
  to?: string
  institutionId?: string | null
  figures?: {
    totalVolume?: number
    currency?: string
    volumeByCurrency?: Record<string, number> | null
    days?: number
    settlements?: number
    succeeded?: number
    failed?: number
    other?: number
    daily?: ReportDay[] | null
    [key: string]: unknown
  } | null
  /** Where the figures came from — named by the backend, never invented. */
  figureSource?: string
  ledgerReconciliation?: Record<string, unknown> | null
  reconciliation?: Record<string, unknown> | null
  treasuryReports?: unknown
  monthEndClose?: MonthEndClose | null
  /** meta.unavailable from the envelope — mismatch/unverified notes. */
  unavailable?: string[]
  warnings?: string[]
}

export type ReportFilters = {
  period?: string
  from?: string
  to?: string
  institutionId?: string
}

/**
 * E100 — period reports, backend-computed figures only. A source that
 * cannot be read is null + `meta.unavailable` — figures are never invented
 * from a missing source. The treasury leg needs `institutionId`.
 */
export function fetchReport(filters: ReportFilters): Promise<PeriodReport> {
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(filters)) {
    if (value !== undefined && value !== '') query.set(key, value)
  }
  const suffix = query.toString()
  return requestEnvelope<PeriodReport>(
    `${ADMIN_ENDPOINTS.reports.path}${suffix ? `?${suffix}` : ''}`,
    'GET',
  ).then((env) => {
    // Backend PR #323: render only one warning source —
    // data.warnings wins, meta.unavailable is the fallback.
    const warnings =
      env.data?.warnings && env.data.warnings.length > 0
        ? env.data.warnings
        : (env.meta?.warnings ?? env.meta?.unavailable ?? [])
    return { ...env.data, warnings, unavailable: warnings }
  })
}

export type MonthEndClose = {
  period: string
  figures?: Record<string, number | string | null>
  figureSources?: Record<string, string>
  reconciliationSignoff?: string
  signOffState?: Record<string, { by?: string; at?: string }>
  signatoryDetails?: Array<{ by: string; role: string; at: string }>
  signatories?: Array<{ by: string; role: string; at: string } | string>
  approvalId?: string | null
  closedAt?: string
}

/** E102 — one closed period, or the list of closed periods (newest first). */
export function fetchMonthEnd(period: string): Promise<MonthEndClose> {
  return get<MonthEndClose>(ADMIN_ENDPOINTS.monthEnd(period).path)
}

export function fetchMonthEndList(pageParams: PageParams = {}): Promise<ListPage<MonthEndClose>> {
  return getList<MonthEndClose>(ADMIN_ENDPOINTS.monthEndList.path, buildListQuery(pageParams))
}

/**
 * E101 — month-end close. Dual control + compliance sign-off: creates a
 * PENDING approval (E22, action `month-end.close`, 202). Sign-off needs
 * founder/CTO (admin) + Compliance Officer — two distinct sign-offs, one
 * user fills only one slot. Figures are caller-supplied (prepared by
 * finance) or computed from the analytics daily series + reconciliation
 * summary for the period (sources named in the record). Correction-after-
 * close reopen is a documented trailing hook — NOT implemented.
 */
export function requestMonthEndClose(
  body: { period: string; figures?: Record<string, number | string | null> },
  options: { idempotencyKey?: string; correlationId?: string } = {},
): Promise<ApprovalRecord> {
  return post<ApprovalRecord>(ADMIN_ENDPOINTS.monthEndClose.path, body, {
    idempotencyKey: options.idempotencyKey,
    correlationId: options.correlationId,
  })
}

/* ------------------------------------------------------- E103–E105 ------ */

export type PauseState = {
  globalPause?: {
    active: boolean
    reason?: string | null
    incidentId?: string | null
    makerId?: string | null
    approverId?: string | null
    approvalId?: string | null
    activatedAt?: string | null
    releasedAt?: string | null
    emergency?: boolean
    emergencyExpiresAt?: string | null
    /** `not-enforced` today: no engine mechanism stops in-flight processing (contract E104). */
    inFlightSuspension?: string | null
    inFlightSuspensionNote?: string | null
  }
  /** Contract E104 blast radius text: what the pause stops and does NOT stop. */
  blastRadius?: { stops?: string[]; doesNotStop?: string[] }
  /** Backend sends an object, not a list — treating it as a list crashed Config. */
  whoCanAct?: { killSwitch?: string; release?: string; emergency?: string } | string[]
  enginePause?: {
    verified?: boolean
    active?: boolean
    reason?: string
    approvalId?: string
    makerId?: string
    approverId?: string
    activatedAt?: string
    error?: string
  }
  history?: Array<{
    action: string
    actor?: string
    actorId?: string
    approver?: string
    reason?: string | null
    at?: string
    approvalId?: string | null
  }>
}

/** E103 — what can be paused/killed, who can do it, what it affects, pause history. */
export function fetchPauseState(): Promise<PauseState> {
  return get<PauseState>(ADMIN_ENDPOINTS.pauseState.path)
}

/**
 * E104 — kill-switch. Founder/CTO only, dual control: creates a PENDING
 * approval (202); on approval the global pause activates. While ACTIVE the
 * gateway rejects `POST /api/v1/settlements` (+ `/securities`) with 503.
 * Emergency (`emergency: true`, break-glass 1-hour maximum) requires an
 * incident reference and records `inFlightSuspension: "not-enforced"`.
 * Break-glass cannot bypass ledger invariants.
 */
export function requestKillSwitch(
  body: { reason: string; incidentId?: string; emergency?: boolean },
  options: { idempotencyKey?: string; correlationId?: string } = {},
): Promise<ApprovalRecord> {
  return post<ApprovalRecord>(ADMIN_ENDPOINTS.killSwitch.path, body, {
    idempotencyKey: options.idempotencyKey,
    correlationId: options.correlationId,
  })
}

/** E105 — kill-switch release. Founder/CTO only, dual control, 202. A release while not active is 409. */
export function requestKillSwitchRelease(
  body: { reason: string },
  options: { idempotencyKey?: string; correlationId?: string } = {},
): Promise<ApprovalRecord> {
  return post<ApprovalRecord>(ADMIN_ENDPOINTS.killSwitchRelease.path, body, {
    idempotencyKey: options.idempotencyKey,
    correlationId: options.correlationId,
  })
}

/* ------------------------------------------------------- E107 / E108 ---- */

export type SecurityKeyItem = {
  id: string
  kind?: string
  name?: string
  /** Owner name, or null when the backend could not name the owner
   * (then ownerId carries the reference — never drop it). */
  owner?: string | null
  ownerName?: string | null
  ownerId?: string | null
  fingerprint?: string
  algorithm?: string
  source?: string
  createdAt?: string | null
  notBefore?: string | null
  status?: string
  /** Severity (N-04): 30 days warning, 14 days escalation, 7 days critical; expired → `expired`; revoked → `revoked`. */
  severity?: string | null
  expiresAt?: string | null
  lastRotatedAt?: string | null
  rotationState?: string | null
  rotationStateLabel?: string | null
  /** Rotated indicator when the backend reports it directly. */
  rotated?: boolean | null
  rotationDue?: boolean | null
}

export type SecurityKeyFilters = {
  status?: string
  severity?: string
  kind?: string
}

/**
 * E107 — cert/key status + expiry + rotation state. Sources: federation
 * trust anchors (NotAfter + ACTIVE/REVOKED) + webhook subscription secret
 * health. mTLS, MLE and OAuth legs are null + `meta.unavailable` — no
 * backend source exists for them. Private keys are NEVER exposed: the
 * certificate PEM is stripped before responding; no secret is ever returned.
 */
export function fetchSecurityKeys(
  filters: SecurityKeyFilters,
  pageParams: PageParams = {},
): Promise<ListPage<SecurityKeyItem>> {
  return getList<SecurityKeyItem & { keyId?: string; subject?: string }>(
    ADMIN_ENDPOINTS.securityKeys.path,
    buildListQuery(pageParams, filters),
  ).then((r) => ({ ...r, items: r.items.map((k) => ({ ...k, id: k.id ?? k.keyId ?? '', name: k.name ?? k.subject })) }))
}

/**
 * E108 — key rotate-request. Dual control: creates a PENDING approval
 * (E22, action `key.rotate-request`, 202); on approval the rotation
 * request is recorded. A rotation *request* — the rotation itself is a
 * backend/Vault operation; this endpoint never rotates a key.
 */
export function requestKeyRotation(
  id: string,
  body: { reason: string },
  options: { idempotencyKey?: string; correlationId?: string } = {},
): Promise<ApprovalRecord> {
  return post<ApprovalRecord>(ADMIN_ENDPOINTS.keyRotate(id).path, body, {
    idempotencyKey: options.idempotencyKey,
    correlationId: options.correlationId,
  })
}

/* -------------------------------------------------- E111 / E111b / E112 - */

export type OutboxItem = {
  id: string
  eventId?: string
  eventType?: string
  aggregateId?: string
  settlementId?: string | null
  status?: string
  attempts?: number
  lastError?: string
  createdAt?: string
  deadLetteredAt?: string | null
}

/**
 * E111 — BFF view of the dead-letter outbox with linked settlement/journal
 * and the replay audit record. MISSING (B-30): the page renders the
 * backend's honest 404 until it lands. A dead-letter is an event that
 * never reached reconciliation — a money risk, not a log line.
 */
export function fetchOutbox(pageParams: PageParams = {}): Promise<ListPage<OutboxItem>> {
  return getList<OutboxItem>(ADMIN_ENDPOINTS.eventsOutbox.path, buildListQuery(pageParams))
}

/**
 * E111b — replay one outbox dead-letter. Dual control: creates a PENDING
 * approval (E22, action `outbox.replay`, 202). On approval the effect
 * calls ledger-engine replay. Approve is one-shot, so a replay can never
 * double-execute from one approval. An effect failure leaves the approval
 * APPROVED with `executeError` recorded.
 */
export function requestOutboxReplay(
  id: string,
  body: { reason: string },
  options: { idempotencyKey?: string; correlationId?: string } = {},
): Promise<ApprovalRecord> {
  return post<ApprovalRecord>(ADMIN_ENDPOINTS.outboxReplay(id).path, body, {
    idempotencyKey: options.idempotencyKey,
    correlationId: options.correlationId,
  })
}

export type WebhookDelivery = {
  id: string
  subscriptionId?: string
  eventId?: string
  eventType?: string
  status?: string
  responseCode?: number
  attemptCount?: number
  nextRetryAt?: string | null
  errorMessage?: string
  createdAt?: string
}

/**
 * E112 — webhook delivery failures as system health. MISSING (B-30): no
 * list-subscriptions and no delivery-log GET exist in
 * webhook-delivery-service. Webhook *management* is Developer Portal, not
 * Admin — Admin sees delivery *failures* only, never manages subscriptions.
 */
export function fetchWebhookDeliveries(
  pageParams: PageParams = {},
): Promise<ListPage<WebhookDelivery>> {
  return getList<WebhookDelivery>(
    ADMIN_ENDPOINTS.webhookDeliveries.path,
    buildListQuery(pageParams),
  )
}

/* ----------------------------------------------------------------- E114 */

export type KafkaLagPartition = {
  group?: string
  topic?: string
  partition?: number
  lagMessages?: number | null
  unknown?: boolean
}

export type MessagingState = {
  adapters?: Array<Record<string, unknown>> | null
  adapterHealth?: unknown
  federationDelivery?: Record<string, unknown> | null
  /**
   * Messages waiting per consumer group/topic/partition (Prometheus
   * gauges). Null when Prometheus cannot be read — never a fake zero.
   */
  kafkaLag?: {
    partitions?: KafkaLagPartition[] | null
    totals?: {
      lagMessages?: number | null
      unknownPartitions?: number
      pollFailures?: number
    }
  } | null
}

/**
 * E114 — messaging-gateway state: adapters list + health + the federation
 * exchange-delivery status (the one real delivery-lag signal that exists).
 */
export function fetchEventsMessaging(): Promise<MessagingState> {
  return get<MessagingState>(ADMIN_ENDPOINTS.eventsMessaging.path)
}

/* ---------------------------------------------------------- Wave 5 ----- */

/**
 * E09 retry / E11 reverse — dual-control filing. Returns 202 with the
 * PENDING approval; nothing executes until a second, different admin
 * approves in the approvals queue. Retry is FAILED-only, reverse
 * COMPLETED-only, and the rail must declare support (422 otherwise).
 */
export function requestSettlementRetry(
  id: string,
  reason: string,
  options: { idempotencyKey?: string; correlationId?: string } = {},
): Promise<ApprovalRecord> {
  return post<ApprovalRecord>(
    ADMIN_ENDPOINTS.settlementRetry(id).path,
    { reason },
    { idempotencyKey: options.idempotencyKey, correlationId: options.correlationId },
  ).then(normaliseApproval)
}

export function requestSettlementReverse(
  id: string,
  reason: string,
  options: { idempotencyKey?: string; correlationId?: string } = {},
): Promise<ApprovalRecord> {
  return post<ApprovalRecord>(
    ADMIN_ENDPOINTS.settlementReverse(id).path,
    { reason },
    { idempotencyKey: options.idempotencyKey, correlationId: options.correlationId },
  ).then(normaliseApproval)
}

/** Alert acknowledge / resolve (NOC lifecycle, admin/operator). */
export function acknowledgeAlert(
  id: string,
  options: { idempotencyKey?: string } = {},
): Promise<AlertItem> {
  return post<AlertItem>(ADMIN_ENDPOINTS.alertAck(id).path, {}, {
    idempotencyKey: options.idempotencyKey,
  })
}

export function resolveAlert(
  id: string,
  options: { idempotencyKey?: string } = {},
): Promise<AlertItem> {
  return post<AlertItem>(ADMIN_ENDPOINTS.alertResolve(id).path, {}, {
    idempotencyKey: options.idempotencyKey,
  })
}

export type ManualNotificationInput = {
  institutionId: string
  /** operational | institutional only — system categories cannot be fabricated. */
  category: string
  channel: string
  to: string
  subject: string
  body: string
  /** Required audit reason, recorded by the backend. */
  reason: string
}

export type ManualNotificationResult = {
  notification?: NotificationLogItem
  origin?: string
  actor?: string
  reason?: string
  /** True when this exact send already happened under the same key. */
  replayed?: boolean
}

/**
 * Manual notification send — the only human send path (admin/operator).
 * The backend validates the recipient, records the reason, tracks
 * delivery and dedupes on the Idempotency-Key.
 */
export function sendManualNotification(
  body: ManualNotificationInput,
  options: { idempotencyKey?: string } = {},
): Promise<ManualNotificationResult> {
  return post<ManualNotificationResult>(ADMIN_ENDPOINTS.notificationManualSend.path, body, {
    idempotencyKey: options.idempotencyKey,
  })
}

/** Manual redelivery of one logged notification (admin/operator). */
export function retryNotification(
  id: string,
  options: { idempotencyKey?: string } = {},
): Promise<NotificationLogItem> {
  return post<NotificationLogItem>(ADMIN_ENDPOINTS.notificationRetry(id).path, {}, {
    idempotencyKey: options.idempotencyKey,
  })
}

export type UserSettings = {
  theme: 'light' | 'dark' | 'system'
  density: 'comfortable' | 'compact'
  landingSection: string
  defaultPageSize: number
  /** False until the user has saved once (defaults are shown). */
  persisted: boolean
  updatedAt?: string
}

/** Persisted per-user settings (Wave 0 backend, migration 000006). */
export function fetchSettings(): Promise<UserSettings> {
  return get<UserSettings>(ADMIN_ENDPOINTS.settings.path)
}

export function saveSettings(
  body: Partial<Pick<UserSettings, 'theme' | 'density' | 'landingSection' | 'defaultPageSize'>>,
  options: { idempotencyKey?: string } = {},
): Promise<UserSettings> {
  return put<UserSettings>(ADMIN_ENDPOINTS.settings.path, body, {
    idempotencyKey: options.idempotencyKey,
  })
}

/**
 * The signed-in user's profile — a separate flat resource at
 * GET/PUT /settings/profile. First/last name are the editable
 * fields; email is reported by the backend and is not sent back.
 * It is never nested inside the /settings preferences payload.
 *
 * `editable: false` is a real backend state, not a load failure:
 * when Keycloak Admin is not configured (or the directory read
 * fails) the BFF returns the sign-in claims labelled
 * `source: "sign-in claims"` with `editable: false` and an empty
 * `editableFields`, and PUT would fail closed. The console must
 * render that profile read-only instead of offering a save that
 * cannot succeed.
 */
export type UserProfile = {
  subject?: string | null
  firstName?: string | null
  lastName?: string | null
  name?: string | null
  email?: string | null
  emailVerified?: boolean | null
  displayName?: string | null
  username?: string | null
  enabled?: boolean | null
  /** "keycloak" for a directory read, "sign-in claims" for the read-only fallback. */
  source?: string | null
  editable?: boolean
  editableFields?: string[]
  updatedAt?: string | null
}

export function fetchSettingsProfile(): Promise<UserProfile> {
  return get<UserProfile>(ADMIN_ENDPOINTS.settingsProfile.path)
}

export function saveSettingsProfile(
  body: { firstName: string; lastName: string },
  options: { idempotencyKey?: string } = {},
): Promise<UserProfile> {
  return put<UserProfile>(ADMIN_ENDPOINTS.settingsProfile.path, body, {
    idempotencyKey: options.idempotencyKey,
  })
}

/** Ask the backend to email a password reset link. No password input. */
export function requestPasswordEmailLink(
  options: { idempotencyKey?: string } = {},
): Promise<{ message?: string; email?: string }> {
  return post(ADMIN_ENDPOINTS.settingsPassword.path, {}, {
    idempotencyKey: options.idempotencyKey,
  })
}
