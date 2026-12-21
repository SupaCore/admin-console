import type { InstitutionSummary, OnboardingCase } from '../api'

/**
 * KYB status for display and filtering. An explicit backend
 * `kybStatus` always wins. When the backend has not enriched the
 * row yet, derive a display fallback from the institution status
 * so the list, filter and detail agree instead of showing blank:
 * PENDING_KYB → PENDING, ACTIVE → APPROVED, SUSPENDED → SUSPENDED.
 * Expiry is never derived — it only comes from a real field.
 *
 * An explicit value is canonicalised the same way: a row whose
 * explicit `kybStatus` is `"PENDING_KYB"` (the institution-status
 * spelling) would otherwise show a "Pending KYB" row badge while
 * the summary count and the KYB filter (which match PENDING) miss the
 * row entirely. Every consumer — row, filter, summary — must go
 * through this one derivation so they can never disagree.
 *
 * The same applies to the undecided onboarding states. The BFF
 * derives kybStatus from the latest onboarding case, and older
 * backends pass that state through verbatim (DRAFT / IN_REVIEW /
 * CHANGES_REQUESTED): live, that made the header say "2 of 25
 * pending KYB" above 22 Pending KYB rows — only the rows with no
 * onboarding case yet derived PENDING. Undecided onboarding is
 * pending KYB; the onboarding state itself is carried separately
 * (`onboardingStatus`), so canonicalising loses nothing. Decided
 * states (APPROVED / REJECTED / EXPIRED / SUSPENDED) never fold
 * into pending.
 */
const PENDING_KYB_STATES = new Set(['PENDING_KYB', 'DRAFT', 'IN_REVIEW', 'CHANGES_REQUESTED', 'UNDER_REVIEW', 'PENDING_APPROVAL', 'SUBMITTED'])
function canonicalKybStatus(value: string): string {
  const normalised = value.trim().toUpperCase().replace(/[\s-]+/g, '_')
  return PENDING_KYB_STATES.has(normalised) ? 'PENDING' : normalised
}
export function deriveKybStatus(row: {
  kybStatus?: string | null
  status?: string | null
  institutionStatus?: string | null
}): string | undefined {
  const explicit = row.kybStatus?.trim()
  if (explicit) return canonicalKybStatus(explicit)
  switch ((row.status ?? row.institutionStatus ?? '').trim().toUpperCase()) {
    case 'PENDING_KYB':
    case 'PENDING':
    case 'IN_REVIEW':
      return 'PENDING'
    case 'KYB_APPROVED':
      return 'KYB_APPROVED'
    case 'ACTIVE':
      // ACTIVE is lifecycle, not a KYB decision: with no explicit
      // KYB record the institution is backfill-waiting. Approval
      // is never invented from ACTIVE.
      return 'WAITING'
    case 'SUSPENDED':
      return 'SUSPENDED'
    default:
      return undefined
  }
}

export type KybAction = 'view' | 'onboard' | 'activate'

/**
 * The one next action for a submission: an active institution
 * with approved KYB needs no decision (View); an onboarded
 * institution awaiting a decision gets Approve; an institution
 * with no onboarding case that is not active gets Onboard.
 */
export function kybAction(row: {
  institutionStatus?: string | null
  kybStatus?: string | null
  onboarded: boolean
}): KybAction {
  const status = (row.institutionStatus ?? '').trim().toUpperCase()
  if (status === 'ACTIVE') return 'view'
  if (canActivateInstitution({ status, kybStatus: row.kybStatus })) return 'activate'
  // KYB approval is the Compliance Console dual-control decision;
  // Admin never approves KYB. Onboarded = decision lives there.
  if (row.onboarded) return 'view'
  return 'onboard'
}

/** Expiry warning state from a real expiry date only. */
export function kybExpiryState(
  expiresAt: string | null | undefined,
  expiredFlag?: boolean,
  now: number = Date.now(),
): 'expired' | 'expiring' | null {
  if (expiredFlag) return 'expired'
  if (!expiresAt) return null
  const expiry = new Date(expiresAt).getTime()
  if (Number.isNaN(expiry)) return null
  if (expiry < now) return 'expired'
  if (expiry - now <= 30 * 24 * 60 * 60 * 1000) return 'expiring'
  return null
}

/**
 * One KYB/KYC submission per institution: the institution record
 * merged with its latest onboarding case, when one exists.
 * `onboarded` means an onboarding case exists for the
 * institution (or the backend reports an onboarding status that
 * implies one) — the detail page then offers Approve; without a
 * case it offers Onboard, and an active/approved institution
 * offers only View.
 */
export type KybSubmission = {
  institutionId: string
  name: string
  legalName?: string
  jurisdiction?: string
  institutionStatus?: string
  institutionType?: string
  contactName?: string
  contactEmail?: string
  registrationNumber?: string
  kybStatus?: string
  kybExpiresAt?: string | null
  kybExpired?: boolean
  onboardingStatus?: string
  submittedAt?: string | null
  decidedBy?: string
  decisionReason?: string
  decidedAt?: string | null
  createdAt?: string
  onboarding: OnboardingCase | null
  onboarded: boolean
}

const NOT_ONBOARDED_STATES = new Set(['', 'NOT_STARTED', 'NOT_ONBOARDED', 'NONE'])

export function mergeSubmissions(
  institutions: InstitutionSummary[],
  onboarding: OnboardingCase[],
): KybSubmission[] {
  const latestByInstitution = new Map<string, OnboardingCase>()
  for (const record of onboarding) {
    if (!record.institutionId) continue
    const existing = latestByInstitution.get(record.institutionId)
    const stamp = record.updatedAt ?? record.createdAt ?? ''
    const existingStamp = existing?.updatedAt ?? existing?.createdAt ?? ''
    if (!existing || stamp >= existingStamp) latestByInstitution.set(record.institutionId, record)
  }
  return institutions
    .map((row) => {
      const institutionId = row.institutionId ?? row.id
      const record = latestByInstitution.get(institutionId) ?? null
      const onboardingStatus = row.onboardingStatus ?? record?.status
      return {
        institutionId,
        name: row.name ?? institutionId,
        legalName: row.legalName,
        jurisdiction: row.jurisdiction,
        institutionStatus: row.status,
        institutionType: row.institutionType,
        contactName: row.contactName,
        contactEmail: row.contactEmail,
        registrationNumber: row.registrationNumber,
        kybStatus: deriveKybStatus(row),
        kybExpiresAt: row.kybExpiresAt,
        kybExpired: row.kybExpired,
        onboardingStatus,
        submittedAt:
          record?.submittedAt ?? record?.createdAt ??
          (row as { kybSubmittedAt?: string | null }).kybSubmittedAt ?? null,
        decidedBy:
          record?.decidedBy ??
          (row as { kybDecidedBy?: string }).kybDecidedBy,
        decisionReason: record?.decisionReason,
        decidedAt:
          record?.decidedAt ??
          (row as { kybDecidedAt?: string | null }).kybDecidedAt ?? null,
        createdAt: row.createdAt,
        onboarding: record,
        onboarded:
          record != null ||
          !NOT_ONBOARDED_STATES.has((onboardingStatus ?? '').trim().toUpperCase()),
      }
    })
    .sort((a, b) => a.name.localeCompare(b.name))
}

export function defaultKybExpiry(): string {
  const date = new Date()
  date.setDate(date.getDate() + 365)
  return date.toISOString().slice(0, 10)
}

/**
 * Plain lifecycle labels — the only wording KYB/institution screens show.
 * Raw codes (KYB_APPROVED, CHANGES_REQUESTED, approved_sync_failed…) never
 * reach the page; unknown codes say so instead of leaking backend terms.
 */
const LIFECYCLE_LABELS: Record<string, string> = {
  NOT_STARTED: 'Not started', NOT_ONBOARDED: 'Not started', NONE: 'Not started',
  DRAFT: 'Not submitted yet',
  PENDING: 'Waiting for review', PENDING_KYB: 'Pending KYB',
  SUBMITTED: 'Waiting for review',
  IN_REVIEW: 'In review',
  INFO_REQUESTED: 'More information needed',
  INFORMATION_REQUESTED: 'More information needed',
  CHANGES_REQUESTED: 'More information needed',
  EDD: 'Extra checks needed (EDD)', EDD_REQUIRED: 'Extra checks needed (EDD)',
  ENHANCED_DUE_DILIGENCE: 'Extra checks needed (EDD)',
  WAITING: 'Waiting — no KYB decision yet',
  ADDITIONAL_INFO_REQUIRED: 'More information needed',
  UNDER_REVIEW: 'In review', PENDING_APPROVAL: 'Waiting for approval',
  APPROVED: 'KYB approved', KYB_APPROVED: 'KYB approved — ready to activate',
  APPROVED_SYNC_FAILED: 'KYB approved — sync failed',
  REJECTED: 'Rejected', EXPIRED: 'Expired', SUSPENDED: 'Suspended',
  ACTIVE: 'Active',
}
export function lifecycleLabel(
  status: string | null | undefined,
  institutionStatus?: string | null,
): string {
  const key = (status ?? '').trim().toUpperCase().replace(/[\s-]+/g, '_')
  if (
    (key === 'KYB_APPROVED' || key === 'APPROVED') &&
    (institutionStatus ?? '').trim().toUpperCase() === 'ACTIVE'
  ) {
    return 'KYB approved'
  }
  return LIFECYCLE_LABELS[key] ?? 'Status unknown'
}

/**
 * Activation gate: an institution may be activated only from KYB_APPROVED
 * (institution lifecycle state, or the KYB record carrying that state) and
 * never when already ACTIVE. The backend enforces the same gate; this stops
 * the button offering what the lifecycle cannot take. Reinstatement from
 * SUSPENDED is a separate path and is not activation.
 */
export function canActivateInstitution(row: {
  status?: string | null; institutionStatus?: string | null; kybStatus?: string | null
}): boolean {
  const status = (row.status ?? row.institutionStatus ?? '').trim().toUpperCase()
  const kyb = (row.kybStatus ?? '').trim().toUpperCase().replace(/[\s-]+/g, '_')
  if (['ACTIVE', 'SUSPENDED', 'REJECTED'].includes(status)) return false
  if (['REJECTED', 'EXPIRED', 'SUSPENDED'].includes(kyb)) return false
  return status === 'KYB_APPROVED' || kyb === 'KYB_APPROVED'
}
export function activationReason(row: {
  status?: string | null; institutionStatus?: string | null; kybStatus?: string | null
}): string {
  const status = (row.status ?? row.institutionStatus ?? '').trim().toUpperCase()
  if (status === 'ACTIVE') return 'Already active.'
  if (canActivateInstitution(row)) return ''
  return `Activation needs KYB approved first — now ${lifecycleLabel(status || row.kybStatus).toLowerCase()}.`
}
