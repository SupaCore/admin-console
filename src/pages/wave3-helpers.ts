/** Wave 3 plain-language name/status helpers. */
import { canonicalLabel, NOT_LIVE_LABEL } from '../lib/labels'
const PLAIN_STATUS: Record<string, string> = {
  planned: NOT_LIVE_LABEL,
  'not-activated': NOT_LIVE_LABEL,
  not_activated: NOT_LIVE_LABEL,
  'under-development': NOT_LIVE_LABEL,
  configured: 'Set up — Not Activated',
  connected: 'Connected — Not Activated',
  verified: 'Checked — Not Activated',
  // Reconciliation run synonyms: the KPI cards sum matched+completed
  // and variance+failed, so the donut/table/filter must use one
  // label per pair or the chart splits what the cards merged.
  matched: 'Matched',
  completed: 'Matched',
  variance: 'Runs with differences',
  failed: 'Runs with differences',
  active: 'Active',
  live: 'Live',
  suspended: 'Suspended',
  deprecated: 'Retired',
  unknown: 'Status not reported',
  'not-deployed': 'Not deployed in staging',
  not_deployed: 'Not deployed in staging',
}
export function plainStatus(status?: string | null): string {
  if (!status) return 'Status not reported'
  const key = status.trim().toLowerCase()
  if (PLAIN_STATUS[key]) return PLAIN_STATUS[key]
  if (!key.replace(/[-_]+/g, ' ').trim()) return 'Status not reported'
  return canonicalLabel(status, 'Status not reported')
}

/**
 * Status filter options with distinguishable labels. Synonym
 * statuses share one plain label in badges/charts (matched +
 * completed = "Matched"), but as filter choices they are
 * distinct backend values, so duplicates are disambiguated
 * with the raw status in plain words — never two identical
 * options a user cannot tell apart.
 */
export function statusFilterOptions(
  values: readonly string[],
): Array<{ value: string; label: string }> {
  const labels = values.map((v) => (v === '' ? 'All statuses' : plainStatus(v)))
  const counts = new Map<string, number>()
  for (const label of labels) counts.set(label, (counts.get(label) ?? 0) + 1)
  return values.map((value, i) => ({
    value,
    label:
      value !== '' && (counts.get(labels[i]) ?? 0) > 1
        ? `${labels[i]} (${value.replace(/[-_]+/g, ' ')})`
        : labels[i],
  }))
}

/** Route name from jurisdictions + currencies; falls back to the code. */
export function corridorName(row: {
  corridorId: string
  originJurisdiction?: string
  destinationJurisdiction?: string
  supportedCurrencies?: string[]
}): string {
  const route = [row.originJurisdiction, row.destinationJurisdiction].filter(Boolean).join(' → ')
  const currencies = (row.supportedCurrencies ?? []).map((c) => c.trim().toUpperCase()).filter(Boolean).join(' / ')
  if (route && currencies) return `${route} · ${currencies}`
  return route || row.corridorId
}

export function integrationName(row: {
  integrationId: string
  name?: string
  networkOrRail?: string
}): string {
  return row.name?.trim() || row.networkOrRail?.trim() || row.integrationId
}

export function listText(value?: string | string[] | null): string {
  if (Array.isArray(value)) return value.length ? value.join(', ') : '—'
  return value?.trim() ? value : '—'
}

/** Currency codes always display in capitals (USD, not usd). */
export function currencyListText(value?: string | string[] | null): string {
  if (Array.isArray(value)) {
    const codes = value.map((c) => c.trim().toUpperCase()).filter(Boolean)
    return codes.length ? codes.join(', ') : '—'
  }
  return value?.trim() ? value.trim().toUpperCase() : '—'
}
