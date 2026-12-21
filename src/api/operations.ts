import { get, getArray, getList, post, put } from './client'
import { isApiError } from './errors'
import { buildListQuery } from './pagination'
import type { ListPage } from './types'
import { ADMIN_ENDPOINTS } from './endpoints'
import { createApproval, type ApprovalRecord } from './admin'

/**
 * Wave 1 operations API — Assets, institution creation filing, KYB
 * approval, onboarding decisions.
 *
 * Contracts verified against SupaCore/backend main (12eeb175, Wave 0 BFF surfaces):
 * - Assets: GET/POST /api/v1/admin/assets (Wave 0 BFF → asset-registry). Create body is the Asset record: symbol, name, assetClass,
 *   jurisdiction, issuerId, denomination (ISO 4217 alpha-3, required
 *   at registration — backend PR #239), maxSupply (minor-unit cap, > 0),
 *   representations[{blockchain, contractRef, decimals}] — decimals is
 *   the representation precision the Issuer BFF reads back, distinct
 *   from the denomination currency. Assets registered before
 *   denomination was recorded read back with it absent/null; no value
 *   is ever derived from the symbol or decimals.
 * - Asset denomination update (existing asset): PUT
 *   /api/v1/admin/assets/{id} with {denomination} only — partial
 *   mutable-field update, symbol/issuer/status preserved server-side,
 *   never a new asset. Files a pending approval (202, kind
 *   `asset-update`, action `update`, payload = proposed asset record);
 *   a distinct checker decides via the asset approvals queue below.
 *   Empty denomination never clears a recorded one.
 * - Asset suspend/resume: POST /api/v1/admin/assets/{id}/suspend|resume files
 *   a pending independent approval (202, CR-02); nothing changes until
 *   a distinct approver decides.
 * - Mint/redeem: POST /api/v1/issuance/mint|redeem with
 *   {issuerId, assetId, amount (minor), fromAccountId, toAccountId,
 *   currency} + mandatory Idempotency-Key. Staff direct mint/redeem is
 *   denied by design (B2: gateway issuer-role group + strict service
 *   matrix) — this is a filing surface; a 403 is surfaced plainly and
 *   the issuer executes in the Issuer Portal.
 * - Institution create: dual-control filing only. POST
 *   /api/v1/admin/approvals action `institution.create`, payload
 *   {name, legalName, jurisdiction}; the BFF effect creates the
 *   institution after a second admin approves. Nothing is created by
 *   the filing itself.
 * - KYB approve: retired in Admin (Compliance Console dual-control decision is canonical)
 *   with optional {expiresAt} (RFC 3339). BFF admits admin or
 *   compliance; compliance-engine re-checks its own RBAC.
 * - Onboarding: create {institutionId}, submit, decide
 *   {actor, reason} (reason required for reject/request-changes),
 *   complete step {completedBy, evidence}, all under
 *   /api/v1/admin/onboarding (Wave 0 BFF).
 */

export type AssetRepresentation = {
  blockchain: string
  contractRef: string
  decimals: number
}

export type AssetRecord = {
  id: string
  symbol: string
  name: string
  assetClass?: string
  jurisdiction?: string
  issuerId?: string
  /**
   * ISO 4217 alpha-3 denomination currency recorded in the registry.
   * Absent/null on assets registered before it was recorded — render
   * "not recorded", never a guessed currency.
   */
  denomination?: string | null
  /** Authorised supply cap in minor units. */
  maxSupply?: number
  /** Supply position in minor units, when the registry reports it. */
  circulatingSupply?: number | null
  totalSupply?: number | null
  mintedTotal?: number | null
  redeemedTotal?: number | null
  status?: string
  createdAt?: string
  representations?: AssetRepresentation[] | null
  /**
   * Issuer authorisation summary when the asset list embeds it.
   * `null` means the backend reported none filed; absent means not
   * reported in the list — the detail readback decides, and an
   * unavailable readback is never shown as "none".
   */
  issuerAuthorisation?: IssuerAuthorisationRecord | null
}

/** Representation decimals recorded on the asset, default 2. */
export function assetDecimals(asset: AssetRecord): number {
  const decimals = asset.representations?.[0]?.decimals
  return typeof decimals === 'number' && decimals >= 0 ? decimals : 2
}

export function fetchAssets(): Promise<AssetRecord[]> {
  return fetchAssetsPage().then((result) => result.items)
}

/** Assets with envelope: meta.summary total/byStatus/byAssetClass
 * are full-set counts beyond the returned page. */
export function fetchAssetsPage(): Promise<ListPage<AssetRecord>> {
  return getList<AssetRecord>(
    ADMIN_ENDPOINTS.assets.path,
    buildListQuery({ page: 1, pageSize: 100 }),
  )
}

/**
 * ISO 4217 alpha-3 denomination check, mirroring the registry
 * (backend PR #239): exactly three uppercase letters. Lowercase is
 * rejected, not silently normalised, so the stored value is exactly
 * what the registrant declared.
 */
export function isValidDenomination(value: string): boolean {
  return /^[A-Z]{3}$/.test(value)
}

export function createAsset(
  body: {
    symbol: string
    name: string
    assetClass: string
    jurisdiction: string
    issuerId: string
    /** ISO 4217 alpha-3 denomination currency, required by the registry. */
    denomination: string
    /** Supply cap in minor units (converted from the major-unit input). */
    maxSupply: number
    decimals: number
  },
  options: { idempotencyKey?: string } = {},
): Promise<AssetRecord> {
  if (!isValidDenomination(body.denomination)) {
    return Promise.reject(
      new Error('Denomination is required and must be an ISO 4217 alpha-3 code (e.g. USD).'),
    )
  }
  return post<AssetRecord>(
    ADMIN_ENDPOINTS.assets.path,
    {
      symbol: body.symbol,
      name: body.name,
      assetClass: body.assetClass,
      jurisdiction: body.jurisdiction,
      issuerId: body.issuerId,
      denomination: body.denomination,
      maxSupply: body.maxSupply,
      representations: [
        { blockchain: 'internal-ledger', contractRef: body.symbol, decimals: body.decimals },
      ],
    },
    { idempotencyKey: options.idempotencyKey },
  )
}

/**
 * File a denomination change on an EXISTING asset (maker step).
 * PUT partial update — no asset is created and nothing changes until
 * a distinct checker approves the pending `asset-update` approval.
 */
export function fileAssetDenominationUpdate(
  id: string,
  denomination: string,
  options: { idempotencyKey?: string } = {},
): Promise<unknown> {
  if (!isValidDenomination(denomination)) {
    return Promise.reject(
      new Error('Denomination must be an ISO 4217 alpha-3 code (e.g. USD).'),
    )
  }
  return put(ADMIN_ENDPOINTS.assetUpdate(id).path, { denomination }, options)
}

/** Files a pending approval (202); the asset is NOT suspended yet. */
export function fileAssetSuspend(
  id: string,
  reason: string,
  options: { idempotencyKey?: string } = {},
): Promise<unknown> {
  return post(ADMIN_ENDPOINTS.assetSuspend(id).path, { reason }, options)
}

/** Files a pending approval (202); the asset is NOT resumed yet. */
export function fileAssetResume(
  id: string,
  reason: string,
  options: { idempotencyKey?: string } = {},
): Promise<unknown> {
  return post(ADMIN_ENDPOINTS.assetResume(id).path, { reason }, options)
}

export type AssetApproval = {
  id: string
  kind?: string
  resourceId?: string
  action?: string
  maker?: string
  status?: string
  createdAt?: string
  /**
   * Proposed record: full asset shape for `asset-update` filings,
   * the issuer authorisation record for `issuer-authorisation`
   * filings. Banking details may ride the payload for the checker
   * backend-side; the UI only ever shows them masked.
   */
  payload?: {
    denomination?: string
    name?: string
    symbol?: string
    legalEntity?: string
    licence?: string
    authorisedRepresentatives?: string[]
    custodian?: string
    bankingDetails?: string
    jurisdiction?: string
    status?: string
  } | null
}

/** Proposed denomination on a pending asset-update filing, if stated. */
export function approvalDenomination(approval: AssetApproval): string | null {
  const value = approval.payload?.denomination
  return typeof value === 'string' && isValidDenomination(value) ? value : null
}

export function fetchAssetApprovals(): Promise<AssetApproval[]> {
  return getArray<AssetApproval>(ADMIN_ENDPOINTS.assetApprovals.path)
}

export function decideAssetApproval(
  id: string,
  decision: 'approve' | 'reject',
  options: { idempotencyKey?: string } = {},
): Promise<unknown> {
  return post(ADMIN_ENDPOINTS.assetApprovalDecide(id, decision).path, {}, options)
}

export type IssuanceFiling = {
  issuerId: string
  assetId: string
  /** Amount in minor units (converted from the major-unit input). */
  amount: number
  fromAccountId: string
  toAccountId: string
  currency: string
}

export function fileMint(
  body: IssuanceFiling,
  options: { idempotencyKey: string },
): Promise<unknown> {
  return post(ADMIN_ENDPOINTS.issuanceMint.path, body, options)
}

export function fileRedeem(
  body: IssuanceFiling,
  options: { idempotencyKey: string },
): Promise<unknown> {
  return post(ADMIN_ENDPOINTS.issuanceRedeem.path, body, options)
}

/**
 * File an institution creation for checker approval. Returns the
 * PENDING approval; no institution exists until a second admin
 * approves it in Approvals.
 */
export function fileInstitutionCreate(
  body: {
    name: string
    legalName: string
    jurisdiction: string
    reason: string
    institutionType?: string
    contactName?: string
    contactEmail?: string
    registrationNumber?: string
    /**
     * Optional opening limit, already converted major -> minor by the
     * form. Recorded on the filing for the checker; limit enforcement
     * is Planned (no threshold endpoint yet), so approval does not
     * apply it today — the UI says so plainly.
     */
    openingLimit?: { currency: string; minor: number }
  },
  options: { idempotencyKey?: string } = {},
): Promise<ApprovalRecord> {
  return createApproval(
    {
      action: 'institution.create',
      targetType: 'institution',
      // The institution does not exist yet; the BFF effect mints its id
      // from the payload on approval. Target names the filing subject.
      targetId: body.name,
      reason: body.reason,
      payload: {
        name: body.name,
        legalName: body.legalName,
        jurisdiction: body.jurisdiction,
        ...(body.institutionType ? { institutionType: body.institutionType } : {}),
        ...(body.contactName ? { contactName: body.contactName } : {}),
        ...(body.contactEmail ? { contactEmail: body.contactEmail } : {}),
        ...(body.registrationNumber ? { registrationNumber: body.registrationNumber } : {}),
        ...(body.openingLimit
          ? {
              openingLimitCurrency: body.openingLimit.currency,
              openingLimitMinor: body.openingLimit.minor,
            }
          : {}),
      },
    },
    options,
  )
}

export type OnboardingCase = {
  id?: string
  onboardingId?: string
  institutionId?: string
  status?: string
  stage?: string
  steps?: { name?: string; status?: string; completed?: boolean }[] | null
  submittedAt?: string | null
  decidedBy?: string
  decisionReason?: string
  decidedAt?: string | null
  createdAt?: string
  updatedAt?: string
}

export function onboardingCaseId(record: OnboardingCase): string {
  return record.id ?? record.onboardingId ?? ''
}

export function createOnboardingCase(
  institutionId: string,
  options: { idempotencyKey?: string } = {},
): Promise<OnboardingCase> {
  return post<OnboardingCase>(ADMIN_ENDPOINTS.onboardingCreate.path, { institutionId }, options)
}

export function submitOnboardingCase(
  id: string,
  options: { idempotencyKey?: string } = {},
): Promise<OnboardingCase> {
  return post<OnboardingCase>(ADMIN_ENDPOINTS.onboardingSubmit(id).path, {}, options)
}

export function decideOnboardingCase(
  id: string,
  decision: 'approve' | 'reject' | 'request-changes',
  body: { actor: string; reason: string },
  options: { idempotencyKey?: string } = {},
): Promise<OnboardingCase> {
  return post<OnboardingCase>(ADMIN_ENDPOINTS.onboardingDecide(id, decision).path, body, options)
}

export function completeOnboardingStep(
  id: string,
  step: string,
  body: { completedBy: string; evidence: string },
  options: { idempotencyKey?: string } = {},
): Promise<OnboardingCase> {
  return post<OnboardingCase>(
    ADMIN_ENDPOINTS.onboardingStepComplete(id, step).path,
    body,
    options,
  )
}

/** Onboarding step set (certification-engine onboarding.go). */
export const ONBOARDING_STEPS = ['KYB', 'TECHNICAL', 'COMPLIANCE', 'CERTIFICATION'] as const

/* --- Issuer authorisation (maker-checker, per asset) --- */

/**
 * Lifecycle: a filed authorisation lands as ISSUER_PENDING after a
 * different checker approves the filing, then ISSUER_APPROVED
 * (approve-issuer) -> ACTIVE (activate-issuer) <-> SUSPENDED
 * (suspend-issuer / resume-issuer); RETIRED (retire-issuer) is
 * terminal. Every step files a pending approval (202) — filing
 * itself changes nothing.
 */
export type IssuerAuthorisationStatus =
  | 'ISSUER_PENDING'
  | 'ISSUER_APPROVED'
  | 'ACTIVE'
  | 'SUSPENDED'
  | 'RETIRED'

export type IssuerAuthorisationRecord = {
  assetId?: string
  legalEntity?: string
  licence?: string
  authorisedRepresentatives?: string[]
  custodian?: string
  /** Sensitive: the UI shows this masked only, never in full. */
  bankingDetails?: string
  jurisdiction?: string
  status?: string
  createdAt?: string
  updatedAt?: string
}

export type IssuerAuthorisationFiling = {
  legalEntity: string
  licence: string
  authorisedRepresentatives: string[]
  custodian: string
  bankingDetails: string
  jurisdiction: string
}

export type IssuerTransitionAction =
  | 'approve-issuer'
  | 'activate-issuer'
  | 'suspend-issuer'
  | 'resume-issuer'
  | 'retire-issuer'

/** Plain-English status label; unknown values are humanised, never guessed. */
export function issuerStatusLabel(status: string | null | undefined): string {
  switch ((status ?? '').toUpperCase()) {
    case 'ISSUER_PENDING':
      return 'Pending issuer approval'
    case 'ISSUER_APPROVED':
      return 'Issuer approved'
    case 'ACTIVE':
      return 'Active'
    case 'SUSPENDED':
      return 'Suspended'
    case 'RETIRED':
      return 'Retired'
    case '':
      return 'Status not reported'
    default:
      return status!
        .toLowerCase()
        .replace(/[_-]+/g, ' ')
        .replace(/^\w/, (c) => c.toUpperCase())
  }
}

/**
 * Column label from the embedded summary. Absent summary is "not
 * reported" (open details for the readback) — only an explicit
 * backend `null` reads as none filed.
 */
export function issuerAuthorisationColumnLabel(asset: AssetRecord): string {
  if (asset.issuerAuthorisation === null) return 'None filed'
  const status = asset.issuerAuthorisation?.status
  if (status) return issuerStatusLabel(status)
  if (asset.issuerAuthorisation) return 'Filed — status not reported'
  return 'Not reported — open details'
}

/** Transition filings available from a status, in plain English. */
export function issuerTransitionsForStatus(
  status: string | null | undefined,
): { action: IssuerTransitionAction; label: string }[] {
  switch ((status ?? '').toUpperCase()) {
    case 'ISSUER_PENDING':
      return [{ action: 'approve-issuer', label: 'Approve issuer' }]
    case 'ISSUER_APPROVED':
      return [
        { action: 'activate-issuer', label: 'Activate' },
        { action: 'retire-issuer', label: 'Retire' },
      ]
    case 'ACTIVE':
      return [
        { action: 'suspend-issuer', label: 'Suspend' },
        { action: 'retire-issuer', label: 'Retire' },
      ]
    case 'SUSPENDED':
      return [
        { action: 'resume-issuer', label: 'Resume' },
        { action: 'retire-issuer', label: 'Retire' },
      ]
    default:
      return []
  }
}

/** Representatives typed as a comma- or newline-separated list. */
export function parseRepresentatives(input: string): string[] {
  return input
    .split(/[,\n]/)
    .map((name) => name.trim())
    .filter((name) => name.length > 0)
}

/**
 * Banking details are never shown in full: at most the last four
 * characters, so a checker can tell a record is on file without
 * the console displaying the account details.
 */
export function maskBankingDetails(value: string | null | undefined): string {
  const compact = (value ?? '').replace(/\s+/g, '')
  if (!compact) return 'Not recorded'
  if (compact.length < 8) return 'Recorded — hidden for safety'
  return `•••• ${compact.slice(-4)} (hidden for safety)`
}

/**
 * Readback for one asset. 404 means no record has been filed and
 * resolves `null`; every other failure throws so the UI can show
 * "unavailable" — unavailable is never the same as none.
 */
export async function fetchIssuerAuthorisation(
  assetId: string,
): Promise<IssuerAuthorisationRecord | null> {
  try {
    return await get<IssuerAuthorisationRecord>(
      ADMIN_ENDPOINTS.issuerAuthorisation(assetId).path,
    )
  } catch (error) {
    if (isApiError(error) && error.status === 404) return null
    throw error
  }
}

/**
 * File an issuer authorisation (maker step). All fields are
 * required; nothing is invented or defaulted. Returns the pending
 * approval (202) — the record lands as ISSUER_PENDING only after a
 * different checker approves it in Pending asset approvals.
 */
export function fileIssuerAuthorisation(
  assetId: string,
  body: IssuerAuthorisationFiling,
  options: { idempotencyKey?: string } = {},
): Promise<unknown> {
  const cleaned: IssuerAuthorisationFiling = {
    legalEntity: body.legalEntity.trim(),
    licence: body.licence.trim(),
    authorisedRepresentatives: body.authorisedRepresentatives
      .map((name) => name.trim())
      .filter((name) => name.length > 0),
    custodian: body.custodian.trim(),
    bankingDetails: body.bankingDetails.trim(),
    jurisdiction: body.jurisdiction.trim(),
  }
  if (
    !cleaned.legalEntity ||
    !cleaned.licence ||
    cleaned.authorisedRepresentatives.length === 0 ||
    !cleaned.custodian ||
    !cleaned.bankingDetails ||
    !cleaned.jurisdiction
  ) {
    return Promise.reject(
      new Error(
        'Legal entity, licence, at least one authorised representative, custodian, banking details and jurisdiction are all required.',
      ),
    )
  }
  return post(ADMIN_ENDPOINTS.issuerAuthorisation(assetId).path, cleaned, options)
}

/** File one lifecycle transition for checker approval (202). */
export function fileIssuerTransition(
  assetId: string,
  action: IssuerTransitionAction,
  options: { idempotencyKey?: string } = {},
): Promise<unknown> {
  return post(ADMIN_ENDPOINTS.issuerAuthorisationTransition(assetId, action).path, {}, options)
}

/** Why the Approve button is disabled for the maker. Exact copy. */
export const SELF_APPROVAL_REASON = 'You filed this — a different checker must approve'

/**
 * Maker-checker self-approval check: the signed-in user filed this
 * approval, so they cannot approve it (rejecting stays allowed).
 * Unknown maker or unknown user never blocks on a guess — the
 * backend still enforces separation.
 */
export function isSelfApproval(
  approval: Pick<AssetApproval, 'maker'>,
  sessionSub: string | null | undefined,
): boolean {
  return Boolean(sessionSub && approval.maker && approval.maker === sessionSub)
}

const ISSUER_ACTION_LABELS: Record<string, string> = {
  file: 'Issuer authorisation filed',
  'approve-issuer': 'Approve issuer',
  'activate-issuer': 'Activate issuer',
  'suspend-issuer': 'Suspend issuer',
  'resume-issuer': 'Resume issuer',
  'retire-issuer': 'Retire issuer',
}

/**
 * Plain-English label for a pending asset approval, with a payload
 * summary for issuer-authorisation filings. Banking details are
 * masked here too — the full value never reaches the queue UI.
 */
export function assetApprovalLabel(
  approval: AssetApproval,
  asset?: Pick<AssetRecord, 'name' | 'symbol' | 'denomination'> | null,
): string {
  const assetLabel = asset ? `${asset.name} (${asset.symbol})` : 'asset'
  if (approval.kind === 'issuer-authorisation') {
    const actionLabel =
      ISSUER_ACTION_LABELS[approval.action ?? ''] ?? 'Issuer authorisation change'
    const payload = approval.payload
    const summary = payload
      ? [
          payload.legalEntity,
          payload.licence ? `licence ${payload.licence}` : null,
          payload.jurisdiction,
          payload.custodian ? `custodian ${payload.custodian}` : null,
          payload.authorisedRepresentatives?.length
            ? `representatives ${payload.authorisedRepresentatives.join(', ')}`
            : null,
          payload.bankingDetails
            ? `banking ${maskBankingDetails(payload.bankingDetails)}`
            : null,
        ]
          .filter(Boolean)
          .join(' · ')
      : ''
    return summary
      ? `${actionLabel} — ${assetLabel} · ${summary}`
      : `${actionLabel} — ${assetLabel}`
  }
  const proposed = approval.kind === 'asset-update' ? approvalDenomination(approval) : null
  if (proposed) {
    return `Denomination change to ${proposed} — ${assetLabel} (currently ${asset?.denomination ?? 'not recorded'})`
  }
  const action = (approval.action ?? 'change').replace(/[_-]+/g, ' ')
  return `${action.charAt(0).toUpperCase()}${action.slice(1)} — ${assetLabel}`
}
