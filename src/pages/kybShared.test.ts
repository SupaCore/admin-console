import { describe, expect, it } from 'vitest'
import { deriveKybStatus, kybAction, kybExpiryState, mergeSubmissions, resolveInstitutionDisplay } from './kybShared'

describe('deriveKybStatus', () => {
  it('explicit backend kybStatus wins over institution status', () => {
    expect(deriveKybStatus({ kybStatus: 'rejected', status: 'ACTIVE' })).toBe('REJECTED')
  })

  it('canonicalises an explicit PENDING_KYB to PENDING so counts and filters match the row', () => {
    // Regression: rows with kybStatus "PENDING_KYB" showed a
    // "Pending KYB" badge but were missed by the PENDING summary
    // count and filter.
    expect(deriveKybStatus({ kybStatus: 'PENDING_KYB', status: 'PENDING_KYB' })).toBe('PENDING')
    expect(deriveKybStatus({ kybStatus: 'pending-kyb' })).toBe('PENDING')
    expect(deriveKybStatus({ kybStatus: ' pending ' })).toBe('PENDING')
    expect(deriveKybStatus({ status: 'PENDING' })).toBe('PENDING')
  })

  it('canonicalises undecided onboarding states to PENDING', () => {
    // Regression (live, 16 Dec 2026): header said "2 of 25 pending
    // KYB" above 22 Pending KYB rows. The backend BFF derives
    // kybStatus from the latest onboarding case verbatim
    // (kybStatusFor), so undecided cases arrive as DRAFT /
    // IN_REVIEW / CHANGES_REQUESTED — only the 2 rows with no case
    // (derived PENDING) were counted. Undecided is pending KYB;
    // the onboarding state itself stays available separately
    // (onboardingStatus), so no information is lost.
    for (const kybStatus of ['DRAFT', 'IN_REVIEW', 'CHANGES_REQUESTED', 'in-review', ' changes requested ']) {
      expect(deriveKybStatus({ kybStatus, status: 'PENDING_KYB' })).toBe('PENDING')
    }
    // Decided states are never folded into pending.
    expect(deriveKybStatus({ kybStatus: 'APPROVED', status: 'PENDING_KYB' })).toBe('APPROVED')
    expect(deriveKybStatus({ kybStatus: 'REJECTED', status: 'PENDING_KYB' })).toBe('REJECTED')
    expect(deriveKybStatus({ kybStatus: 'EXPIRED', status: 'ACTIVE' })).toBe('EXPIRED')
  })

  it('falls back to institution status when the backend field is absent', () => {
    expect(deriveKybStatus({ status: 'PENDING_KYB' })).toBe('PENDING')
    expect(deriveKybStatus({ status: 'ACTIVE' })).toBe('WAITING') // approval never invented from ACTIVE
    expect(deriveKybStatus({ status: 'SUSPENDED' })).toBe('SUSPENDED')
    expect(deriveKybStatus({ status: 'DRAFT' })).toBeUndefined()
    expect(deriveKybStatus({})).toBeUndefined()
  })
})

describe('kybAction', () => {
  it('active + approved is View, never Approve or Onboard', () => {
    expect(kybAction({ institutionStatus: 'ACTIVE', kybStatus: 'APPROVED', onboarded: true })).toBe('view')
    expect(kybAction({ institutionStatus: 'ACTIVE', onboarded: false })).toBe('view')
  })

  it('onboarded but not approved is View (KYB decision in Compliance Console); not onboarded is Onboard', () => {
    expect(kybAction({ institutionStatus: 'PENDING_KYB', onboarded: true })).toBe('view')
    expect(kybAction({ institutionStatus: 'PENDING_KYB', onboarded: false })).toBe('onboard')
  })
})

describe('mergeSubmissions', () => {
  it('carries derived KYB, contact fields and decision record', () => {
    const [row] = mergeSubmissions(
      [
        {
          id: 'inst_a',
          name: 'Bank A',
          status: 'PENDING_KYB',
          institutionType: 'bank',
          contactName: 'Adaeze Okafor',
          contactEmail: 'ops@banka.example',
          registrationNumber: 'RC123',
          createdAt: '2026-11-01T00:00:00Z',
        },
      ],
      [
        {
          id: 'ob_1',
          institutionId: 'inst_a',
          status: 'IN_REVIEW',
          submittedAt: '2026-11-02T00:00:00Z',
          decidedBy: 'checker-1',
          decisionReason: 'Documents verified',
          decidedAt: '2026-11-03T00:00:00Z',
          createdAt: '2026-11-01T00:00:00Z',
          updatedAt: '2026-11-03T00:00:00Z',
        },
      ],
    )
    expect(row.kybStatus).toBe('PENDING')
    expect(row.kybExpiresAt).toBeUndefined()
    expect(row.institutionType).toBe('bank')
    expect(row.contactEmail).toBe('ops@banka.example')
    expect(row.registrationNumber).toBe('RC123')
    expect(row.onboardingStatus).toBe('IN_REVIEW')
    expect(row.submittedAt).toBe('2026-11-02T00:00:00Z')
    expect(row.decidedBy).toBe('checker-1')
    expect(row.decisionReason).toBe('Documents verified')
    expect(row.onboarded).toBe(true)
  })
})

describe('kybExpiryState', () => {
  const now = new Date('2026-12-16T00:00:00Z').getTime()
  it('flags expired and within-30-days only from a real date', () => {
    expect(kybExpiryState('2026-12-01T00:00:00Z', false, now)).toBe('expired')
    expect(kybExpiryState('2027-01-10T00:00:00Z', false, now)).toBe('expiring')
    expect(kybExpiryState('2027-06-01T00:00:00Z', false, now)).toBeNull()
    expect(kybExpiryState(null, false, now)).toBeNull()
    expect(kybExpiryState(null, true, now)).toBe('expired')
  })
})

describe('plain lifecycle + activation gate (onboarding flow)', () => {
  it('labels are plain, never raw codes', async () => {
    const { lifecycleLabel } = await import('./kybShared')
    expect(lifecycleLabel('KYB_APPROVED')).toBe('KYB approved')
    expect(lifecycleLabel('PENDING_KYB')).toBe('Pending KYB')
    expect(lifecycleLabel('CHANGES_REQUESTED')).toBe('More information needed')
    expect(lifecycleLabel('EDD_REQUIRED')).toBe('Extra checks needed (EDD)')
    expect(lifecycleLabel('approved_sync_failed')).toBe('KYB approved — sync failed')
    expect(lifecycleLabel('WHATEVER')).toBe('Status unknown')
  })
  it('activation only from KYB_APPROVED, never when active/pending', async () => {
    const { canActivateInstitution, activationReason, kybAction } = await import('./kybShared')
    expect(canActivateInstitution({ status: 'KYB_APPROVED' })).toBe(true)
    expect(canActivateInstitution({ status: 'PENDING_KYB', kybStatus: 'KYB_APPROVED' })).toBe(false)
    expect(canActivateInstitution({ status: 'PENDING_KYB', kybStatus: 'APPROVED' })).toBe(false)
    expect(canActivateInstitution({ status: 'ACTIVE', kybStatus: 'KYB_APPROVED' })).toBe(false)
    expect(canActivateInstitution({ status: 'SUSPENDED' })).toBe(false)
    expect(activationReason({ status: 'PENDING_KYB' })).toContain('KYB approved first')
    expect(kybAction({ institutionStatus: 'KYB_APPROVED', kybStatus: 'KYB_APPROVED', onboarded: true })).toBe('activate')
  })
})

describe('resolveInstitutionDisplay (one derivation, no contradiction)', () => {
  const now = new Date('2026-12-25T00:00:00Z').getTime()
  it('KYB approved beside a PENDING_KYB lifecycle reads Not active yet, never Pending KYB', () => {
    const d = resolveInstitutionDisplay(
      { status: 'PENDING_KYB', kybStatus: 'approved', onboardingStatus: 'IN_REVIEW' },
      now,
    )
    expect(d.kyb.label).toBe('KYB approved')
    expect(d.lifecycleLabel).toBe('Not active yet')
    expect(d.onboardingLabel).toBe('KYB approved')
    expect(d.isApprovedKyb).toBe(true)
    expect(d.isPendingKyb).toBe(false)
  })
  it('genuinely undecided KYB still reads Pending KYB and counts pending', () => {
    const d = resolveInstitutionDisplay(
      { status: 'PENDING_KYB', kybStatus: 'IN_REVIEW', onboardingStatus: 'IN_REVIEW' },
      now,
    )
    expect(d.lifecycleLabel).toBe('Pending KYB')
    expect(d.kyb.label).toBe('Waiting for review')
    expect(d.onboardingLabel).toBe('In review')
    expect(d.isPendingKyb).toBe(true)
    expect(d.isApprovedKyb).toBe(false)
  })
  it('ACTIVE with a future KYB expiry counts approved, not pending', () => {
    const d = resolveInstitutionDisplay(
      { status: 'ACTIVE', kybStatus: 'waiting', kybExpiresAt: '2099-01-01T00:00:00Z' },
      now,
    )
    expect(d.lifecycleLabel).toBe('Active')
    expect(d.kyb.label).toBe('KYB approved')
    expect(d.isApprovedKyb).toBe(true)
    expect(d.isPendingKyb).toBe(false)
  })
  it('expired KYB is decided: lifecycle is Not active yet, counts neither pending nor approved', () => {
    const d = resolveInstitutionDisplay(
      { status: 'PENDING_KYB', kybStatus: 'approved', kybExpiresAt: '2026-01-01T00:00:00Z' },
      now,
    )
    expect(d.kyb.label).toBe('Expired')
    expect(d.lifecycleLabel).toBe('Not active yet')
    expect(d.isPendingKyb).toBe(false)
    expect(d.isApprovedKyb).toBe(false)
  })
  it('approved KYB never offers Onboard, even with no onboarding case', () => {
    expect(
      kybAction({ institutionStatus: 'PENDING_KYB', kybStatus: 'approved', onboarded: false }),
    ).toBe('view')
  })
})
