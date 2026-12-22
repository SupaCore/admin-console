import {
  complianceCaseLabel,
  type ComplianceCase,
} from '../api'
import { cleanDisplayName, lifecycleLabel } from './kybShared'

/** Plain wording for a backend label/token: raw codes never reach the page. */
export function plainComplianceLabel(
  label: string | null | undefined,
  raw: string | null | undefined,
): string | undefined {
  const value = complianceCaseLabel(label, raw)
  if (!value) return undefined
  if (!/^[A-Za-z0-9]+(?:[._-][A-Za-z0-9]+)+$/.test(value) && !/^[A-Z0-9_]+$/.test(value)) {
    return value
  }
  const known = lifecycleLabel(value)
  if (known !== 'Status unknown') return known
  return value
    .split(/[._-]+/)
    .filter(Boolean)
    .map((word, index) =>
      ['KYB', 'KYC', 'AML', 'EDD'].includes(word.toUpperCase())
        ? word.toUpperCase()
        : index === 0
          ? word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()
          : word.toLowerCase(),
    )
    .join(' ')
}

/**
 * Case subject from real names only: a UUID subjectRef is an
 * identifier, not a name — resolve it through the institution
 * directory when one is supplied, else say it is unnamed. A
 * non-UUID subject (a person/alert subject) stands as sent.
 */
export function complianceCaseSubjectName(
  row: ComplianceCase,
  institutionNameById?: Map<string, string>,
): string {
  const verified = cleanDisplayName(row.institutionName, [
    row.institutionId,
    row.subjectRef,
  ])
  if (verified) return verified
  const byId =
    (row.institutionId && institutionNameById?.get(row.institutionId)) ||
    (row.subjectRef && institutionNameById?.get(row.subjectRef))
  if (byId) return byId
  return cleanDisplayName(row.subjectRef, [row.institutionId]) ?? 'Subject not named'
}

export function complianceCaseTitleText(
  row: ComplianceCase,
  institutionNameById?: Map<string, string>,
): string {
  const source = plainComplianceLabel(row.sourceLabel, row.source)
  const subject = complianceCaseSubjectName(row, institutionNameById)
  return source ? `${source} — ${subject}` : subject
}
