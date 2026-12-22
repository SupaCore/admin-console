import type { InstitutionSummary, OnboardingCase } from '../api'

/**
 * KYB status for display and filtering. An explicit backend
 * `kybStatus` always wins. When the backend has not enriched the
 * row yet, derive a display fallback from the institution status
 * so the list, filter and detail agree instead of showing blank:
 * PENDING_KYB → PENDING, ACTIVE alone never invents approval, SUSPENDED → SUSPENDED.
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

/**
 * Institution display name (rewalk23 defect 3): a blank name, a
 * UUID, or the institution's own id is not a name and must never
 * be shown as one. Fall back to the legal name, then say plainly
 * that the institution is unnamed (the backend owes `name` on
 * GET /api/v1/admin/institutions for such a row).
 */
const UUID_LIKE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export function isUuidLike(value: string | null | undefined): boolean {
  return UUID_LIKE.test((value ?? '').trim())
}
export function cleanDisplayName(
  value: string | null | undefined,
  ownIds: Array<string | null | undefined> = [],
): string | undefined {
  const name = value?.trim()
  if (!name || isUuidLike(name)) return undefined
  if (ownIds.some((id) => id?.trim() && id.trim() === name)) return undefined
  return name
}
export function institutionDisplayName(row: {
  name?: string | null
  legalName?: string | null
  id?: string | null
  institutionId?: string | null
}): string {
  const ids = [row.id, row.institutionId]
  return (
    cleanDisplayName(row.name, ids) ??
    cleanDisplayName(row.legalName, ids) ??
    'Unnamed institution'
  )
}

/** Clean KYB approval (either spelling); expiry is checked separately. */
export function isApprovedKyb(status: string | null | undefined): boolean {
  return ['APPROVED', 'KYB_APPROVED'].includes(
    (status ?? '').trim().toUpperCase().replace(/[\s-]+/g, '_'),
  )
}

/**
 * Pending-KYB count from a summary `kybByStatus` group, matching
 * the row definition exactly: every state `deriveKybStatus`
 * canonicalises to PENDING (pending_kyb / draft / in_review /
 * changes_requested / under_review / pending_approval /
 * submitted), plus waiting and additional-info. The narrower
 * shared helper misses the undecided onboarding spellings, which
 * made headers undercount the pending rows beneath them
 * (rewalk23 defects 4/10). Undefined when the group is absent.
 */
const PENDING_KYB_GROUP_KEYS = new Set([
  'pending', 'pending_kyb', 'draft', 'in_review', 'changes_requested',
  'under_review', 'pending_approval', 'submitted', 'waiting',
  'additional_info_required', 'additional_info',
])
export function pendingKybGroupCount(
  group: Record<string, number> | null | undefined,
): number | undefined {
  if (!group || typeof group !== 'object') return undefined
  let total = 0
  for (const [key, value] of Object.entries(group)) {
    const normalised = key.trim().toLowerCase().replace(/[\s-]+/g, '_')
    if (PENDING_KYB_GROUP_KEYS.has(normalised) && typeof value === 'number') {
      total += value
    }
  }
  return total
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
        name: institutionDisplayName(row),
        legalName: cleanDisplayName(row.legalName, [row.id, row.institutionId]),
        jurisdiction: row.jurisdiction,
        institutionStatus: row.status,
        institutionType: row.institutionType,
        contactName: row.contactName,
        contactEmail: row.contactEmail,
        registrationNumber: row.registrationNumber,
        // No explicit KYB field on the institution row: the latest
        // onboarding case is the decision record the BFF derives
        // kybStatus from, so mirror it here. Without this an
        // ACTIVE institution with an APPROVED case (and a
        // PENDING_KYB one likewise) showed WAITING/PENDING in the
        // list and header counts while its detail said approved
        // (rewalk23 defect 4). An explicit row field still wins.
        kybStatus: row.kybStatus?.trim()
          ? deriveKybStatus(row)
          : record?.status?.trim() &&
              !NOT_ONBOARDED_STATES.has(record.status.trim().toUpperCase()) &&
              // An undecided case never overrides a KYB_APPROVED
              // lifecycle; a decided case always speaks for itself.
              ((row.status ?? '').trim().toUpperCase() !== 'KYB_APPROVED' ||
                isApprovedKyb(record.status) ||
                ['REJECTED', 'EXPIRED', 'SUSPENDED'].includes(
                  record.status.trim().toUpperCase(),
                ))
            ? deriveKybStatus({ kybStatus: record.status })
            : deriveKybStatus(row),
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
  APPROVED: 'KYB approved', KYB_APPROVED: 'KYB approved',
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
 * Activation gate: an institution may be activated only from lifecycle
 * KYB_APPROVED (the filing gate 409s otherwise, even when the KYB record
 * already says approved) and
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
  return status === 'KYB_APPROVED' && kyb !== 'REJECTED'
}
export function activationReason(row: {
  status?: string | null; institutionStatus?: string | null; kybStatus?: string | null
}): string {
  const status = (row.status ?? row.institutionStatus ?? '').trim().toUpperCase()
  if (status === 'ACTIVE') return 'Already active.'
  if (canActivateInstitution(row)) return ''
  // KYB approved is not ACTIVE, and the two must never be blurred:
  // if the KYB record says approved but the lifecycle has not
  // reached KYB approved, say exactly that instead of claiming
  // KYB approval is still missing under a "KYB approved" badge.
  if (isApprovedKyb(row.kybStatus)) {
    return `KYB is approved, but this institution is not yet marked ready to activate — now ${lifecycleLabel(status || row.kybStatus).toLowerCase()}. It is not active.`
  }
  return `Activation needs KYB approved first — now ${lifecycleLabel(status || row.kybStatus).toLowerCase()}.`
}
