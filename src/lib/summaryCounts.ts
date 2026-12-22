import type { ListSummary } from '../api/types'

/**
 * Reading `meta.summary` full-set counts (backend walk21).
 *
 * Every helper returns `undefined` when the summary (or the field)
 * is absent, so callers can fall back to counting the returned page
 * and label it "on this page" — never present a page count as a
 * full-set count, and never invent a zero the backend did not send.
 * A grouped count that is present but has no entry for a key is a
 * real zero for that key.
 */

export type CountScope = 'full' | 'page'

/** Backend scope label verbatim (e.g. "All institutions"), if sent. */
export function scopeLabel(summary: ListSummary | undefined | null): string | undefined {
  const scope = summary?.scope
  if (typeof scope === 'string') return scope.trim() || undefined
  return scope?.label?.trim() || undefined
}

export type ScopedCount = { value: number; scope: CountScope }

/** One numeric summary field, e.g. `summaryCount(s, 'open')`. */
export function summaryCount(
  summary: ListSummary | undefined | null,
  field: 'total' | 'open' | 'stale' | 'pending' | 'kybPending' | 'expiring30d' | 'withLiveSessions' | 'denominationRecorded' | 'assets' | 'positions' | 'movements' | 'institutions',
): number | undefined {
  const value = summary?.[field]
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

/**
 * Sum of grouped counts for the given keys (case-insensitive),
 * e.g. `groupCount(s?.byStatus, 'active', 'suspended')`.
 * Undefined when the group itself is absent/null.
 */
export function groupCount(
  group: Record<string, number> | null | undefined,
  ...keys: string[]
): number | undefined {
  if (!group || typeof group !== 'object') return undefined
  const wanted = new Set(keys.map((k) => k.trim().toLowerCase()))
  let total = 0
  for (const [key, value] of Object.entries(group)) {
    if (wanted.has(key.trim().toLowerCase()) && typeof value === 'number') total += value
  }
  return total
}

/** Total of every entry in a grouped count. */
export function groupTotal(
  group: Record<string, number> | null | undefined,
): number | undefined {
  if (!group || typeof group !== 'object') return undefined
  return Object.values(group).reduce(
    (sum, value) => sum + (typeof value === 'number' ? value : 0),
    0,
  )
}

/**
 * Prefer the full-set summary value; fall back to the page count.
 * The returned scope lets the card label say which one it is.
 */
export function scopedCount(
  fullSetValue: number | undefined,
  pageValue: number,
): ScopedCount {
  return fullSetValue === undefined
    ? { value: pageValue, scope: 'page' }
    : { value: fullSetValue, scope: 'full' }
}

/** Hint text naming the scope, for MetricCard hints. */
export function scopeHint(scope: CountScope, fullHint = 'All pages'): string {
  return scope === 'full' ? fullHint : 'On this page'
}

/**
 * Page-fallback definition of an open alert, matching the backend's
 * `summary.open`: not resolved and not suppressed. Acknowledged,
 * firing and active alerts are still open; a suppressed alert is
 * excluded whether suppression arrives as the flag or the status.
 */
export function isOpenAlert(row: {
  status?: string | null
  suppressed?: boolean | null
}): boolean {
  if (row.suppressed) return false
  const status = (row.status ?? 'open').trim().toLowerCase()
  return status !== 'resolved' && status !== 'suppressed'
}

/**
 * Page-fallback definition of an open reconciliation break, matching
 * the backend's `summary.open`: not resolved (explained breaks are
 * still open until resolved).
 */
export function isOpenBreak(status?: string | null): boolean {
  return (status ?? '').trim().toLowerCase() !== 'resolved'
}

/**
 * Pending-KYB count from a `kybByStatus` group — the one definition
 * every surface (Overview, Institutions, KYB/KYC) must share:
 * pending + waiting + additional-info. Undefined when the group is
 * absent, so callers can fall back to `kybPending` or the page.
 */
export function pendingKybCount(
  kybByStatus: Record<string, number> | null | undefined,
): number | undefined {
  return groupCount(
    kybByStatus,
    'pending',
    'waiting',
    'additional_info_required',
    'additional_info',
  )
}

/** Row-level pending-KYB test matching {@link pendingKybCount}. */
export function isPendingKyb(status?: string | null): boolean {
  return ['PENDING', 'WAITING', 'ADDITIONAL_INFO_REQUIRED', 'ADDITIONAL_INFO'].includes(
    (status ?? '').trim().toUpperCase(),
  )
}

/**
 * Whether a capped list fetch returned the whole set. Prefer the
 * summary total, then the envelope `page.totalItems` (only when
 * positive — the client defaults an absent page block to 0), and
 * finally the page-size bound: fewer rows than the cap means nothing
 * was cut off, exactly the cap may have been.
 */
export function allReturned(args: {
  summaryTotal?: number
  pageTotalItems?: number
  returned: number
  pageSize?: number
}): boolean {
  const { summaryTotal, pageTotalItems, returned, pageSize = 100 } = args
  if (summaryTotal !== undefined) return summaryTotal <= returned
  if (pageTotalItems !== undefined && pageTotalItems > 0) {
    return pageTotalItems <= returned
  }
  return returned < pageSize
}
