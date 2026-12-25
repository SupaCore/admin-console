/**
 * Phase A2+A3 domain types + calls (BFF contract Rev S1/B03, rows E23–E31,
 * E33–E36, E45–E48, E50–E51, E55, E57–E61, E64–E68, E72, E75–E77,
 * E115–E116, E121–E122, E124–E127, E131).
 *
 * Every shape below is CONTRACT. Some BFF rows are still MISSING in
 * backend main (W5's E23/E24/E29/E31/E39/E45/E50/E55/E115/E116/E121/
 * E122/E124–E127/E131; W6 built E64–E68 on `feat/backend-a3-a4`, not
 * yet folded) — page code calls them anyway (same as the A1 pages did
 * for E04/E06/E13) and renders the honest loading / empty / error /
 * 403 / 404 / service-unavailable states when the backend answers
 * 404/503. Nothing is mocked, nothing is faked.
 *
 * Money is minor-unit integers; timestamps are UTC RFC 3339. A field the
 * backend did not return stays `undefined` so the page renders
 * "unavailable" instead of a fake zero.
 */
import { ADMIN_ENDPOINTS } from './endpoints'
import { get, getArray, getList, post, patch, requestEnvelope } from './client'
import { buildListQuery } from './pagination'
import type { ListPage, PageParams } from './types'
import { normaliseApproval, type ApprovalRecord } from './admin'

/* ------------------------------------------------------------------ A7 */

export type GoLiveGate = 'not-started' | 'sandbox' | 'uat' | 'go-live-gated' | 'live'
export type RailHealth = 'up' | 'down' | 'unknown'
export type GetStatusKind = 'live' | 'stored-only' | 'unreachable'

export type RailCorridorStatus = {
  corridor: string
  environment: 'sandbox' | 'testnet'
  health: RailHealth
  getStatus: GetStatusKind
  lastPollAt?: string | null
  credential: { present: true } | { present: false; missingCredentialName: string }
  /** A rail that has not passed its go-live gate must never show as "live". */
  goLiveGate: GoLiveGate
  gateBlockingReason?: string | null
}

export type RailStatus = {
  rail: string
  corridors: RailCorridorStatus[]
}

/**
 * Normalise one corridor from the wire. A corridor with no credential
 * arrives as `credential: null` (Go nil pointer); the pages read
 * `credential.present` unguarded. Null becomes an explicit "missing"
 * credential so the page renders "missing: unknown" instead of crashing.
 */
function normaliseCorridor(corridor: RailCorridorStatus): RailCorridorStatus {
  return {
    ...corridor,
    credential: corridor.credential ?? { present: false, missingCredentialName: 'unknown' },
  }
}

/**
 * Normalise one rail from the wire. Go nil slices serialise as JSON
 * `null`, so a rail with no corridors arrives as `corridors: null` —
 * read unguarded as `corridors.map` on `/rails` and `/rails/:rail`,
 * the same crash class as the Approvals `decisions: null` crash.
 */
function normaliseRail(rail: RailStatus): RailStatus {
  return {
    ...rail,
    corridors: (rail.corridors ?? []).map(normaliseCorridor),
  }
}

function normaliseRailDetail(detail: RailDetail): RailDetail {
  return {
    ...normaliseRail(detail),
    pauseHistory: detail.pauseHistory ?? [],
    inFlightSettlements: detail.inFlightSettlements ?? [],
  }
}

export function fetchRails(): Promise<RailStatus[]> {
  return fetchRailsPage().then((result) => result.items)
}

/** Rails list with its envelope: meta.summary carries full-set
 * rail counts (total, byHealth, byStatus, byGate). */
export function fetchRailsPage(): Promise<ListPage<RailStatus>> {
  return getList<RailStatus>(
    ADMIN_ENDPOINTS.rails.path,
    buildListQuery({ page: 1, pageSize: 100 }),
  ).then((result) => ({ ...result, items: result.items.map(normaliseRail) }))
}

export type PauseHistoryEntry = {
  action: 'pause' | 'resume'
  actorId?: string
  reason?: string
  createdAt?: string
}

export type InFlightSettlement = {
  id: string
  status?: string
  amountMinor?: number | null
  currency?: string
}

export type RailDetail = RailStatus & {
  pauseHistory?: PauseHistoryEntry[]
  inFlightSettlements?: InFlightSettlement[]
  paused?: boolean
  pausedBy?: string | null
  pausedAt?: string | null
  pauseReason?: string | null
}

export function fetchRailDetail(rail: string): Promise<RailDetail> {
  return get<RailDetail>(ADMIN_ENDPOINTS.railDetail(rail).path).then(normaliseRailDetail)
}

/* ------------------------------------------------------------------ A8 */

/* Fold: the E22 dual-control record is the canonical `ApprovalRecord` in
 * `./admin` (B-23 shape: requiredSignoffs + decisions). The A2 pause /
 * resume calls below return that same record — no second copy here. */

/**
 * E25/E26/E27 — pause / resume is a REQUEST in A2. Until the backend
 * pause enforcement lands (B-15), the UI must show "pause requested —
 * awaiting backend", never "paused". The call writes an audit record
 * (contract §2.5) and creates the pending approval (E22).
 */
export function requestRailPause(
  rail: string,
  reason: string,
  options: { idempotencyKey?: string; correlationId?: string } = {},
): Promise<ApprovalRecord> {
  return post<ApprovalRecord>(
    ADMIN_ENDPOINTS.railPause(rail).path,
    { reason },
    { idempotencyKey: options.idempotencyKey, correlationId: options.correlationId },
  )
}

export function requestRailResume(
  rail: string,
  reason: string,
  options: { idempotencyKey?: string; correlationId?: string } = {},
): Promise<ApprovalRecord> {
  return post<ApprovalRecord>(
    ADMIN_ENDPOINTS.railResume(rail).path,
    { reason },
    { idempotencyKey: options.idempotencyKey, correlationId: options.correlationId },
  )
}

export function requestCorridorPause(
  corridor: string,
  reason: string,
  options: { idempotencyKey?: string; correlationId?: string } = {},
): Promise<ApprovalRecord> {
  return post<ApprovalRecord>(
    ADMIN_ENDPOINTS.corridorPause(corridor).path,
    { reason },
    { idempotencyKey: options.idempotencyKey, correlationId: options.correlationId },
  )
}

export function requestCorridorResume(
  corridor: string,
  reason: string,
  options: { idempotencyKey?: string; correlationId?: string } = {},
): Promise<ApprovalRecord> {
  return post<ApprovalRecord>(
    ADMIN_ENDPOINTS.corridorResume(corridor).path,
    { reason },
    { idempotencyKey: options.idempotencyKey, correlationId: options.correlationId },
  )
}

/* ------------------------------------------------------------------ A9 */

export type BreakSide = {
  amountMinor?: number | null
  currency?: string
  reference?: string
  /** Any other backend-returned comparison field, rendered generically. */
  [key: string]: unknown
}

export type ReconciliationBreak = {
  breakId: string
  settlementId?: string
  railReference?: string
  batchId?: string
  varianceMinor?: number | null
  currency?: string
  ageDays?: number
  status: 'open' | 'explained' | 'resolved'
  railSide?: BreakSide | null
  ledgerSide?: BreakSide | null
  // Alternate wire names seen on list rows; normalised into the
  // canonical fields above by normaliseBreak, never rendered raw.
  settlementReference?: string
  railRef?: string
  batchReference?: string
  currencyCode?: string
  asset?: string
}

/**
 * Join a break's identifying fields from wherever the wire put them.
 * Live list rows have arrived with the currency only on a comparison
 * side (chart read "Unknown" while the variance was NGN) and with
 * settlement/rail/batch under alternate names or on a side. A field
 * that is genuinely absent stays undefined so pages say
 * "Not reported" instead of inventing a value.
 */
function normaliseBreak<T extends ReconciliationBreak>(row: T): T {
  const text = (value: unknown): string | undefined =>
    typeof value === 'string' && value.trim() ? value.trim() : undefined
  const railSide = row.railSide ?? undefined
  const ledgerSide = row.ledgerSide ?? undefined
  return {
    ...row,
    currency:
      text(row.currency) ?? text(row.currencyCode) ?? text(row.asset) ??
      text(railSide?.currency) ?? text(ledgerSide?.currency) ??
      text(railSide?.currencyCode) ?? text(ledgerSide?.currencyCode),
    settlementId:
      text(row.settlementId) ?? text(row.settlementReference) ??
      text(ledgerSide?.settlementId) ?? text(ledgerSide?.settlementReference),
    railReference:
      text(row.railReference) ?? text(row.railRef) ??
      text(railSide?.railReference) ?? text(railSide?.reference),
    batchId:
      text(row.batchId) ?? text(row.batchReference) ??
      text(railSide?.batchId) ?? text(ledgerSide?.batchId) ??
      text(railSide?.batchReference) ?? text(ledgerSide?.batchReference),
  }
}

export type BreakFilters = {
  /** Required live: breaks are per institution; omitting it errors. */
  institutionId?: string
  status?: string
  rail?: string
  batchId?: string
  settlementId?: string
}

export function fetchBreaks(
  filters: BreakFilters,
  pageParams: PageParams = {},
): Promise<ListPage<ReconciliationBreak>> {
  return getList<ReconciliationBreak>(
    ADMIN_ENDPOINTS.reconciliationBreaks.path,
    buildListQuery(pageParams, filters),
  ).then((page) => ({ ...page, items: page.items.map(normaliseBreak) }))
}

export type ReconciliationBreakDetail = ReconciliationBreak & {
  railReportLines?: Array<Record<string, unknown>>
  ledgerLines?: Array<Record<string, unknown>>
  auditRecordIds?: string[]
}

export function fetchBreakDetail(id: string): Promise<ReconciliationBreakDetail> {
  return get<ReconciliationBreakDetail>(ADMIN_ENDPOINTS.reconciliationBreakDetail(id).path).then(normaliseBreak)
}

/** E30 — resolve a variance (BFF). Writes an audit record. */
export function resolveBreak(
  id: string,
  body: { resolution: string; note?: string },
  options: { idempotencyKey?: string; correlationId?: string } = {},
): Promise<unknown> {
  return post(ADMIN_ENDPOINTS.varianceResolve(id).path, body, {
    idempotencyKey: options.idempotencyKey,
    correlationId: options.correlationId,
  })
}

/* ----------------------------------------------------------------- A10 */

export type ReconciliationRun = {
  id: string
  runId?: string
  institutionId?: string
  type?: string
  ledgerBalance?: number
  externalBalance?: number
  variance?: number
  /** Denomination of the balances, when the run record states one. */
  currency?: string
  currencyCode?: string
  asset?: string
  status?: string
  rail?: string | null
  batchId?: string | null
  breaksFound?: number | null
  breaksResolved?: number | null
  startedAt?: string
  completedAt?: string | null
}

export type RunFilters = {
  status?: string
  institutionId?: string
}

export function fetchReconciliationRuns(
  filters: RunFilters,
  pageParams: PageParams = {},
): Promise<ListPage<ReconciliationRun>> {
  return getList<ReconciliationRun>(
    ADMIN_ENDPOINTS.reconciliationRuns.path,
    buildListQuery(pageParams, filters),
  ).then((page) => ({
    ...page,
    items: page.items.map((row) => ({
      ...row,
      currency: row.currency?.trim() || row.currencyCode?.trim() || row.asset?.trim() || undefined,
    })),
  }))
}

/** E36 — network summary (BFF). Shape CONTRACT. */
/** Real engine shape (cross_institution.go NetworkSummary) — no invented fields. */
export type ReconNetworkSummary = {
  totalCrossRuns?: number
  matchedRuns?: number
  varianceRuns?: number
  totalComparisons?: number
  matched?: number
  mismatched?: number
  missingFromA?: number
  missingFromB?: number
  openVariances?: number
  [key: string]: unknown
}

export function fetchReconNetworkSummary(): Promise<ReconNetworkSummary> {
  return get<ReconNetworkSummary>(ADMIN_ENDPOINTS.reconNetworkSummary.path)
}

/** E33 — start a reconciliation run (BFF). Reads Idempotency-Key. */
export function startReconciliationRun(
  body: Record<string, unknown>,
  options: { idempotencyKey?: string; correlationId?: string } = {},
): Promise<unknown> {
  return post(ADMIN_ENDPOINTS.reconRunStart.path, body, {
    idempotencyKey: options.idempotencyKey,
    correlationId: options.correlationId,
  })
}

/**
 * E34 — fetch a real rail report and compare it (BFF). The
 * backend must not accept caller-supplied balances as the comparison
 * (B-14): this call sends only the rail identifier, never balances.
 */
export function fetchRailReport(
  rail: string,
  options: { idempotencyKey?: string; correlationId?: string } = {},
): Promise<unknown> {
  return post(
    ADMIN_ENDPOINTS.railReportFetch.path,
    { rail },
    { idempotencyKey: options.idempotencyKey, correlationId: options.correlationId },
  )
}

/* ----------------------------------------------------------------- A11 */

export type TreasuryPosition = {
  accountId?: string
  institutionId?: string
  /** BFF-joined institution name; null when unresolved, never the raw id. */
  institutionName?: string | null
  accountType?: string
  currency: string
  availableMinor?: number | null
  creditLineMinor?: number | null
  reservedMinor?: number | null
}

export type TreasuryMovement = {
  movementId: string
  institutionId?: string
  institutionName?: string | null
  type?: string
  amountMinor?: number | null
  currency?: string
  /** A movement with no journal link shows "unlinked — investigate". */
  journalId?: string | null
  status?: string
  createdAt?: string
  description?: string
}

export type TreasuryData = {
  institutionId?: string | null
  institutionName?: string | null
  positions?: TreasuryPosition[]
  creditLines?: Array<{ currency: string; limitMinor?: number | null; usedMinor?: number | null }>
  exposure?: Record<string, unknown>
  movements?: TreasuryMovement[]
  reports?: Array<Record<string, unknown>>
}

/**
 * E45 — treasury positions/movements for ONE institution. The backend
 * requires `?institutionId=` (or an institution on the session token) and
 * confines the read to it; without either it answers 400 naming the
 * requirement — the page surfaces that honestly, never guesses one.
 */
export function fetchTreasury(institutionId?: string): Promise<TreasuryData> {
  const query = institutionId ? `?institutionId=${encodeURIComponent(institutionId)}` : ''
  return get<TreasuryData>(`${ADMIN_ENDPOINTS.treasury.path}${query}`).then((data) => {
    // Go nil slices/maps arrive as null — normalise so pages never
    // .map/.length a null.
    const rows = <R,>(value: R[] | null | undefined): R[] | undefined =>
      Array.isArray(value) ? value.filter((row) => row !== null && row !== undefined) : undefined
    return {
      ...(data ?? {}),
      positions: rows(data?.positions),
      creditLines: rows(data?.creditLines),
      movements: rows(data?.movements),
      reports: rows(data?.reports),
      exposure:
        data?.exposure !== null && typeof data?.exposure === 'object'
          ? data.exposure
          : undefined,
    }
  })
}

/**
 * D-57 threshold policy snapshot persisted on a treasury intent (backend
 * PR-A). Amounts are minor units; an absent/zero cap means that cap is
 * not set in the institution's policy. There is no universal threshold
 * and the console never hard-codes one — it displays only the snapshot
 * the backend recorded at filing.
 */
export type TreasuryThresholdPolicy = {
  perTransactionMinor?: number
  aggregatePeriodMinor?: number
  aggregatePeriodHours?: number
  assets?: string[]
  jurisdictions?: string[]
  escalationMinor?: number
}

/**
 * D-57 explicit treasury intent persisted in the approval payload before
 * execution (backend PR-A). `policyConfigured: false` means no threshold
 * policies were configured at filing: the movement still required dual
 * control, and the gap is recorded rather than hidden.
 */
export type TreasuryIntent = {
  institutionId: string
  operatorId: string
  action: string
  purpose: string
  asset: string
  amountMinor: number
  source?: string
  destination?: string
  jurisdiction?: string
  policyConfigured: boolean
  policy?: TreasuryThresholdPolicy | null
  escalated?: boolean
  approvalsRequired: string
  status: string
  filedAt?: string
}

/** Treasury approval payload (E43/E44 filing, as returned on the record). */
export type TreasuryApprovalPayload = {
  institutionId?: string
  amount?: number
  currency?: string
  account?: string
  sourceAccount?: string
  fromAccount?: string
  toAccount?: string
  ledgerJournalReference?: string
  idempotencyKey?: string
  dualControlThresholdMinor?: number
  intent?: TreasuryIntent | null
}

/** Parse the treasury payload off an approval record, defensively. */
export function treasuryPayloadOf(record: ApprovalRecord): TreasuryApprovalPayload | null {
  if (typeof record.payload !== 'object' || record.payload === null) return null
  return record.payload as TreasuryApprovalPayload
}

/** The persisted intent on a treasury approval, or null when absent
 * (e.g. filed before D-57 PR-A) — the page says so, never invents one. */
export function treasuryIntentOf(record: ApprovalRecord): TreasuryIntent | null {
  const intent = treasuryPayloadOf(record)?.intent
  if (typeof intent !== 'object' || intent === null) return null
  return intent
}

export type TreasuryFundRequest = {
  institutionId: string
  /** Minor units, positive whole number. */
  amount: number
  currency: string
  /** Destination account (optional in the backend contract). */
  account?: string
  sourceAccount?: string
  jurisdiction?: string
  /** Purpose — persisted as the intent purpose; required by the backend. */
  reason: string
}

export type TreasuryTransferRequest = {
  institutionId: string
  fromAccount: string
  toAccount: string
  /** Minor units, positive whole number. */
  amount: number
  currency: string
  ledgerJournalReference?: string
  jurisdiction?: string
  reason: string
}

/**
 * E43 — file a treasury fund under dual control. Returns 202 with the
 * PENDING approval (intent + policy snapshot in its payload); nothing
 * moves until a second, different admin approves. The caller supplies a
 * FRESH idempotency key per filing — reusing a key supersedes/replays
 * the earlier filing instead of filing a distinct movement.
 */
export function fileTreasuryFund(
  body: TreasuryFundRequest,
  options: { idempotencyKey: string; correlationId?: string },
): Promise<ApprovalRecord> {
  return post<ApprovalRecord>(ADMIN_ENDPOINTS.treasuryFund.path, body, {
    idempotencyKey: options.idempotencyKey,
    correlationId: options.correlationId,
  }).then(normaliseApproval)
}

/** E44 — file a treasury transfer under dual control. Same contract as E43. */
export function fileTreasuryTransfer(
  body: TreasuryTransferRequest,
  options: { idempotencyKey: string; correlationId?: string },
): Promise<ApprovalRecord> {
  return post<ApprovalRecord>(ADMIN_ENDPOINTS.treasuryTransfer.path, body, {
    idempotencyKey: options.idempotencyKey,
    correlationId: options.correlationId,
  }).then(normaliseApproval)
}

/* ----------------------------------------------------------------- A12 */

export type Attestation = {
  attestationId: string
  assetId?: string
  currency?: string
  ratio?: string | number | null
  reserveMinor?: number | null
  liabilityMinor?: number | null
  verifier?: string
  /** Verifier display name when the backend sends one (any alias). */
  verifierName?: string
  status?: string
  createdAt?: string
  verifiedAt?: string | null
}

/** Upstream reserve-engine row as the BFF passes it through. */
type UpstreamAttestation = {
  id?: string
  attestationId?: string
  assetId?: string
  reserveAmount?: number
  issuedAmount?: number
  reserveMinor?: number | null
  liabilityMinor?: number | null
  ratio?: string | number | null
  attestedBy?: string
  attestedByName?: string
  verifier?: string
  verifierName?: string
  verifierInstitutionId?: string
  institutionName?: string
  currency?: string
  status?: string
  createdAt?: string
  verifiedAt?: string | null
}

export function normaliseAttestation(row: UpstreamAttestation): Attestation {
  return {
    attestationId: row.attestationId ?? row.id ?? '',
    assetId: row.assetId,
    currency: row.currency,
    ratio: row.ratio,
    reserveMinor: row.reserveMinor ?? row.reserveAmount ?? null,
    liabilityMinor: row.liabilityMinor ?? row.issuedAmount ?? null,
    verifier: row.verifier ?? row.attestedBy ?? row.verifierInstitutionId,
    verifierName:
      row.verifierName?.trim() || row.attestedByName?.trim() || row.institutionName?.trim() || undefined,
    status: row.status,
    createdAt: row.createdAt,
    verifiedAt: row.verifiedAt ?? row.createdAt ?? null,
  }
}

/**
 * E46 — attestations for ONE asset via the BFF. The backend requires
 * assetId (400 without it): the page must ask for an asset first and
 * never fire this call empty — that empty call was the hung Reserves page.
 */
export function fetchAttestations(assetId: string): Promise<Attestation[]> {
  return fetchAttestationsPage(assetId).then((result) => result.items)
}

/** Attestations with envelope: meta.summary.total is the full
 * attestation count for the asset, beyond the returned page. */
export function fetchAttestationsPage(assetId: string): Promise<ListPage<Attestation>> {
  const query = buildListQuery({ page: 1, pageSize: 100 }, { assetId })
  return getList<UpstreamAttestation>(ADMIN_ENDPOINTS.reserveAttestations.path, query).then(
    (result) => ({ ...result, items: result.items.map(normaliseAttestation) }),
  )
}

export type ReserveRatio = {
  assetId: string
  symbol?: string | null
  /** Latest matching attestation's verifier (BFF join, 23 Dec 2026). */
  verifierName?: string | null
  attestedBy?: string | null
  ratio?: string | number | null
  reserveMinor?: number | null
  liabilityMinor?: number | null
  sufficient?: boolean
  currency?: string | null
  verifiedAt?: string | null
  state?: string
  emptyLabel?: string
}

export type ReserveVerifyResult = {
  assetId?: string
  ratio?: number
  sufficient?: boolean
  attestationId?: string
  attestedBy?: string
  attestedByName?: string
  verifierName?: string
  independentSource?: string
  independentChecked?: boolean
}

/** E48 — ratio per asset (proxy, EXISTS). */
export function fetchReserveRatio(assetId: string): Promise<ReserveRatio> {
  return get<ReserveRatio>(ADMIN_ENDPOINTS.reserveRatio(assetId).path)
}

/** E47 — verify the latest attestation for an asset. assetId is required. */
export function verifyReserves(
  body: { assetId: string },
  options: { idempotencyKey?: string; correlationId?: string } = {},
): Promise<ReserveVerifyResult> {
  return post<ReserveVerifyResult>(ADMIN_ENDPOINTS.reserveVerify.path, body, {
    idempotencyKey: options.idempotencyKey,
    correlationId: options.correlationId,
  })
}

/* ----------------------------------------------------------------- A13 */

export type FxQuote = {
  pair?: string
  fromCurrency?: string
  toCurrency?: string
  rate?: string
  source?: string
  quotedAt?: string
  /** Quote TTL 5 minutes by default (FX_QUOTE_TTL). Past expiry = stale. */
  expiresAt?: string
}

export function fetchFxQuotes(): Promise<FxQuote[]> {
  return getArray<FxQuote>(ADMIN_ENDPOINTS.pricingFx.path)
}

export type FeeSchedule = {
  /** Backend fee-engine shape (id, not scheduleId). Legacy fields kept optional. */
  id?: string
  scheduleId?: string
  institutionId?: string
  feeType?: string
  rateBps?: number
  minFee?: number
  capFee?: number
  tierThreshold?: number
  tierRateBps?: number
  name?: string
  currency?: string
  corridor?: string
  asset?: string
  description?: string
  effectiveFrom?: string
  effectiveTo?: string | null
  createdAt?: string
  [key: string]: unknown
}

/**
 * Fee schedules for one institution. The fee service requires
 * institutionId — calling without it always failed, which (via a
 * page-wide Promise.all) hung the whole Pricing page. Callers pass
 * the institution the user picked by name.
 */
export type FeeSchedulesPage = {
  items: FeeSchedule[]
  state?: string
  emptyLabel?: string
}

export function fetchFeeSchedulesPage(institutionId: string): Promise<FeeSchedulesPage> {
  return requestEnvelope<FeeSchedule[] | { items?: FeeSchedule[]; state?: string; emptyLabel?: string }>(
    `${ADMIN_ENDPOINTS.feeSchedules.path}?institutionId=${encodeURIComponent(institutionId)}`,
    'GET',
  ).then((env) => {
    const data = env.data
    const items = Array.isArray(data) ? data : (data?.items ?? [])
    const summary = env.meta?.summary
    return {
      items: items.filter((item) => item !== null && item !== undefined),
      state: (!Array.isArray(data) ? data?.state : undefined) ?? summary?.state,
      emptyLabel:
        (!Array.isArray(data) ? data?.emptyLabel : undefined) ?? summary?.emptyLabel,
    }
  })
}

export function fetchFeeSchedules(institutionId: string): Promise<FeeSchedule[]> {
  return fetchFeeSchedulesPage(institutionId).then((page) => page.items)
}

export type RoutingRule = {
  ruleId?: string
  id?: string
  name?: string
  corridor?: string
  rail?: string
  provider?: string
  priority?: number
  condition?: string
  action?: string
  status?: string
  region?: string
  [key: string]: unknown
}

/**
 * Routing view. The backend returns a regional view OBJECT (routes /
 * corridors inside), not a bare array — the old getArray call silently
 * turned it into []. Normalise every known container shape to rows.
 */
export function normaliseRoutingRows(data: unknown): RoutingRule[] {
  if (Array.isArray(data)) return data as RoutingRule[]
  if (typeof data !== 'object' || data === null) return []
  const obj = data as Record<string, unknown>
  for (const key of ['routes', 'rules', 'corridors', 'items', 'providers', 'views']) {
    const value = obj[key]
    if (Array.isArray(value)) {
      return value.map((row) =>
        typeof row === 'object' && row !== null
          ? (row as RoutingRule)
          : ({ name: String(row) } as RoutingRule),
      )
    }
  }
  // A single view object with identifying fields is one row, not zero.
  if (obj.corridor || obj.region || obj.name || obj.rail || obj.provider) {
    return [obj as RoutingRule]
  }
  return []
}

export async function fetchRoutingRules(region?: string): Promise<RoutingRule[]> {
  const query = region ? `?region=${encodeURIComponent(region)}` : ''
  const data = await get<unknown>(`${ADMIN_ENDPOINTS.pricingRouting.path}${query}`)
  return normaliseRoutingRows(data)
}

/* ------------------------------------------- A13/A14 change requests */

export type ChangeRequestKind = 'fx' | 'fee' | 'routing' | 'policy' | 'limit'

export type ChangeRequest = {
  id: string
  kind: ChangeRequestKind
  targetType?: string
  targetId?: string
  currentValue?: Record<string, unknown> | null
  previousValue?: unknown
  proposedChange: Record<string, unknown>
  reason: string
  effectiveDate?: string
  makerId?: string
  requesterId?: string
  initiatorId?: string
  approverId?: string | null
  status: string
  createdAt?: string
  decidedAt?: string | null
}

/** Backend rows use changeRequestId + PENDING; normalise for the page. */
export function normaliseChangeRequest(row: Record<string, unknown>): ChangeRequest {
  const status = String(row.status ?? 'pending').toLowerCase()
  return {
    ...(row as unknown as ChangeRequest),
    id: String(row.changeRequestId ?? row.id ?? ''),
    status,
    makerId: (row.makerId as string) ?? (row.initiatorId as string) ?? (row.requesterId as string),
  }
}

/**
 * File a change request (maker). The live rule is UNCHANGED by this
 * call; a different checker must approve it. The backend requires
 * targetType and an RFC 3339 effectiveDate — the old form sent
 * neither, so every filing was rejected. Both are sent here.
 * Direct live edits (PUT risk limits, POST fee schedules) are never
 * called from this console.
 */
export async function createChangeRequest(
  body: {
    kind: ChangeRequestKind
    targetType: string
    targetId: string
    currentValue?: Record<string, unknown> | null
    proposedChange: Record<string, unknown>
    reason: string
    effectiveDate?: string
  },
  options: { idempotencyKey?: string; correlationId?: string } = {},
): Promise<ChangeRequest> {
  const effectiveDate = body.effectiveDate
    ? /^\d{4}-\d{2}-\d{2}$/.test(body.effectiveDate)
      ? `${body.effectiveDate}T00:00:00Z`
      : body.effectiveDate
    : undefined
  const created = await post<Record<string, unknown>>(
    ADMIN_ENDPOINTS.changeRequests.path,
    { ...body, effectiveDate },
    { idempotencyKey: options.idempotencyKey, correlationId: options.correlationId },
  )
  return normaliseChangeRequest(created)
}

export type ChangeRequestFilters = {
  kind?: string
  status?: string
}

export async function fetchChangeRequests(
  filters: ChangeRequestFilters,
  pageParams: PageParams = {},
): Promise<ListPage<ChangeRequest>> {
  const result = await getList<Record<string, unknown>>(
    ADMIN_ENDPOINTS.changeRequests.path,
    buildListQuery(pageParams, filters),
  )
  return { ...result, items: result.items.map(normaliseChangeRequest) }
}

export async function fetchChangeRequest(id: string): Promise<ChangeRequest> {
  const row = await get<Record<string, unknown>>(ADMIN_ENDPOINTS.changeRequestDetail(id).path)
  return normaliseChangeRequest(row)
}

/* ----------------------------------------------------------------- A14 */

export type PolicyLimit = {
  scope?: string
  institutionId?: string
  currency?: string
  asset?: string
  corridor?: string
  maxAmountMinor?: number | null
  minAmountMinor?: number | null
  transactionType?: string
  riskClassification?: string
}

export type PolicyRule = {
  /** Backend policy row: id/region/name/status/currentVersion/rules. */
  id?: string
  policyId?: string
  ruleId?: string
  region?: string
  name: string
  status?: string
  currentVersion?: number
  description?: string
  version?: string
  effectiveFrom?: string
  effectiveAt?: string
  updatedAt?: string
  rules?: Record<string, unknown>
  limits?: PolicyLimit[]
}

/**
 * Policies for one region. The backend requires ?region= — calling
 * without it always failed and hung the whole Policy page.
 */
export function fetchPolicy(region: string): Promise<PolicyRule[]> {
  return fetchPolicyPage(region).then((result) => result.items)
}

/** Policies with envelope: meta.summary total/byStatus cover the
 * whole region scope, not just the returned page. */
export function fetchPolicyPage(region: string): Promise<ListPage<PolicyRule>> {
  return getList<PolicyRule>(
    ADMIN_ENDPOINTS.policy.path,
    buildListQuery({ page: 1, pageSize: 100 }, { region }),
  )
}

export type RiskLimit = {
  limitId?: string
  institutionId?: string
  currency?: string
  /** Backend risk-engine field (minor units). */
  maxExposure?: number | null
  maxAmountMinor?: number | null
  updatedAt?: string
  [key: string]: unknown
}

/** Risk limits for one institution (institutionId is required upstream). */
export function fetchRiskLimits(institutionId: string): Promise<RiskLimit[]> {
  return getArray<RiskLimit>(
    `${ADMIN_ENDPOINTS.riskLimits.path}?institutionId=${encodeURIComponent(institutionId)}`,
  )
}

/* ----------------------------------------------------------------- A15 */

/**
 * E64 — compliance summary, CORRECTED shape (B-19, W6 `feat/backend-a3-a4`).
 *
 * Field names verified against W6's BFF (`compliance.go`): flat counts,
 * not `{count}` objects. `sanctionsMatches` counts persisted decisions
 * with reason `"sanctions match"` (risk 100); `kybFailures` counts
 * decisions with reason `"KYB not completed"` (risk 90) — separate
 * findings, never one labelled as the other. A null count renders
 * "unavailable", never a fake zero. `travelRuleStatus`
 * counts the persisted Travel Rule records and names the vendors that
 * actually carried them.
 */
export type ComplianceSummary = {
  institutionId?: string
  /** Flat count of persisted screening decisions. */
  screeningVolume?: number
  /** Flat count of decisions with reason "sanctions match". */
  sanctionsMatches?: number
  /** Flat count of decisions with reason "KYB not completed". */
  kybFailures?: number
  sanctionsListEntries?: number | null
  amlAlertsOpen?: number | null
  /** Real open-case count when the backend reports it. The cases
   * themselves are fetched from GET /compliance/cases — the summary
   * does not embed them. */
  openCases?: number | null
  /** No holds store exists — E64 returns null. */
  holdsCount?: number | null
  travelRuleStatus?: {
    records?: number
    vendors?: string[]
    latestAt?: string | null
  } | null
}

export type ComplianceCaseNote = {
  id?: string
  author?: string | null
  body?: string | null
  at?: string | null
}

export type ComplianceCaseAttachment = {
  id?: string
  name?: string | null
  mimeType?: string | null
  sizeBytes?: number | null
  uploadedBy?: string | null
  at?: string | null
}

export type ComplianceCaseHistoryEntry = {
  at?: string | null
  actor?: string | null
  action?: string | null
  from?: string | null
  to?: string | null
  reason?: string | null
}

/**
 * One compliance case, exactly as the Admin BFF serves it
 * (`complianceCaseRow` + detail extras in walk22.go). There is no
 * title/type/description: a case is identified by its `sourceLabel`
 * and its `subjectRef`. `subjectRef` is NOT always an institution —
 * it can be a person or an alert subject — so `institutionId` /
 * `institutionName` are null unless the backend verified the
 * subject against the institution registry
 * (`institutionVerified`). Nullable fields arrive as JSON null,
 * never omitted-and-invented. The detail response adds `notes`,
 * `attachments` (metadata only), `history`, `dispositionBy` and
 * `dispositionNote`; the list row carries only the counts.
 */
export type ComplianceCase = {
  id?: string
  caseId?: string
  subjectRef?: string | null
  institutionId?: string | null
  institutionVerified?: boolean
  institutionName?: string | null
  institutionShortName?: string | null
  source?: string | null
  sourceLabel?: string | null
  alertRef?: string | null
  priority?: string | null
  priorityLabel?: string | null
  status?: string | null
  statusLabel?: string | null
  isOpen?: boolean
  assignee?: string | null
  openedBy?: string | null
  openedAt?: string | null
  slaDueAt?: string | null
  escalationLevel?: number | null
  disposition?: string | null
  dispositionBy?: string | null
  dispositionNote?: string | null
  approvedBy?: string | null
  screeningRef?: string | null
  screeningOutcome?: string | null
  notesCount?: number | null
  attachmentsCount?: number | null
  detailRoute?: string | null
  actionsAvailable?: string[]
  actionsNote?: string | null
  /** Detail only. */
  notes?: ComplianceCaseNote[]
  /** Detail only — metadata, never a storage reference. */
  attachments?: ComplianceCaseAttachment[]
  /** Detail only. */
  history?: ComplianceCaseHistoryEntry[]
  [key: string]: unknown
}

function cleanCaseText(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

/** Case reference under whichever field name the backend sent it. */
export function complianceCaseId(row: Partial<ComplianceCase> | null | undefined): string {
  return cleanCaseText(row?.id) ?? cleanCaseText(row?.caseId) ?? ''
}

/**
 * Who/what the case is about: the verified institution name when
 * the backend resolved one, otherwise the raw `subjectRef` (a
 * person or alert subject stands on its own — never dressed up as
 * an institution).
 */
export function complianceCaseSubject(
  row: Partial<ComplianceCase> | null | undefined,
): string | undefined {
  return cleanCaseText(row?.institutionName) ?? cleanCaseText(row?.subjectRef)
}

/** Human case title from the real fields: source, then subject. */
export function complianceCaseTitle(row: Partial<ComplianceCase> | null | undefined): string {
  const source = cleanCaseText(row?.sourceLabel) ?? cleanCaseText(row?.source)
  const subject = complianceCaseSubject(row)
  if (source && subject) return `${source} — ${subject}`
  return source ?? subject ?? 'Compliance case'
}

/** When the case opened: `openedAt` (the only opened timestamp sent). */
export function complianceCaseOpenedAt(
  row: Partial<ComplianceCase> | null | undefined,
): string | undefined {
  return cleanCaseText(row?.openedAt)
}

/** Backend display label preferred over the raw token. */
export function complianceCaseLabel(
  label: string | null | undefined,
  raw: string | null | undefined,
): string | undefined {
  return cleanCaseText(label) ?? cleanCaseText(raw)
}

/** Cases list for one institution — fetched, never read off the summary. */
export function fetchComplianceCases(
  institutionId: string,
  pageParams: PageParams = {},
): Promise<ListPage<ComplianceCase>> {
  return getList<ComplianceCase>(
    ADMIN_ENDPOINTS.complianceCases.path,
    buildListQuery(pageParams, { institutionId }),
  )
}

export function fetchComplianceCase(id: string): Promise<ComplianceCase> {
  return get<ComplianceCase>(ADMIN_ENDPOINTS.complianceCaseDetail(id).path)
}

export function fetchComplianceSummary(institutionId: string): Promise<ComplianceSummary> {
  return get<ComplianceSummary>(
    `${ADMIN_ENDPOINTS.complianceSummary.path}?institutionId=${encodeURIComponent(institutionId)}`,
  )
}

export type ComplianceHold = {
  /** Ledger-engine hold record (the real E65 shape). */
  id?: string
  holdId?: string
  institutionId?: string
  accountId?: string
  currency?: string
  amountMinor?: number | null
  status?: string
  reason?: string
  reference?: string
  placedBy?: string
  expiresAt?: string | null
  createdAt?: string
  // Legacy fields older fixtures carried; rendered only when present.
  paymentId?: string
  settlementId?: string
  ageDays?: number
  caseId?: string
}

export function fetchComplianceHolds(
  pageParams: PageParams = {},
  filters: { institutionId?: string; status?: string; accountId?: string } = {},
): Promise<ListPage<ComplianceHold>> {
  return getList<ComplianceHold>(
    ADMIN_ENDPOINTS.complianceHolds.path,
    buildListQuery(pageParams, filters),
  )
}

/**
 * E66 — one persisted screening decision, CORRECTED shape (B-19, W6).
 *
 * Field names verified against W6's compliance-engine
 * `ComplianceDecision` (`store.go`): E66 passes the stored decision
 * through unchanged. `reason` is the B-19 vocabulary: `"sanctions
 * match"` (riskScore 100) when a sanctions hit exists, `"KYB not
 * completed"` (riskScore 90) only when there is no sanctions match and
 * the dataset is usable; a fail-closed unusable sanctions dataset also
 * takes precedence over KYB. There is NO separate KYB field on the
 * decision — the KYB outcome is the reason itself, reported separately
 * from any sanctions match. `sanctionsListStatus` is "empty" |
 * "vendor-live" | "local"; `sanctionsWarning` flags an empty local
 * list (never silent); `vendor` names the vendor that screened the
 * name, "" when none did.
 */
export type ScreeningResult = {
  id: string
  institutionId?: string
  approved?: boolean
  /** 100 = sanctions match, 90 = KYB failure ("KYB not completed"). */
  riskScore?: number
  /** B-19 corrected vocabulary: "sanctions match" | "KYB not completed" | … */
  reason?: string
  counterparty?: string
  amount?: number
  createdAt?: string
  sanctionsListStatus?: string
  sanctionsWarning?: string
  vendor?: string
}

export function fetchScreeningResults(
  pageParams: PageParams = {},
  institutionId?: string,
): Promise<ListPage<ScreeningResult>> {
  return getList<ScreeningResult>(
    ADMIN_ENDPOINTS.complianceScreening.path,
    buildListQuery(pageParams, { institutionId }),
  )
}

/**
 * E67 — one persisted Travel Rule exchange (B-22, W6). Field names
 * verified against W6's compliance-engine `TravelRuleRecord`
 * (`store.go`): E67 passes the stored record through unchanged.
 * `vendor` is the vendor that actually carried the exchange — never
 * an assumed Notabene/TRISA. There is no paymentId/corridor/sentAt
 * on the record: the exchange is identified by `exchangeId`, the
 * parties by originator/beneficiary (+VASPs), and the time by
 * `createdAt`.
 */
export type TravelRuleRecord = {
  id: string
  institutionId?: string
  exchangeId?: string
  originator?: string
  beneficiary?: string
  originatingVasp?: string
  beneficiaryVasp?: string
  asset?: string
  amount?: string
  /** The vendor actually used — never assume Notabene/TRISA (RX-002). */
  vendor?: string
  protocol?: string
  status: 'sent' | 'pending' | 'failed' | string
  createdAt?: string
}

export function fetchTravelRuleRecords(
  pageParams: PageParams = {},
  institutionId?: string,
): Promise<ListPage<TravelRuleRecord>> {
  return getList<TravelRuleRecord>(
    ADMIN_ENDPOINTS.complianceTravelRule.path,
    buildListQuery(pageParams, { institutionId }),
  )
}

/**
 * E68 — sanctions dataset status (B-22, W6). Field names verified
 * against W6's compliance-engine `sanctionsStatus`: the watchlist
 * version/date IS the last sync time (`lastSyncAt`) — no separate
 * version number exists. `listStatus` is "empty" | "vendor-live" |
 * "local", the same vocabulary as the per-decision
 * `sanctionsListStatus`.
 */
export type WatchlistInfo = {
  vendor?: string
  vendorOnboarded?: boolean
  lastSyncStatus?: string
  lastSyncAt?: string | null
  lastCheckedAt?: string | null
  localCount?: number
  listStatus?: string
}

export function fetchWatchlist(): Promise<WatchlistInfo> {
  return get<WatchlistInfo>(ADMIN_ENDPOINTS.complianceWatchlist.path)
}

/* ----------------------------------------------------------------- A16 */

export type InstitutionSummary = {
  id: string
  institutionId?: string
  name?: string
  legalName?: string
  jurisdiction?: string
  status?: string
  kybStatus?: string
  kybStatusDisplay?: string
  kybExpiresAt?: string | null
  kybExpired?: boolean
  onboardingStatus?: string
  institutionType?: string
  contactName?: string
  contactEmail?: string
  registrationNumber?: string
  createdAt?: string
}

/** E72 — list institutions (proxy, EXISTS, admin only at gateway). */
export function fetchInstitutions(): Promise<InstitutionSummary[]> {
  return fetchInstitutionsPage().then((result) => result.items)
}

/** Institutions with envelope: meta.summary carries full-set
 * total, byStatus and KYB counts (kybByStatus/kybPending). The
 * page itself is capped at 100 rows, so cards must read the
 * summary, never count the returned rows as the platform. */
export function fetchInstitutionsPage(): Promise<ListPage<InstitutionSummary>> {
  return getList<InstitutionSummary>(
    ADMIN_ENDPOINTS.institutions.path,
    buildListQuery({ page: 1, pageSize: 100 }),
  )
}

export type InstitutionDetail = InstitutionSummary & {
  rails?: string[] | null
  corridors?: string[] | null
  contact?: string
  onboardingStatus?: string
  certificationStatus?: string
  kybExpired?: boolean
  trust?: Record<string, unknown> | null
  onboarding?: OnboardingRecord[] | null
  [key: string]: unknown
}

/**
 * E76 — institution detail. The BFF nests the institution record
 * (`{ institution: {...}, trust, onboarding, kybStatus, ... }`);
 * older/flat shapes carry the fields at the top level. Normalise
 * both into one flat detail so pages never read a nested field
 * as missing.
 */
export function fetchInstitutionDetail(id: string): Promise<InstitutionDetail> {
  return get<InstitutionDetail & { institution?: InstitutionSummary }>(
    ADMIN_ENDPOINTS.institutionDetail(id).path,
  ).then((raw) => {
    const nested = raw?.institution
    const merged: InstitutionDetail = {
      ...(nested ?? {}),
      ...raw,
      id: raw?.id ?? nested?.id ?? id,
      name: raw?.name ?? nested?.name,
      legalName: raw?.legalName ?? nested?.legalName,
      jurisdiction: raw?.jurisdiction ?? nested?.jurisdiction,
      status: raw?.status ?? nested?.status,
      kybStatus: raw?.kybStatus ?? nested?.kybStatus,
      kybStatusDisplay: raw?.kybStatusDisplay ?? nested?.kybStatusDisplay,
      kybExpiresAt: raw?.kybExpiresAt ?? nested?.kybExpiresAt,
      kybExpired: raw?.kybExpired ?? nested?.kybExpired,
      onboardingStatus: raw?.onboardingStatus ?? nested?.onboardingStatus,
      institutionType: raw?.institutionType ?? nested?.institutionType,
      contactName: raw?.contactName ?? nested?.contactName,
      contactEmail: raw?.contactEmail ?? nested?.contactEmail,
      registrationNumber: raw?.registrationNumber ?? nested?.registrationNumber,
      createdAt: raw?.createdAt ?? nested?.createdAt,
      rails: raw?.rails ?? [],
      corridors: raw?.corridors ?? [],
      onboarding: raw?.onboarding ?? [],
    }
    delete (merged as { institution?: unknown }).institution
    return merged
  })
}

export type OnboardingRecord = {
  id?: string
  onboardingId?: string
  institutionId?: string
  status?: string
  stage?: string
  submittedAt?: string | null
  decidedBy?: string
  decisionReason?: string
  decidedAt?: string | null
  createdAt?: string
  updatedAt?: string
}

/** E77 — onboarding list (proxy, EXISTS). Status view only in v1. */
export function fetchOnboarding(): Promise<OnboardingRecord[]> {
  return fetchOnboardingPage().then((result) => result.items)
}

/** Onboarding with envelope: meta.summary total/byStatus are
 * full-set counts beyond the returned page. */
export function fetchOnboardingPage(): Promise<ListPage<OnboardingRecord>> {
  return getList<OnboardingRecord>(
    ADMIN_ENDPOINTS.onboardingList.path,
    buildListQuery({ page: 1, pageSize: 100 }),
  )
}

/**
 * E75 — institution update save via the Admin BFF session route
 * (Wave B). Files the dual-control approval and returns the
 * PENDING record (202): suspend needs one checker, reinstate
 * needs two distinct admins. The raw proxy mount is never
 * called — it 401d the session-only console.
 */
export function updateInstitutionStatus(
  id: string,
  body: { status: string; reason: string },
  options: { idempotencyKey?: string; correlationId?: string } = {},
): Promise<ApprovalRecord> {
  return patch<ApprovalRecord>(ADMIN_ENDPOINTS.institutionStatus(id).path, body, {
    idempotencyKey: options.idempotencyKey,
    correlationId: options.correlationId,
  }).then(normaliseApproval)
}

/**
 * Result of POST /api/v1/admin/institutions/kyb-backfill. Counts are
 * exactly what the backend reported — a field it did not return
 * stays `undefined` so the page says "not reported", never a fake
 * zero. `failed` holds one plain entry per institution the backend
 * could not finish (the call answers 207 then, 200 when empty).
 */
export type KybBackfillResult = {
  institutions?: number
  waitingCreated?: number
  existingDecisionRecords?: number
  engineDraftsCreated?: number
  failed: string[]
  note?: string
}

/**
 * Create the missing KYB records for institutions that have none
 * (admin only, idempotent, audited server-side). Existing records
 * are never overwritten and no approval is invented — new records
 * wait for evidence and a compliance decision, so running this
 * again is safe. The gateway client adds the session cookie, CSRF
 * token and Idempotency-Key like every other mutation. The backend
 * walks every institution in one call, so this one mutation gets a
 * longer timeout than the 10s default; on timeout the outcome is
 * unknown and a retry is safe because the backfill is idempotent.
 */
export function runInstitutionKybBackfill(
  options: { idempotencyKey?: string; correlationId?: string } = {},
): Promise<KybBackfillResult> {
  return post<KybBackfillResult & { failed?: string[] | null }>(
    ADMIN_ENDPOINTS.institutionKybBackfill.path,
    {},
    {
      idempotencyKey: options.idempotencyKey,
      correlationId: options.correlationId,
      timeoutMs: 60_000,
    },
  ).then((raw) => ({
    institutions: raw?.institutions,
    waitingCreated: raw?.waitingCreated,
    existingDecisionRecords: raw?.existingDecisionRecords,
    engineDraftsCreated: raw?.engineDraftsCreated,
    // Go nil slice serialises as null: failed must always be an array.
    failed: Array.isArray(raw?.failed)
      ? raw.failed.filter((entry) => typeof entry === 'string')
      : [],
    note: raw?.note,
  }))
}

/* ----------------------------------------------------------------- A25 */

export type IntegrationStatus =
  | 'planned'
  | 'under-development'
  | 'configured'
  | 'connected'
  | 'verified'
  | 'active'
  | 'suspended'
  | 'deprecated'

export type AdapterCapabilities = {
  retry?: boolean | string
  idempotency?: boolean | string
  cancellation?: boolean | string
  reversal?: boolean | string
  statusLookup?: boolean | string
  confirmationRequirements?: string
  finalityModel?: string
  settlementStatusMapping?: string
  failureHandling?: string
  reconciliationRequirements?: string
  [key: string]: unknown
}

export type Integration = {
  integrationId: string
  name?: string
  category?: string
  /** Defensive alternates: category has arrived under these names. */
  categoryName?: string
  integrationCategory?: string
  categoryLabel?: string
  type?: string
  adapterIds?: string[]
  networkOrRail?: string
  supportedAssets?: string[]
  supportedCurrencies?: string[]
  supportedJurisdictions?: string[]
  supportedCorridors?: string[]
  adapterId?: string
  health?: RailHealth
  capabilities?: AdapterCapabilities
  complianceRequirements?: string[]
  notes?: string
  /** Planned is shown as planned, never as live. */
  activationStatus: IntegrationStatus
  /** Backend PR #321 canonical label, e.g. 'Planned — Not Activated'. */
  activationLabel?: string | null
  environment?: 'sandbox' | 'production' | string
  version?: string
}

export type IntegrationFilters = {
  category?: string
  status?: string
  environment?: string
  jurisdiction?: string
  corridorId?: string
}

/**
 * Preferred category display source: the backend's `categoryLabel`
 * first, then `categoryName`, then the alternate/raw fields. The raw
 * `category` code (sometimes a bare letter) must never shadow a real
 * name/label the backend sent.
 */
export function integrationCategory(row: Partial<Integration> | null | undefined): string | undefined {
  const value =
    row?.categoryLabel ?? row?.categoryName ?? row?.integrationCategory ?? row?.category
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

function normaliseIntegration<T extends Integration>(row: T): T {
  // Fill a missing raw category from the alternate fields so filters
  // and the edit form still have a value, but never overwrite a raw
  // category code with its display label — filtering/editing send
  // the code back, display prefers categoryLabel/categoryName.
  if (typeof row.category === 'string' && row.category.trim()) return row
  const fallback = row.categoryName ?? row.integrationCategory ?? row.categoryLabel
  return typeof fallback === 'string' && fallback.trim()
    ? { ...row, category: fallback.trim() }
    : row
}

/** Grouped counts as a map or as [{category|status|key, count}] rows. */
export function normaliseCounts(
  value: unknown,
): Record<string, number> | null | undefined {
  if (value == null) return value as null | undefined
  if (Array.isArray(value)) {
    const out: Record<string, number> = {}
    for (const entry of value) {
      if (!entry || typeof entry !== 'object') continue
      const record = entry as Record<string, unknown>
      const key = record.category ?? record.status ?? record.key ?? record.name ?? record.label
      const count = record.count ?? record.total ?? record.value
      if (typeof key === 'string' && key.trim() && typeof count === 'number') {
        out[key.trim()] = (out[key.trim()] ?? 0) + count
      }
    }
    return out
  }
  if (typeof value === 'object') return value as Record<string, number>
  return undefined
}

export function fetchIntegrations(
  filters: IntegrationFilters,
  pageParams: PageParams = {},
): Promise<ListPage<Integration>> {
  return getList<Integration>(
    ADMIN_ENDPOINTS.integrations.path,
    buildListQuery(pageParams, filters),
  ).then((page) => ({ ...page, items: page.items.map(normaliseIntegration) }))
}

export type IntegrationDetail = Integration & {
  activationHistory?: Array<Record<string, unknown>>
  linkedCorridors?: string[]
  linkedInstitutions?: string[]
  healthHistory?: Array<Record<string, unknown>>
}

export function fetchIntegrationDetail(id: string): Promise<IntegrationDetail> {
  return get<IntegrationDetail>(ADMIN_ENDPOINTS.integrationDetail(id).path).then(
    normaliseIntegration,
  )
}

export type IntegrationHealth = {
  integrationId: string
  getStatus?: GetStatusKind
  lastPollAt?: string | null
  credential?: { present: true } | { present: false; missingCredentialName: string }
  goLiveGate?: GoLiveGate
  gateBlockingReason?: string | null
}

export function fetchIntegrationHealth(id: string): Promise<IntegrationHealth> {
  return get<IntegrationHealth>(ADMIN_ENDPOINTS.integrationHealth(id).path)
}

export function fetchIntegrationCapabilities(id: string): Promise<AdapterCapabilities> {
  return get<AdapterCapabilities>(ADMIN_ENDPOINTS.integrationCapabilities(id).path)
}

export type NetworkSummary = {
  countsByCategory?: Record<string, number> | null
  countsByStatus?: Record<string, number> | null
  corridorsByStatus?: Record<string, number> | null
  corridors?: number | null
  institutions?: number | null
  jurisdictions?: string[] | number
  currencies?: string[] | number
  assets?: string[] | number | null
}

export function fetchNetworkSummary(): Promise<NetworkSummary> {
  return get<NetworkSummary>(ADMIN_ENDPOINTS.networkSummary.path).then((summary) => ({
    ...summary,
    countsByCategory: normaliseCounts(summary?.countsByCategory),
    countsByStatus: normaliseCounts(summary?.countsByStatus),
    corridorsByStatus: normaliseCounts(summary?.corridorsByStatus),
  }))
}

/* ----------------------------------------------------------------- A26 */

export type Corridor = {
  corridorId: string
  originJurisdiction?: string
  destinationJurisdiction?: string
  fromCurrency?: string
  toCurrency?: string
  sourceCurrency?: string
  destinationCurrency?: string
  assets?: string[]
  rails?: string[]
  baseAsset?: string
  quoteAsset?: string
  settlementAsset?: string
  status?: string
  environment?: string
  mode?: string
  priority?: number
  participatingInstitutions?: string[]
  supportedAssets?: string[]
  supportedCurrencies?: string[]
  /** Plain currency names aligned with supportedCurrencies ("US dollar (USD)"). */
  supportedCurrencyLabels?: string[]
  baseAssetLabel?: string
  quoteAssetLabel?: string
  settlementAssetLabel?: string
  sourceRails?: string[]
  destinationRails?: string[]
  settlementMethods?: string[]
  fxRequirements?: string | string[]
  liquidityProviders?: string[]
  complianceRequirements?: string[]
  travelRuleRequirements?: string | string[]
  settlementLimits?: Array<{ currency?: string; minAmount?: number; maxAmount?: number }> | Record<string, unknown>
  operatingHours?: string | null
  finalityWindow?: string | null
  notes?: string
  supportedPvp?: boolean
  supportedDvp?: boolean
  supportedAtomic?: boolean
  // Registry state as returned (e.g. 'planned', 'active',
  // 'not-activated'); pages label it configured status, which is a
  // different scope from settled volume counted from settlements.
  activationStatus: string
  /** Backend PR #321 canonical label, e.g. 'Planned — Not Activated'. */
  activationLabel?: string | null
}

export type CorridorFilters = {
  originJurisdiction?: string
  destinationJurisdiction?: string
  status?: string
  railId?: string
  institutionId?: string
}

export function fetchCorridors(
  filters: CorridorFilters,
  pageParams: PageParams = {},
): Promise<ListPage<Corridor>> {
  return getList<Corridor>(
    ADMIN_ENDPOINTS.corridors.path,
    buildListQuery(pageParams, filters),
  )
}

export type CorridorDetail = Corridor & {
  activationHistory?: Array<Record<string, unknown>>
  linkedSettlementsCount?: number
}

export function fetchCorridorDetail(id: string): Promise<CorridorDetail> {
  return get<CorridorDetail>(ADMIN_ENDPOINTS.corridorDetail(id).path)
}

export type CorridorRailMapping = {
  rail: string
  activationStatus?: string
  activationLabel?: string | null
  health?: RailHealth
  corridorsServed?: string[]
}

export function fetchCorridorRails(id: string): Promise<CorridorRailMapping[]> {
  return getArray<CorridorRailMapping>(ADMIN_ENDPOINTS.corridorRails(id).path)
}

/* ------------------------------------------------------- Wave 3 admin */

/** Split a comma/space separated form field into a clean list. */
export function csvList(value: string): string[] {
  return value.split(/[\s,]+/).map((v) => v.trim()).filter(Boolean)
}

export type CorridorCreateBody = {
  id: string
  originJurisdiction: string
  destinationJurisdiction: string
  baseAsset?: string
  quoteAsset?: string
  settlementAsset?: string
  supportedAssets?: string[]
  supportedCurrencies?: string[]
  sourceRails?: string[]
  destinationRails?: string[]
  settlementMethods?: string[]
  participatingInstitutions?: string[]
  operatingHours?: string
  finalityWindow?: string
  reason: string
}

/**
 * Create a corridor (E128): dual control — files a pending approval,
 * nothing is created until a second admin approves. Created corridors
 * start as planned, never live.
 */
export function createCorridor(
  body: CorridorCreateBody,
  options: { idempotencyKey?: string } = {},
): Promise<ApprovalRecord> {
  return post<ApprovalRecord>(ADMIN_ENDPOINTS.corridorCreate.path, body, {
    idempotencyKey: options.idempotencyKey,
  }).then(normaliseApproval)
}

/** Activate / suspend a corridor (E129/E130): dual control filings. */
export function fileCorridorLifecycle(
  id: string,
  action: 'activate' | 'suspend',
  body: { reason: string; environment?: string },
  options: { idempotencyKey?: string } = {},
): Promise<ApprovalRecord> {
  const endpoint = action === 'activate' ? ADMIN_ENDPOINTS.corridorActivate(id) : ADMIN_ENDPOINTS.corridorSuspend(id)
  return post<ApprovalRecord>(endpoint.path, body, { idempotencyKey: options.idempotencyKey }).then(normaliseApproval)
}

export type CorridorPatchBody = {
  /** Notes-only applies at once; every other field here is material. */
  notes?: string
  originJurisdiction?: string
  destinationJurisdiction?: string
  baseAsset?: string
  quoteAsset?: string
  settlementAsset?: string
  mode?: string
  participatingInstitutions?: string[]
  supportedAssets?: string[]
  supportedCurrencies?: string[]
  sourceRails?: string[]
  destinationRails?: string[]
  settlementMethods?: string[]
  liquidityProviders?: string[]
  complianceRequirements?: string[]
  operatingHours?: string
  finalityWindow?: string
  reason: string
}

/**
 * Edit a corridor (PATCH /admin/corridors/{id}, admin-backend-
 * leftovers). A notes-only patch applies directly (200, audited);
 * any material field files a dual-control `corridor.update`
 * approval (202) and nothing changes until a second admin approves.
 * Send ONLY changed fields — an unchanged material field in the
 * body would file an approval for an edit that changes nothing.
 * The return tells the page which happened; it must never claim an
 * approval-filed edit is live.
 */
export function updateCorridor(
  id: string,
  body: CorridorPatchBody,
  options: { idempotencyKey?: string } = {},
): Promise<{ kind: 'applied'; corridor: Corridor } | { kind: 'approval'; approval: ApprovalRecord }> {
  return patch<Corridor & Partial<ApprovalRecord>>(ADMIN_ENDPOINTS.corridorPatch(id).path, body, {
    idempotencyKey: options.idempotencyKey,
  }).then((result) => {
    if (result && typeof result === 'object' && 'approvalId' in result && result.approvalId) {
      return { kind: 'approval' as const, approval: normaliseApproval(result as ApprovalRecord) }
    }
    return { kind: 'applied' as const, corridor: result as Corridor }
  })
}

export type IntegrationCreateBody = {
  id: string
  name: string
  category: string
  networkOrRail: string
  type?: string
  adapterIds?: string[]
  environment?: string
  version?: string
  supportedAssets?: string[]
  supportedCurrencies?: string[]
  supportedJurisdictions?: string[]
  supportedCorridors?: string[]
  notes?: string
  /** Written to the audit trail with the filing. */
  reason: string
}

/**
 * Register an integration/rail (E117): DUAL control since
 * admin-backend-leftovers — files an `integration.create` approval
 * (202) and returns the PENDING record; the catalogue row (always
 * `planned`, never live) exists only after a second admin approves.
 * A duplicate id is 409 with no approval filed. Callers must show
 * the approval receipt, never "registered".
 */
export function createIntegration(
  body: IntegrationCreateBody,
  options: { idempotencyKey?: string } = {},
): Promise<ApprovalRecord> {
  return post<ApprovalRecord>(ADMIN_ENDPOINTS.integrationCreate.path, body, {
    idempotencyKey: options.idempotencyKey,
  }).then(normaliseApproval)
}

/** Register a rail: POST /admin/rails, the integration-create alias. */
export function createRail(
  body: IntegrationCreateBody,
  options: { idempotencyKey?: string } = {},
): Promise<ApprovalRecord> {
  return post<ApprovalRecord>(ADMIN_ENDPOINTS.railCreate.path, body, {
    idempotencyKey: options.idempotencyKey,
  }).then(normaliseApproval)
}

export type IntegrationPatchBody = {
  name?: string
  category?: string
  networkOrRail?: string
  type?: string
  adapterIds?: string[]
  version?: string
  supportedAssets?: string[]
  supportedCurrencies?: string[]
  supportedJurisdictions?: string[]
  supportedCorridors?: string[]
  complianceRequirements?: string[]
  notes?: string
  reason: string
}

type IntegrationPatchResult =
  | { kind: 'applied'; integration: Integration }
  | { kind: 'approval'; approval: ApprovalRecord }

function integrationPatchResult(
  result: Integration & Partial<ApprovalRecord>,
): IntegrationPatchResult {
  if (result && typeof result === 'object' && 'approvalId' in result && result.approvalId) {
    return { kind: 'approval', approval: normaliseApproval(result as ApprovalRecord) }
  }
  return { kind: 'applied', integration: result as Integration }
}

/**
 * Edit an integration (E118). Only name/notes/version apply at once;
 * category, network/rail, type, adapter IDs, compliance
 * requirements AND the supported scope (assets/currencies/
 * jurisdictions/corridors, go-live gates, credential state) are
 * material and file a dual-control approval (202) — the scope/gate
 * fields were direct edits before admin-backend-leftovers. Send
 * ONLY changed fields, or an unchanged scope list would file an
 * approval for a name-only edit. The return tells the page which
 * happened — it must never claim an approval-filed edit is live.
 */
export function updateIntegration(
  id: string,
  body: IntegrationPatchBody,
  options: { idempotencyKey?: string } = {},
): Promise<IntegrationPatchResult> {
  return patch<Integration & Partial<ApprovalRecord>>(ADMIN_ENDPOINTS.integrationPatch(id).path, body, {
    idempotencyKey: options.idempotencyKey,
  }).then(integrationPatchResult)
}

/** Edit a rail: PATCH /admin/rails/{rail}, the integration-patch alias. */
export function updateRail(
  rail: string,
  body: IntegrationPatchBody,
  options: { idempotencyKey?: string } = {},
): Promise<IntegrationPatchResult> {
  return patch<Integration & Partial<ApprovalRecord>>(ADMIN_ENDPOINTS.railPatch(rail).path, body, {
    idempotencyKey: options.idempotencyKey,
  }).then(integrationPatchResult)
}

/** Activate / suspend an integration (E119/E120): dual control filings. */
export function fileIntegrationLifecycle(
  id: string,
  action: 'activate' | 'suspend',
  body: { reason: string; environment?: string },
  options: { idempotencyKey?: string } = {},
): Promise<ApprovalRecord> {
  const endpoint = action === 'activate' ? ADMIN_ENDPOINTS.integrationActivate(id) : ADMIN_ENDPOINTS.integrationSuspend(id)
  return post<ApprovalRecord>(endpoint.path, body, { idempotencyKey: options.idempotencyKey }).then(normaliseApproval)
}
