/** Wave 3 plain-language name/status helpers. */
import { canonicalLabel, NOT_LIVE_LABEL } from '../lib/labels'
const PLAIN_STATUS: Record<string, string> = {
  planned: NOT_LIVE_LABEL,
  'not-activated': NOT_LIVE_LABEL,
  not_activated: NOT_LIVE_LABEL,
  'under-development': NOT_LIVE_LABEL,
  configured: 'Set up — not live',
  connected: 'Connected — not live',
  verified: 'Checked — not live',
  active: 'Active',
  live: 'Live',
  suspended: 'Suspended',
  deprecated: 'Retired',
  unknown: 'Status not reported',
}
export function plainStatus(status?: string | null): string {
  if (!status) return 'Status not reported'
  const key = status.trim().toLowerCase()
  if (PLAIN_STATUS[key]) return PLAIN_STATUS[key]
  if (!key.replace(/[-_]+/g, ' ').trim()) return 'Status not reported'
  return canonicalLabel(status, 'Status not reported')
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
