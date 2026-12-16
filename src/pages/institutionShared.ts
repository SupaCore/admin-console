/**
 * Shared institution vocabulary: jurisdiction picker options and
 * human labels for jurisdiction / institution-type values.
 * Unknown stored values (e.g. "TEST SANDBOX") display as-is —
 * never rewritten into a guessed country.
 */

export const JURISDICTIONS: { value: string; label: string }[] = [
  { value: 'NG', label: 'Nigeria (NG)' },
  { value: 'GH', label: 'Ghana (GH)' },
  { value: 'KE', label: 'Kenya (KE)' },
  { value: 'ZA', label: 'South Africa (ZA)' },
  { value: 'EG', label: 'Egypt (EG)' },
  { value: 'CI', label: "Côte d'Ivoire (CI)" },
  { value: 'SN', label: 'Senegal (SN)' },
  { value: 'CM', label: 'Cameroon (CM)' },
  { value: 'TZ', label: 'Tanzania (TZ)' },
  { value: 'UG', label: 'Uganda (UG)' },
  { value: 'RW', label: 'Rwanda (RW)' },
  { value: 'MA', label: 'Morocco (MA)' },
  { value: 'GB', label: 'United Kingdom (GB)' },
  { value: 'US', label: 'United States (US)' },
  { value: 'AE', label: 'United Arab Emirates (AE)' },
  { value: 'SG', label: 'Singapore (SG)' },
  { value: 'DE', label: 'Germany (DE)' },
  { value: 'FR', label: 'France (FR)' },
  { value: 'NL', label: 'Netherlands (NL)' },
  { value: 'IE', label: 'Ireland (IE)' },
  { value: 'CH', label: 'Switzerland (CH)' },
  { value: 'CA', label: 'Canada (CA)' },
  { value: 'AU', label: 'Australia (AU)' },
  { value: 'IN', label: 'India (IN)' },
  { value: 'HK', label: 'Hong Kong (HK)' },
  { value: 'JP', label: 'Japan (JP)' },
  { value: 'BR', label: 'Brazil (BR)' },
  { value: 'MX', label: 'Mexico (MX)' },
]

const JURISDICTION_LABELS = new Map(JURISDICTIONS.map((j) => [j.value, j.label]))

/** Human jurisdiction label; unknown stored values show as-is. */
export function jurisdictionLabel(value: string | null | undefined): string {
  if (!value?.trim()) return '—'
  return JURISDICTION_LABELS.get(value.trim().toUpperCase()) ?? value
}

export const INSTITUTION_TYPES: { value: string; label: string }[] = [
  { value: 'bank', label: 'Bank' },
  { value: 'e-money-institution', label: 'E-money institution (EMI)' },
  { value: 'payment-service-provider', label: 'Payment service provider (PSP)' },
  { value: 'microfinance', label: 'Microfinance institution' },
  { value: 'fintech', label: 'Fintech' },
  { value: 'corporate', label: 'Corporate' },
  { value: 'government', label: 'Government' },
  { value: 'other', label: 'Other' },
]

const TYPE_ACRONYMS = new Set(['EMI', 'PSP', 'MFI', 'KYB', 'KYC'])

/** Human institution-type label; unknown values are title-cased. */
export function institutionTypeLabel(value: string | null | undefined): string {
  if (!value?.trim()) return '—'
  const known = INSTITUTION_TYPES.find(
    (t) => t.value === value.trim().toLowerCase().replace(/[_\s]+/g, '-'),
  )
  if (known) return known.label
  return value
    .trim()
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((word) =>
      TYPE_ACRONYMS.has(word.toUpperCase())
        ? word.toUpperCase()
        : word.charAt(0).toUpperCase() + word.slice(1).toLowerCase(),
    )
    .join(' ')
}
