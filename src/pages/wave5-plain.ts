import { useEffect, useMemo, useState } from 'react'
import { fetchInstitutions } from '../api'
import { useSessionUser } from '../auth/session-context'
import { canonicalLabel } from '../lib/labels'

/**
 * Wave 5 plain-language helpers for the remaining console pages
 * (Settlements, Ledger, Approvals, Audit, Alerts, On-call,
 * Health, Reports, Events, Settings, Notifications).
 *
 * Founder direction: names first, IDs only as a short secondary
 * reference, plain language instead of backend terms, and never
 * render "undefined" / "[object Object]" for a value the backend
 * did not return — say "unavailable" instead.
 */

/** Short secondary reference for an ID, e.g. `3ebc7f73…`. */
export function shortId(id: string | null | undefined): string {
  const clean = cleanText(id)
  if (!clean) return '—'
  return clean.length > 12 ? `${clean.slice(0, 8)}…` : clean
}

/** Backend placeholder strings are missing data, not display text. */
export function cleanText(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const text = value.trim()
  if (!text || /^(undefined|null|nan|\[object object\])$/i.test(text)) return null
  return text
}

/** Display text with an honest fallback for missing/garbled values. */
export function displayText(value: unknown, fallback = 'Not reported'): string {
  return cleanText(value) ?? fallback
}

const CATEGORY_LABELS: Record<string, string> = {
  stablecoin: 'Stablecoins', stablecoins: 'Stablecoins',
  banking: 'Banking', payments: 'Payments', payment: 'Payments',
  fx: 'Foreign exchange', liquidity: 'Liquidity', custody: 'Custody',
  messaging: 'Messaging', compliance: 'Compliance', kyc: 'KYC / identity',
  identity: 'Identity', cards: 'Cards', card: 'Cards',
  crypto: 'Crypto', blockchain: 'Blockchain', treasury: 'Treasury',
  settlement: 'Settlement', payouts: 'Payouts', collections: 'Collections',
}

/** Real category label; a bare letter/code (a–f) is not a category. */
export function categoryLabel(category: string | null | undefined): string {
  const text = cleanText(category)
  if (!text || /^[a-z]$/i.test(text)) return 'Category not recorded'
  const known = CATEGORY_LABELS[text.toLowerCase()]
  if (known) return known
  return canonicalLabel(text, 'Category not recorded')
}

/**
 * Display label for an integration row: the backend's
 * `categoryLabel` verbatim first, then `categoryName`, and only
 * then the raw `category` code. A raw code must never shadow a
 * real name/label.
 */
export function categoryDisplayLabel(row: {
  category?: string | null
  categoryName?: string | null
  categoryLabel?: string | null
  integrationCategory?: string | null
} | null | undefined): string {
  const label = cleanText(row?.categoryLabel)
  if (label && !/^[a-z]$/i.test(label)) return label
  const name = cleanText(row?.categoryName) ?? cleanText(row?.integrationCategory)
  if (name && !/^[a-z]$/i.test(name)) {
    // A real name ("Banking rails") renders verbatim; a bare code
    // sent under the name field ("fx") still gets its plain label.
    return /\s/.test(name) || /[A-Z]/.test(name) ? name : categoryLabel(name)
  }
  return categoryLabel(row?.category)
}

/** Policy display name; a UUID is a reference, not a name. */
export function policyNameLabel(name: string | null | undefined): string {
  const text = cleanText(name)
  if (!text) return 'Policy name not recorded'
  if (/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(text)) return `Policy name not recorded (ref ${shortId(text)})`
  return text
}

export function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())
}

/** Mask email/phone PII for operational lists; keep enough to recognise it. */
export function maskPii(value: string | null | undefined): string {
  const text = cleanText(value)
  if (!text) return 'Not reported'
  return text
    .replace(/[A-Z0-9._%+-]+@([A-Z0-9.-]+\.[A-Z]{2,})/gi, (m, domain: string) => `${m[0]}***@${domain}`)
    .replace(/\+?\d[\d\s().-]{7,}\d/g, (m) => {
      const digits = m.replace(/\D/g, '')
      return digits.length >= 9 ? `***${digits.slice(-4)}` : m
    })
}

/**
 * Institution name resolver: loads the institution directory once
 * and maps IDs to names, falling back to a short ID reference
 * when the directory cannot be read or has no such institution.
 * A failed directory read never blocks the page it decorates.
 */
export function useInstitutionNames(): (id: string | null | undefined) => string {
  const [names, setNames] = useState<Map<string, string>>(new Map())
  useEffect(() => {
    let cancelled = false
    fetchInstitutions()
      .then((rows) => {
        if (cancelled) return
        const map = new Map<string, string>()
        for (const row of rows) {
          const name = row.name?.trim()
          if (!name) continue
          if (row.id) map.set(row.id, name)
          if (row.institutionId) map.set(row.institutionId, name)
        }
        setNames(map)
      })
      .catch(() => {
        // Names are decoration; the page itself reports its own errors.
      })
    return () => {
      cancelled = true
    }
  }, [])
  return useMemo(
    () => (id: string | null | undefined) => { const clean = cleanText(id); if (!clean) return 'Institution not reported'; return names.get(clean) ?? `Institution not reported (ref ${shortId(clean)})` },
    [names],
  )
}

/** Institution options for name-first pickers (value stays the ID). */
export function useInstitutionOptions(): Array<{ id: string; label: string }> {
  const [options, setOptions] = useState<Array<{ id: string; label: string }>>([])
  useEffect(() => {
    let cancelled = false
    fetchInstitutions()
      .then((rows) => {
        if (cancelled) return
        setOptions(
          rows
            .map((row) => {
              const id = row.institutionId ?? row.id
              // Name-first means named options only; an unnamed
              // directory falls back to the ID field beside the picker.
              if (!id || !row.name?.trim()) return null
              return { id, label: row.name.trim() }
            })
            .filter((row): row is { id: string; label: string } => row !== null)
            .sort((a, b) => a.label.localeCompare(b.label)),
        )
      })
      .catch(() => {
        // Picker falls back to the free-text ID field beside it.
      })
    return () => {
      cancelled = true
    }
  }, [])
  return options
}

const ACTION_LABELS: Record<string, string> = {
  'kill-switch': 'Pause everything (kill switch)',
  'kill-switch.release': 'Release the global pause',
  'emergency-suspension': 'Emergency suspension',
  'role-change': 'Change a user role',
  'month-end.close': 'Close the month',
  'month-end.reopen': 'Reopen a closed month',
  'key.rotate-request': 'Rotate a key or certificate',
  'change-request.approve': 'Approve a change request',
  'outbox.replay': 'Replay a failed event',
  'settlement.retry': 'Retry a settlement',
  'settlement.reverse': 'Reverse a settlement',
  'settlement.cancel': 'Cancel a settlement',
  'ledger-correction.approve': 'Approve a ledger correction',
  'rail.pause': 'Pause a rail',
  'rail.resume': 'Resume a rail',
  'corridor.pause': 'Pause a corridor',
  'corridor.resume': 'Resume a corridor',
  'corridor.create': 'Create a corridor',
  'corridor.update': 'Edit a corridor',
  'integration.create': 'Register an integration / rail',
  'user.invite': 'Invite a user',
  'user.disable': 'Disable a user account',
  'user.mfa-reset': 'Reset a user MFA',
  'corridor.activate': 'Activate a corridor',
  'corridor.suspend': 'Suspend a corridor',
  'integration.update': 'Update an integration',
  'integration.activate': 'Activate an integration',
  'integration.suspend': 'Suspend an integration',
  'institution.suspend': 'Suspend an institution',
  'institution.reinstate': 'Reinstate an institution',
  'institution.activate': 'Activate an institution after KYB approval',
  'institution.emergency-suspend.confirm': 'Confirm an emergency suspension',
  'institution.create': 'Create an institution',
  'treasury.fund': 'Fund a treasury account',
  'treasury.transfer': 'Transfer treasury funds',
}

/** Plain label for a dual-control / audit action code. */
/**
 * Approval action label: backend `actionLabel` verbatim when
 * present (backend PR #321), else the plain local label.
 */
export function approvalActionLabel(row: {
  action?: string | null
  actionLabel?: string | null
}): string {
  const label = cleanText(row.actionLabel)
  return label ?? plainAction(row.action)
}

export function plainAction(action: string | null | undefined): string {
  action = cleanText(action) ?? undefined
  if (!action) return 'Action not reported'
  const known = ACTION_LABELS[action]
  if (known) return known
  // admin.settings.updated -> "Settings updated";
  // settlement.initiated -> "Settlement initiated".
  const parts = action.split('.').filter((part) => part && part !== 'admin')
  if (parts.length === 0) return action
  const words = parts.join(' ').replace(/[-_]+/g, ' ')
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/**
 * Who did it, name first. An email actor shows as a readable name
 * with the address kept secondary by the caller; a service actor
 * shows as a plain service name; anything else is a short ID
 * reference. Never invents a person's name from an opaque ID.
 */
export function plainActor(actorId: string | null | undefined): string {
  const actor = cleanText(actorId)
  if (!actor) return 'Not reported'
  if (/^(system|supacore)$/i.test(actor)) return 'System'
  if (actor.includes('@')) {
    const local = actor.split('@')[0].replace(/[._-]+/g, ' ').trim()
    if (local) return local.replace(/\b\w/g, (c) => c.toUpperCase())
    return actor
  }
  if (actor.endsWith('-service') || actor.endsWith('-engine') || actor === 'api-gateway') {
    return plainServiceName(actor)
  }
  if (/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(actor)) return `Name not reported (ref ${shortId(actor)})`
  return actor
}

const SERVICE_LABELS: Record<string, string> = {
  'api-gateway': 'API gateway',
  'settlement-engine': 'Settlements',
  'ledger-engine': 'Ledger',
  'treasury-engine': 'Treasury',
  'compliance-engine': 'Compliance',
  'identity-service': 'Identity',
  'notification-service': 'Notifications',
  'network-operations-service': 'Network operations',
  'reconciliation-engine': 'Reconciliation',
  'analytics-service': 'Analytics',
  'audit-service': 'Audit trail',
  'asset-registry': 'Assets',
  'asset-issuance': 'Asset issuance',
  'issuance-service': 'Issuance',
  'banking-service': 'Banking',
  'payments-service': 'Payments',
  'payment-service': 'Payments',
  'corridor-registry': 'Corridors',
  'integration-registry': 'Integrations',
  'regional-registry-service': 'Regional registry',
  'certification-engine': 'Onboarding certification',
  'fee-engine': 'Fees',
  'fx-engine': 'FX quotes',
  'governance-service': 'Governance',
  'liquidity-engine': 'Liquidity',
  'messaging-gateway': 'Cross-border messaging',
  'onchain-monitoring-service': 'On-chain monitoring',
  'policy-engine': 'Policies',
  'reserve-engine': 'Reserves',
  'risk-engine': 'Risk limits',
  'routing-engine': 'Routing',
  'webhook-delivery-service': 'Webhook delivery',
  'federation-service': 'Federation',
  'disaster-recovery-service': 'Disaster recovery',
}

/** Plain display name for a backend service identifier. */
export function plainServiceName(service: string | null | undefined): string {
  service = cleanText(service) ?? undefined
  if (!service) return 'Service not reported'
  const known = SERVICE_LABELS[service]
  if (known) return known
  const words = service.replace(/[-_]+/g, ' ').trim()
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : 'Service not reported'
}

const FIGURE_LABELS: Record<string, string> = {
  totalVolume: 'Total settled volume',
  // Same figure as totalVolume (both minor units, formatted as
  // money by the page) — one label so the pair collapses to
  // one row instead of duplicating the volume.
  totalVolumeMinor: 'Total settled volume',
  other: 'Other (pending/cancelled/reversed)',
  settlements: 'Settlements',
  settlementCount: 'Settlements',
  succeeded: 'Succeeded',
  success: 'Succeeded',
  failed: 'Failed',
  pending: 'Pending',
  cancelled: 'Cancelled',
  reversed: 'Reversed',
  days: 'Days with activity',
  daysWithActivity: 'Days with activity',
  activeDays: 'Days with activity',
  dayCount: 'Days with activity',
  completedCount: 'Completed',
  failedCount: 'Failed',
  pendingCount: 'Pending',
  volume: 'Volume (minor units)',
  volumeMinor: 'Volume (minor units)',
  openBreaks: 'Open reconciliation breaks',
  institutions: 'Institutions',
  activeInstitutions: 'Active institutions',
}

/** Plain label for a report figure key — never a raw camelCase key. */
export function plainFigureLabel(key: string): string {
  const known = FIGURE_LABELS[key]
  if (known) return known
  const minorSuffix = /Minor$/.test(key) ? ' (minor units)' : ''
  const base = minorSuffix ? key.replace(/Minor$/, '') : key
  const words = canonicalLabel(base, '')
  const sentence = words
    ? words.split(' ').map((w, i) => (i === 0 || /^[A-Z]{2,}$/.test(w) || w === 'DvP' || w === 'PvP' ? w : w.toLowerCase())).join(' ')
    : ''
  return sentence ? sentence + minorSuffix : 'Figure'
}

/**
 * Render one backend figure value. Numbers are grouped; a missing
 * value is "unavailable" (never "undefined", never a fake zero);
 * a structured value is summarised by its size, never dumped as
 * "[object Object]".
 */
export function formatFigureValue(value: unknown): string {
  if (value === null || value === undefined || value === '') return 'unavailable'
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value.toLocaleString('en-GB') : 'unavailable'
  }
  if (typeof value === 'string') return cleanText(value) ?? 'unavailable'
  if (typeof value === 'boolean') return value ? 'yes' : 'no'
  if (Array.isArray(value)) {
    return value.length === 0 ? 'none' : `${value.length} entr${value.length === 1 ? 'y' : 'ies'}`
  }
  return 'see detail below'
}

/** Plain label for an event type code, e.g. settlement.completed. */
export function plainEventType(eventType: string | null | undefined): string {
  eventType = cleanText(eventType) ?? undefined
  if (!eventType) return 'Event type not reported'
  return plainAction(eventType.replace(/\.v\d+$/, ''))
}

/**
 * Default institution for pickers: the session institution, never the
 * first directory row (which on staging is a TEST institution and
 * mismatched the signed-in session). Returns '' when the session has
 * no institution or it is not in the directory — the picker then
 * stays unselected instead of silently picking another institution.
 */
export function sessionInstitutionDefault(
  rows: Array<{ id?: string | null; institutionId?: string | null }> | null | undefined,
  sessionInstitutionId: string | null | undefined,
): string {
  if (!sessionInstitutionId || !rows) return ''
  const match = rows.find((r) => (r.institutionId ?? r.id) === sessionInstitutionId)
  return match ? sessionInstitutionId : ''
}

export function useSessionInstitutionId(): string | null {
  return useSessionUser()?.institutionId ?? null
}

/** Sign-off progress without inventing a total or a role. */
export function signoffLabel(
  decisions: Array<{ by?: string | null; role?: string | null }> | null | undefined,
  required: number | null | undefined,
  requiredRoles?: string[] | null,
  nameOf: (id?: string | null) => string = plainActor,
): string {
  const list = decisions ?? []
  const total = typeof required === 'number' && required > 0 ? required : null
  const head = total ? `${list.length} of ${total} sign-offs` : `${list.length} sign-off${list.length === 1 ? '' : 's'} recorded (total not reported)`
  const roles = (requiredRoles ?? []).map((r) => cleanText(r)).filter(Boolean) as string[]
  const roleText = roles.length ? ` — needs ${roles.map((r) => r.replace(/[-_]+/g, ' ')).join(', ')}` : ''
  const who = list.length
    ? ` (${list.map((d) => `${nameOf(d.by)} (${cleanText(d.role)?.replace(/[-_]+/g, ' ') ?? 'role not reported'})`).join(', ')})`
    : ' — none yet'
  return `${head}${roleText}${who}`
}

/** Expiry display: missing/past dates are said plainly, never a bare dash. */
export function expiryLabel(expiresAt: string | null | undefined, status?: string | null): string {
  const clean = cleanText(expiresAt)
  const when = clean ? new Date(clean) : null
  if (!when || Number.isNaN(when.getTime())) return 'No expiry reported'
  const formatted = when.toLocaleString('en-GB', { timeZone: 'Africa/Lagos', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
  if ((status ?? '').toUpperCase() === 'PENDING' && when.getTime() < Date.now()) return `Expired ${formatted} — refresh`
  return formatted
}

/**
 * Structured items for an unavailable-sources banner. The backend
 * may send one run-on string ("mtls: no source; mle: no source,
 * oauth: no source") or a list; either way the UI renders one
 * plain item per source, never a run-on sentence. Splitting is
 * conservative: semicolons, newlines, and commas that introduce a
 * known source name.
 */
export function unavailableItems(value: unknown): string[] {
  const raw: string[] = []
  const collect = (entry: unknown) => {
    if (typeof entry === 'string') raw.push(entry)
    else if (entry && typeof entry === 'object') {
      const record = entry as Record<string, unknown>
      const name = cleanText(record.source ?? record.name ?? record.kind)
      const detail = cleanText(record.detail ?? record.reason ?? record.message)
      if (name || detail) raw.push([name, detail].filter(Boolean).join(': '))
    }
  }
  if (Array.isArray(value)) value.forEach(collect)
  else collect(value)
  const plain = (text: string) =>
    text
      .replace(/\bbackend\b/gi, 'platform')
      .replace(/\bmtls\b/gi, 'mTLS certificates')
      .replace(/\bmle\b/gi, 'MLE keys')
      .replace(/\boauth\b/gi, 'OAuth credentials')
      .replace(/[-_]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  const items: string[] = []
  for (const entry of raw) {
    for (const part of entry.split(/[;\n]+/)) {
      for (const piece of part.split(/,\s*(?=(?:mtls|mle|oauth|webhook|trust|federation)\b)/i)) {
        const item = plain(piece.replace(/[.]$/, ''))
        if (item && !items.includes(item)) items.push(/^mTLS\b/.test(item) ? item : item.charAt(0).toUpperCase() + item.slice(1))
      }
    }
  }
  return items
}

/**
 * One row per plain report figure. Backend synonym pairs
 * (totalVolume / totalVolumeMinor, settlements /
 * settlementCount, days / daysWithActivity) describe the same
 * figure and must collapse to a single row — in the table and
 * in the CSV, which reads the same collapsed entries. The
 * formatted figure wins: totalVolume (money-formatted by the
 * page) is preferred over its totalVolumeMinor twin whichever
 * order the payload sent them. "Days with activity" is the
 * daily table's day count, the same single figure as the
 * metric card.
 */
export function collapseReportFigures(
  entries: Array<[string, unknown]>,
  dailyCount: number,
): Array<[string, unknown]> {
  const byLabel = new Map<string, [string, unknown]>()
  for (const [key, value] of entries) {
    const label = plainFigureLabel(key)
    if (label === 'Days with activity') {
      if (!byLabel.has(label)) byLabel.set(label, [key, dailyCount])
      continue
    }
    const existing = byLabel.get(label)
    if (!existing) {
      byLabel.set(label, [key, value])
    } else if (existing[0] === 'totalVolumeMinor' && key === 'totalVolume') {
      byLabel.set(label, [key, value])
    }
  }
  return [...byLabel.values()]
}
