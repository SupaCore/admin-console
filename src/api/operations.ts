import { getArray, post } from './client'
import { ADMIN_ENDPOINTS } from './endpoints'
import { createApproval, type ApprovalRecord } from './admin'

/**
 * Wave 1 operations API — Assets, institution creation filing, KYB
 * approval, onboarding decisions.
 *
 * Contracts verified against SupaCore/backend main (12eeb175, Wave 0 BFF surfaces):
 * - Assets: GET/POST /api/v1/admin/assets (Wave 0 BFF → asset-registry). Create body is the Asset record: symbol, name, assetClass,
 *   jurisdiction, issuerId, maxSupply (minor-unit cap, > 0),
 *   representations[{blockchain, contractRef, decimals}] — decimals is
 *   the asset denomination the Issuer BFF reads back.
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
 * - KYB approve: POST /api/v1/admin/compliance/kyb/{institutionId}/approve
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
}

/** Denomination (decimals) recorded on the asset, default 2. */
export function assetDecimals(asset: AssetRecord): number {
  const decimals = asset.representations?.[0]?.decimals
  return typeof decimals === 'number' && decimals >= 0 ? decimals : 2
}

export function fetchAssets(): Promise<AssetRecord[]> {
  return getArray<AssetRecord>(`${ADMIN_ENDPOINTS.assets.path}?pageSize=100`)
}

export function createAsset(
  body: {
    symbol: string
    name: string
    assetClass: string
    jurisdiction: string
    issuerId: string
    /** Supply cap in minor units (converted from the major-unit input). */
    maxSupply: number
    decimals: number
  },
  options: { idempotencyKey?: string } = {},
): Promise<AssetRecord> {
  return post<AssetRecord>(
    ADMIN_ENDPOINTS.assets.path,
    {
      symbol: body.symbol,
      name: body.name,
      assetClass: body.assetClass,
      jurisdiction: body.jurisdiction,
      issuerId: body.issuerId,
      maxSupply: body.maxSupply,
      representations: [
        { blockchain: 'internal-ledger', contractRef: body.symbol, decimals: body.decimals },
      ],
    },
    { idempotencyKey: options.idempotencyKey },
  )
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

export function approveKyb(
  institutionId: string,
  expiresAt: string | null,
  options: { idempotencyKey?: string } = {},
): Promise<unknown> {
  return post(
    ADMIN_ENDPOINTS.kybApprove(institutionId).path,
    expiresAt ? { expiresAt } : {},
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
