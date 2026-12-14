/** Wave 3 plain-language name/status helpers. */
export function plainStatus(status?: string | null): string {
  if (!status) return 'unknown'
  return status.replace(/[-_]+/g, ' ').toLowerCase()
}

/** Route name from jurisdictions + currencies; falls back to the code. */
export function corridorName(row: {
  corridorId: string
  originJurisdiction?: string
  destinationJurisdiction?: string
  supportedCurrencies?: string[]
}): string {
  const route = [row.originJurisdiction, row.destinationJurisdiction].filter(Boolean).join(' → ')
  const currencies = (row.supportedCurrencies ?? []).join(' / ')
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
