import type { InstitutionSummary, OnboardingCase } from '../api'

/**
 * One KYB/KYC submission per institution: the institution record
 * merged with its latest onboarding case, when one exists.
 * `onboarded` means an onboarding case exists for the
 * institution — the detail page then offers Approve; without a
 * case it offers Onboard.
 */
export type KybSubmission = {
  institutionId: string
  name: string
  legalName?: string
  jurisdiction?: string
  institutionStatus?: string
  kybStatus?: string
  kybExpiresAt?: string | null
  onboarding: OnboardingCase | null
  onboarded: boolean
}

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
      return {
        institutionId,
        name: row.name ?? institutionId,
        legalName: row.legalName,
        jurisdiction: row.jurisdiction,
        institutionStatus: row.status,
        kybStatus: row.kybStatus,
        kybExpiresAt: row.kybExpiresAt,
        onboarding: record,
        onboarded: record != null,
      }
    })
    .sort((a, b) => a.name.localeCompare(b.name))
}

export function defaultKybExpiry(): string {
  const date = new Date()
  date.setDate(date.getDate() + 365)
  return date.toISOString().slice(0, 10)
}
