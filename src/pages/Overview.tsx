import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { HiOutlineArrowRight } from 'react-icons/hi2'
import {
  DataStateView,
  MetricCard,
  PageHeader,
  SkeletonMetrics,
  StatusBadge,
  stateForError,
  type DataState,
} from '../components/ui'
import { VolumeBarChart } from '../components/charts/VolumeBarChart'
import { ChartCard } from '../components/charts/ChartCard'
import { DonutChart } from '../components/charts/DonutChart'
import { HorizontalBars } from '../components/charts/HorizontalBars'
import type { ChartTone } from '../components/charts/BarChart'
import RefreshBar from '../components/RefreshBar'
import { formatLagosTime, formatMinor } from '../lib/money'
import { pendingKybCount } from '../lib/summaryCounts'
import { settledVolumeToday } from '../lib/todayVolume'
import { dedupeBy, dedupeExact } from '../lib/dedupe'
import { approvalActionLabel, plainActor, plainServiceName } from './wave5-plain'
import { environmentLabelText, NOT_LIVE_LABEL, railLabel as canonicalRailLabel } from '../lib/labels'
import { useSessionUser } from '../auth/session-context'
import {
  fetchAnalyticsExecutive,
  fetchApprovals,
  fetchAudit,
  fetchAlerts,
  fetchHealth,
  fetchInstitutions,
  fetchOverview,
  fetchOverviewFallback,
  fetchRails,
  fetchSettlements,
  fetchTreasury,
  fetchUsers,
  humanErrorMessage,
  isApiError,
  type AnalyticsDailyPoint,
  type AnalyticsExecutive,
  type ApprovalRecord,
  type AuditRecord,
  type AlertItem,
  type OverviewData,
  type RailStatus,
  type SettlementSummary,
  type TreasuryData,
} from '../api'

/**
 * Overview (settlement-ledger redesign): divided summary band with
 * serif numerals, then hairline panels where every
 * panel reads its own real endpoint, shows a skeleton while loading,
 * and fails on its own with a plain error + Retry (the API client
 * times out at 10s — no spinner traps). Names lead every list;
 * IDs appear only as a short secondary reference. A figure the
 * backend did not return renders "unavailable", never a fake zero.
 */

const SETTLEMENT_STATUSES = ['confirmed', 'pending', 'accepted', 'failed', 'reversed', 'cancelled']

const STATUS_LABELS: Record<string, string> = {
  confirmed: 'Completed',
  completed: 'Completed',
  pending: 'Pending',
  accepted: 'Accepted',
  failed: 'Failed',
  reversed: 'Reversed',
  cancelled: 'Cancelled',
}

const SETTLEMENT_STATUS_TONES: Record<string, ChartTone> = {
  pending: 'warning',
  accepted: 'info',
  confirmed: 'success',
  failed: 'danger',
  reversed: 'accent',
  cancelled: 'muted',
}

const APPROVAL_LABELS: Record<string, string> = {
  'kill-switch': 'Kill-switch',
  'kill-switch.release': 'Kill-switch release',
  'emergency-suspension': 'Emergency suspension',
  'role-change': 'Role change',
  'month-end.close': 'Month-end close',
  'key.rotate-request': 'Key rotation',
  'change-request.approve': 'Change request',
  'outbox.replay': 'Message replay',
  'settlement.retry': 'Settlement retry',
  'settlement.reverse': 'Settlement reversal',
  'settlement.cancel': 'Settlement cancellation',
  'ledger-correction.approve': 'Ledger correction',
  'rail.pause': 'Rail pause',
  'rail.resume': 'Rail resume',
  'corridor.activate': 'Corridor activation',
  'corridor.suspend': 'Corridor suspension',
  'integration.activate': 'Integration activation',
  'integration.suspend': 'Integration suspension',
  'institution.suspend': 'Institution suspension',
  'institution.create': 'New institution',
  'treasury.fund': 'Treasury funding',
  'treasury.transfer': 'Treasury transfer',
  'attestation.create': 'Reserve attestation',
  'corridor.create': 'New corridor',
  'corridor.update': 'Corridor edit',
  'integration.create': 'New integration / rail',
  'integration.update': 'Integration edit',
  'user.invite': 'User invite',
  'user.disable': 'Disable user account',
  'user.mfa-reset': 'Reset user MFA',
}

function Unavailable() {
  return <span className="text-fg-muted">unavailable</span>
}

function Empty({ children }: { children: ReactNode }) {
  // Compact: one line at its natural height. An empty panel must
  // not stretch into a long blank card beside a taller neighbour
  // (the paired cards below also size to their own content).
  return <p className="py-3 text-sm text-fg-muted">{children}</p>
}

function ViewAll({ href, label = 'View all' }: { href: string; label?: string }) {
  return (
    <Link to={href} className="inline-flex items-center gap-1 text-sm font-medium text-accent-text hover:underline">
      {label}
      <HiOutlineArrowRight className="h-3.5 w-3.5" aria-hidden />
    </Link>
  )
}

function shortId(id: string | null | undefined): string {
  if (!id) return '—'
  return id.length > 13 ? `${id.slice(0, 8)}…` : id
}

function railName(rail: string | null | undefined): string {
  return canonicalRailLabel(rail)
}
/** XXX is the ISO placeholder for "no currency" — never show it as money. */
function valueText(amountMinor: number, currency: string): string {
  if (!currency || currency.toUpperCase() === 'XXX') {
    return `${amountMinor.toLocaleString('en-US')} minor units · currency not reported`
  }
  return formatMinor(amountMinor, currency) ?? 'unavailable'
}

const INTERNAL_ACTION_LABELS: Record<string, string> = {
  offline_access: 'Offline access',
  uma_authorization: 'Authorization check',
}

function plainAction(action: string): string {
  if (APPROVAL_LABELS[action]) return APPROVAL_LABELS[action]
  if (INTERNAL_ACTION_LABELS[action]) return INTERNAL_ACTION_LABELS[action]
  const words = action.replace(/[._-]+/g, ' ').trim()
  return words ? words[0].toUpperCase() + words.slice(1) : action
}

/** Keycloak-internal roles are plumbing, never a person's label. */
const INTERNAL_ROLE = /^(offline_access|uma_authorization|default-roles.*|account|profile|email|openid)$/i
function plainRole(role: string | null | undefined): string | null {
  const clean = role?.trim()
  if (!clean || INTERNAL_ROLE.test(clean)) return null
  if (clean.toLowerCase() === 'admin') return 'Super Admin'
  const words = clean.replace(/[-_]+/g, ' ').trim()
  return words ? words[0].toUpperCase() + words.slice(1) : null
}

/** Plain target label: "institution" -> "Institution", never a raw code. */
function plainTargetType(targetType: string | null | undefined): string | null {
  const clean = targetType?.trim()
  if (!clean) return null
  const words = clean.replace(/[-_]+/g, ' ').trim()
  return words ? words[0].toUpperCase() + words.slice(1) : null
}

function staleNote(iso: string | null | undefined): string | null {
  if (!iso) return null
  const then = new Date(iso).getTime()
  if (Number.isNaN(then)) return null
  const days = Math.floor((Date.now() - then) / 86_400_000)
  return days >= 7 ? `Stale — ${days} days old, may no longer reflect the current state` : null
}

function panelError(error: unknown): string {
  if (isApiError(error)) {
    if (error.code === 'timeout') return 'This panel timed out. The data is unknown — it is not zero.'
    if (error.kind === 'forbidden') return 'Your role cannot see this panel.'
    if (error.kind === 'not-found') return 'This data is not available yet.'
    return humanErrorMessage(error, 'Something went wrong loading this panel.')
  }
  return 'Something went wrong loading this panel.'
}

type Panel<T> = {
  data: T | null
  error: string | null
  loading: boolean
  reload: () => void
}

/** One independent panel fetch: skeleton, data, or plain error + retry. */
function usePanel<T>(loader: () => Promise<T>, deps: unknown[] = []): Panel<T> {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [nonce, setNonce] = useState(0)
  const loaderRef = useRef(loader)
  useEffect(() => {
    loaderRef.current = loader
  })

  useEffect(() => {
    let cancelled = false
    // Watchdog: a panel skeleton always ends, even if the loader
    // promise never settles.
    const watchdog = window.setTimeout(() => {
      if (cancelled) return
      setError('This panel took too long to load. The data is unknown — it is not zero.')
      setLoading(false)
    }, 10_000)
    loaderRef
      .current()
      .then((result) => {
        if (cancelled) return
        window.clearTimeout(watchdog)
        setData(result)
        setError(null)
        setLoading(false)
      })
      .catch((err: unknown) => {
        if (cancelled) return
        window.clearTimeout(watchdog)
        setError(panelError(err))
        setLoading(false)
      })
    return () => {
      cancelled = true
      window.clearTimeout(watchdog)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nonce, ...deps])

  const reload = useCallback(() => {
    setLoading(true)
    setError(null)
    setNonce((n) => n + 1)
  }, [])
  return { data, error, loading, reload }
}

export default function Overview() {
  const user = useSessionUser()
  const [state, setState] = useState<DataState>({ status: 'loading' })
  const [overview, setOverview] = useState<OverviewData | null>(null)
  const [executive, setExecutive] = useState<AnalyticsExecutive | null>(null)
  const [seriesUnavailable, setSeriesUnavailable] = useState(false)
  const [seriesError, setSeriesError] = useState<string | null>(null)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)

  const load = useCallback(() => {
    // Keep last-loaded figures visible during a refresh: a reload must
    // never flash partial/unavailable panels over good data.
    setState((prev) => (prev.status === 'empty' ? prev : { status: 'loading' }))

    // Analytics figures come first from the BFF-embedded
    // analyticsExecutive in /admin/overview (fetched
    // server-to-service with the caller's token). The direct
    // /api/v1/analytics/executive proxy is admin-only and depends on
    // the session-inject allowlist, so it is only the fallback when
    // the BFF did not embed analytics — one less way for a signed-in
    // Overview to show analytics unavailable while the BFF already
    // holds the figures. If both fail, unavailable stays honest and
    // the plain reason is shown, never a fake zero.
    const loadSeries = (embedded?: AnalyticsExecutive) => {
      if (embedded) {
        setExecutive(embedded)
        setSeriesUnavailable(false)
        setSeriesError(null)
        return Promise.resolve()
      }
      return fetchAnalyticsExecutive()
        .then((data) => {
          setExecutive(data)
          setSeriesUnavailable(false)
          setSeriesError(null)
        })
        .catch((error: unknown) => {
          setSeriesUnavailable(true)
          setSeriesError(
            isApiError(error)
              ? error.status
                ? `analytics request failed (HTTP ${error.status})`
                : 'analytics service could not be reached'
              : 'analytics request failed',
          )
        })
    }

    fetchOverview()
      .then(async (data) => {
        setOverview(data)
        setState({ status: 'empty', title: 'No overview data', description: 'The overview endpoint returned no figures.' })
        await loadSeries(data.analyticsExecutive)
        setLastUpdated(new Date())
      })
      .catch((error: unknown) => {
        const fallbackKinds = ['not-found', 'service-unavailable', 'network', 'server']
        if (!isApiError(error) || !fallbackKinds.includes(error.kind)) {
          setState(stateForError(error))
          return
        }
        fetchOverviewFallback()
          .then(async (data) => {
            const hasAnything =
              data.settlementsByStatus != null ||
              data.valueByRail != null ||
              data.valueByCorridor != null ||
              data.openBreaks != null ||
              data.failedEvents != null ||
              data.railHealth != null
            if (!hasAnything) {
              setState({
                status: 'unavailable',
                detail:
                  'The overview figures are unavailable right now. They are unknown — they are not zero.',
              })
              return
            }
            setOverview(data)
            setState({ status: 'empty', title: 'No overview data', description: 'The overview endpoint returned no figures.' })
            await loadSeries()
                setLastUpdated(new Date())
          })
          .catch((fallbackError: unknown) => {
            setState(stateForError(fallbackError))
          })
      })
  }, [])

  useEffect(() => {
    load()
  }, [load])

  // Names first: resolve institution and people names where the
  // backend lets this role read them; a short reference is the
  // honest fallback, never a raw UUID as the headline.
  const institutions = usePanel(() =>
    fetchInstitutions().catch(() => [] as Awaited<ReturnType<typeof fetchInstitutions>>),
  )
  const people = usePanel(() =>
    fetchUsers({ page: 1, pageSize: 100 })
      .then((page) => page.items)
      .catch(() => [] as Awaited<ReturnType<typeof fetchUsers>>['items']),
  )
  const institutionName = useMemo(() => {
    const map = new Map<string, string>()
    for (const row of institutions.data ?? []) {
      if (row.name) {
        map.set(row.id, row.name)
        if (row.institutionId) map.set(row.institutionId, row.name)
      }
    }
    return (id: string | null | undefined) => (id ? (map.get(id) ?? 'Institution name not reported') : '—')
  }, [institutions.data])
  const personName = useMemo(() => {
    const map = new Map<string, string>()
    for (const row of people.data ?? []) {
      const record = row as unknown as Record<string, unknown>
      const name = (record.name ?? record.displayName ?? record.email) as string | undefined
      const id = (record.id ?? record.userId ?? record.sub) as string | undefined
      if (id && name) map.set(id, name)
    }
    return (id: string | null | undefined) => (id ? (map.get(id) ?? 'Name not reported') : '—')
  }, [people.data])

  // Recent audit, name first: a resolved person/institution name
  // leads; an unresolved actor is plainly "Name not reported"
  // (never a truncated raw ID, never an internal role), and an
  // unresolved target shows only its plain type.
  const auditActor = useMemo(() => {
    const names = new Map<string, string>()
    for (const row of people.data ?? []) {
      const record = row as unknown as Record<string, unknown>
      const name = (record.name ?? record.displayName ?? record.email) as string | undefined
      const id = (record.id ?? record.userId ?? record.sub) as string | undefined
      if (id && name) names.set(id, name)
    }
    return (actorId: string | null | undefined): string => {
      if (!actorId?.trim()) return 'Not recorded'
      const known = names.get(actorId)
      if (known) return known
      const plain = plainActor(actorId)
      // plainActor's unresolved fallback carries a truncated ref;
      // the audit list shows the plain words only.
      return plain.replace(/\s*\(ref [^)]+\)$/, '')
    }
  }, [people.data])
  const auditTarget = (row: AuditRecord): string | null => {
    const type = plainTargetType(row.targetType)
    const named =
      row.targetId && institutionName(row.targetId) !== 'Institution name not reported'
        ? institutionName(row.targetId)
        : null
    if (type && named) return `${type} · ${named}`
    return named ?? type
  }

  const recent = usePanel(() => fetchSettlements({}, { page: 1, pageSize: 5 }).then((p) => p.items))
  const failedList = usePanel(() =>
    fetchSettlements({ status: 'failed' }, { page: 1, pageSize: 5 }).then((p) => p.items),
  )
  const approvals = usePanel(() =>
    fetchApprovals({ status: 'PENDING' }, { page: 1, pageSize: 5 }),
  )
  const alerts = usePanel(() => fetchAlerts({ status: 'open' }, { page: 1, pageSize: 5 }))
  const health = usePanel(() => fetchHealth())
  const liquidity = usePanel<TreasuryData>(
    () => fetchTreasury(user?.institutionId || undefined),
    [user?.institutionId],
  )
  const rails = usePanel<RailStatus[]>(() => fetchRails())
  const audit = usePanel(() => fetchAudit({}, { page: 1, pageSize: 6 }).then((p) => p.items))

  const refreshAll = useCallback(() => {
    load()
    recent.reload()
    failedList.reload()
    approvals.reload()
    alerts.reload()
    health.reload()
    liquidity.reload()
    rails.reload()
    audit.reload()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load])

  if (state.status === 'forbidden' && !overview) {
    return (
      <>
        <PageHeader title="Today" />
        <DataStateView state={state} onRetry={load} />
      </>
    )
  }

  const loading = state.status === 'loading' && !overview
  const refreshing = state.status === 'loading' && !!overview
  const byStatus = overview?.settlementsByStatus
  // ONE settlement population for the KPI cards, the status donut
  // and the recent-settlements footer: every status key the backend
  // sent, case-folded, with `completed` merged into `confirmed`
  // (the same terminal state under two spellings). The donut used
  // to sum only six hard-coded statuses, so its centre total could
  // disagree with the cards and with the Settlements list total.
  const statusCounts = (() => {
    const counts = new Map<string, number>()
    for (const [key, value] of Object.entries(byStatus ?? {})) {
      if (typeof value !== 'number' || !Number.isFinite(value)) continue
      const status = key.trim().toLowerCase() === 'completed' ? 'confirmed' : key.trim().toLowerCase()
      if (!status) continue
      counts.set(status, (counts.get(status) ?? 0) + value)
    }
    return counts
  })()
  const statusTotal = byStatus
    ? [...statusCounts.values()].reduce((sum, value) => sum + value, 0)
    : null
  const statusScope = overview?.settlementsScope?.trim() || null
  const backendTotal =
    typeof overview?.settlementsTotal === 'number' ? overview.settlementsTotal : null
  const confirmed = byStatus ? statusCounts.get('confirmed') : undefined
  const failed = byStatus ? statusCounts.get('failed') : undefined
  const pending = byStatus ? statusCounts.get('pending') : undefined
  const pendingApprovals = overview?.counts?.directoryPending ?? approvals.data?.page.totalItems
  const needsAttention =
    failed != null && pendingApprovals != null
      ? failed + pendingApprovals
      : (failed ?? pendingApprovals)
  // Pending KYB uses the shared definition (pending + waiting +
  // additional-info from kybByStatus) so it matches Institutions /
  // KYB-KYC; counts.kybPending is only the fallback when the group
  // was not sent.
  const pendingKyb =
    overview?.counts?.directoryKybPending ??
    pendingKybCount(overview?.counts?.kybByStatus) ??
    overview?.counts?.kybPending ??
    null
  // Success rate over ONE named population: completed out of the
  // terminal settlements (completed + failed) in the same
  // by-status population as the cards/donut. The analytics rate
  // alone never stated its denominator (and its ingestion
  // population can lag the settlement record), so it is only the
  // fallback, labelled as denominator-not-reported.
  const backendSuccess = (
    overview as
      | (OverviewData & {
          successRate?: {
            completed?: number | null
            failed?: number | null
            denominator?: number | null
            ratePercent?: number | null
          } | null
        })
      | null
  )?.successRate
  const successNumerator = backendSuccess?.completed ?? confirmed
  const successDenominator =
    backendSuccess?.denominator ??
    (confirmed != null && failed != null ? confirmed + failed : null)
  const successRate = executive?.settlementSuccessRate
  const successText =
    successNumerator != null && successDenominator != null && successDenominator > 0
      ? `${((successNumerator / successDenominator) * 100).toFixed(1)}%`
      : successDenominator === 0
        ? null
        : successRate == null
          ? null
          : `${(successRate <= 1 ? successRate * 100 : successRate).toFixed(1)}%`
  const successHint =
    successNumerator != null && successDenominator != null && successDenominator > 0
      ? `${successNumerator.toLocaleString('en-US')} completed of ${successDenominator.toLocaleString('en-US')} completed + failed settlements`
      : successDenominator === 0
        ? 'No completed or failed settlements yet'
        : 'Analytics rate — denominator not reported'
  const today = overview?.today
  const settledToday = settledVolumeToday(executive)
  const todayVolumeText =
    today == null
      ? null
      : (today.settledVolumeByCurrency ?? []).length === 0
        ? '0'
        : (today.settledVolumeByCurrency ?? [])
            .map(
              (row) =>
                formatMinor(row.amountMinor, row.currency) ??
                (row.amountMajor != null
                  ? `${row.currency} ${row.amountMajor}`
                  : `${row.currency} unavailable`),
            )
            .join(' · ')

  const daily: AnalyticsDailyPoint[] | undefined = executive?.daily
  // Derive the plotted series defensively: analytics has sent
  // volume as a numeric string (a string dataKey plots as NaN —
  // the blank chart), duplicate dates as split rows, and
  // timestamp dates. Coerce to numbers, merge same-day rows by
  // summing, sort by day; a non-numeric volume is dropped, never
  // plotted as an invented zero-height day with a fake label.
  const areaData = (() => {
    const byDay = new Map<string, number>()
    for (const point of daily ?? []) {
      if (point == null || !point.date) continue
      const day = String(point.date).slice(0, 10)
      const raw = point.volume as unknown
      const value =
        typeof raw === 'number'
          ? raw
          : typeof raw === 'string' && raw.trim() !== ''
            ? Number(raw)
            : NaN
      if (!Number.isFinite(value)) continue
      byDay.set(day, (byDay.get(day) ?? 0) + Math.max(0, value))
    }
    return [...byDay.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([label, value]) => ({
        label,
        value,
        valueText: value.toLocaleString('en-US'),
      }))
  })()
  // An empty series, a missing series, or a series of zeros has
  // nothing to plot: a flat line on the axis read as a blank chart
  // card in the re-walk. Those states get one compact honest line.
  const hasDailyVolume = areaData.some((point) => point.value > 0)

  const liquidityByCurrency = (() => {
    const rows = new Map<string, { available: number; reserved: number; known: boolean }>()
    for (const position of liquidity.data?.positions ?? []) {
      if (!position?.currency) continue
      const row = rows.get(position.currency) ?? { available: 0, reserved: 0, known: false }
      if (position.availableMinor != null) {
        row.available += position.availableMinor
        row.known = true
      }
      if (position.reservedMinor != null) row.reserved += position.reservedMinor
      rows.set(position.currency, row)
    }
    return [...rows.entries()].map(([currency, row]) => ({ currency, ...row }))
  })()

  // The backend has returned the same record twice in these lists
  // (join fan-out); the UI shows each record once. Backend dedupe
  // is tracked separately — this never merges distinct records.
  const recentRows = dedupeBy(recent.data ?? [], (row) => row.id)
  const failedRows = dedupeBy(failedList.data ?? [], (row) => row.id)
  const approvalRows = dedupeBy(approvals.data?.items ?? [], (row) => row.approvalId)
  const alertRows = dedupeBy(alerts.data?.items ?? [], (row) => row.id)
  const alertGroups = (() => {
    const groups = new Map<string, { row: AlertItem; count: number }>()
    for (const row of alertRows) {
      const key = [row.title ?? '', row.source ?? '', row.severity ?? '', row.status ?? ''].join('|')
      const existing = groups.get(key)
      const rowCount = row.count ?? row.groupCount ?? 1
      if (existing) existing.count += rowCount
      else groups.set(key, { row, count: rowCount })
    }
    return [...groups.values()]
  })()
  const railRows = dedupeBy(rails.data ?? [], (row) => row.rail?.toLowerCase())
  // Rail-health buckets must sum to the rail total they sit
  // under. The backend counts distinct rails per effective
  // health (healthy/degraded/unhealthy/unknown/not-deployed/
  // not-activated/suspended/deprecated); rendering only
  // healthy+degraded+unhealthy left the rest unaccounted for, so
  // the parts never added up to the headline. Render every
  // bucket the backend sent, plus an explicit remainder for a
  // legacy payload whose buckets fall short of its own total.
  const railHealthBuckets = (() => {
    const health = overview?.railHealth as
      | (NonNullable<OverviewData['railHealth']> & {
          notDeployed?: number | null
          notActivated?: number | null
          suspended?: number | null
          deprecated?: number | null
        })
      | undefined
    if (!health) return null
    const labels: Record<string, string> = {
      healthy: 'healthy',
      up: 'healthy',
      degraded: 'degraded',
      unhealthy: 'unhealthy',
      down: 'unhealthy',
      unknown: 'unknown',
      'not-deployed': 'not deployed',
      notDeployed: 'not deployed',
      'not-activated': 'not activated',
      notActivated: 'not activated',
      suspended: 'suspended',
      deprecated: 'deprecated',
    }
    const buckets = new Map<string, number>()
    const add = (key: string, value: unknown) => {
      if (typeof value !== 'number' || !Number.isFinite(value)) return
      const label = labels[key] ?? key.replace(/[-_]+/g, ' ')
      buckets.set(label, (buckets.get(label) ?? 0) + value)
    }
    if (health.byHealth && Object.keys(health.byHealth).length > 0) {
      for (const [key, value] of Object.entries(health.byHealth)) add(key, value)
    } else {
      add('healthy', health.healthy ?? health.up)
      add('degraded', health.degraded)
      add('unhealthy', health.unhealthy ?? health.down)
      add('unknown', health.unknown)
      add('notDeployed', health.notDeployed)
      add('notActivated', health.notActivated)
      add('suspended', health.suspended)
      add('deprecated', health.deprecated)
    }
    if (buckets.size === 0) return null
    const total =
      typeof health.rails === 'number'
        ? health.rails
        : typeof overview?.counts?.rails === 'number'
          ? overview.counts.rails
          : null
    const summed = [...buckets.values()].reduce((sum, value) => sum + value, 0)
    if (total != null && summed < total) {
      buckets.set('not classified', (buckets.get('not classified') ?? 0) + (total - summed))
    }
    const order = ['healthy', 'degraded', 'unhealthy', 'unknown', 'not deployed', 'not activated', 'suspended', 'deprecated', 'not classified']
    const parts = [...buckets.entries()]
      .sort(([a], [b]) => order.indexOf(a) - order.indexOf(b))
      .map(([label, value]) => `${value} ${label}`)
    return { text: parts.join(' · '), total, summed: Math.max(summed, total ?? summed) }
  })()
  // One bar per corridor + currency: split rows summed, never duplicate bars.
  const corridorBars = (() => {
    const byKey = new Map<string, { corridor: string; currency: string; amountMinor: number }>()
    for (const row of overview?.valueByCorridor ?? []) {
      if (!row?.corridor) continue
      const currency = (row.currency ?? '').toUpperCase()
      const key = `${row.corridor}|${currency}`
      const existing = byKey.get(key)
      if (existing) existing.amountMinor += row.amountMinor ?? 0
      else byKey.set(key, { corridor: row.corridor, currency, amountMinor: row.amountMinor ?? 0 })
    }
    const perCorridor = new Map<string, number>()
    for (const row of byKey.values()) perCorridor.set(row.corridor, (perCorridor.get(row.corridor) ?? 0) + 1)
    return [...byKey.values()].map((row) => ({
      ...row,
      label: (perCorridor.get(row.corridor) ?? 0) > 1 && row.currency ? `${row.corridor} (${row.currency})` : row.corridor,
    }))
  })()
  const auditRows = dedupeBy(audit.data ?? [], (row) => row.recordId)
  const railBars = dedupeExact(
    (overview?.valueByRail ?? []).filter((row) => row != null),
    (row) => [row.rail?.toLowerCase(), row.currency, row.amountMinor],
  )

  const settlementRow = (row: SettlementSummary) => (
    <tr key={row.id}>
      <td>
        <Link
          to={`/settlements/${encodeURIComponent(row.id)}`}
          title={institutionName(row.institutionId)}
          className="block max-w-[280px] break-words font-medium text-fg hover:text-accent-text"
        >
          {institutionName(row.institutionId)}
        </Link>
        <div className="text-xs text-fg-muted">
          {row.corridor || 'Corridor not reported'} · {railName(row.rail)} · Ref {shortId(row.id)}
        </div>
      </td>
      <td className="num">
        {formatMinor(row.amountMinor, row.currency) ?? <Unavailable />}
      </td>
      <td>
        <StatusBadge status={row.status}>{STATUS_LABELS[row.status?.toLowerCase()] ?? plainAction(row.status ?? 'unknown')}</StatusBadge>
      </td>
      <td className="text-right text-xs text-fg-muted">
        {formatLagosTime(row.createdAt ?? row.updatedAt) ?? '—'}
      </td>
    </tr>
  )

  return (
    <>
      <PageHeader
        title="Today"
      />
      <RefreshBar lastUpdated={lastUpdated} loading={loading || refreshing} onRefresh={refreshAll} />

      {state.status !== 'loading' && state.status !== 'empty' ? (
        <div className="mb-4">
          {overview ? (
            <p role="alert" className="flex flex-wrap items-center gap-3 text-sm text-fg">
              Refresh failed — showing figures from {lastUpdated ? formatLagosTime(lastUpdated.toISOString()) : 'the last load'}.
              <button type="button" onClick={load} className="font-medium text-accent-text hover:underline">Retry</button>
            </p>
          ) : (
            <DataStateView state={state} onRetry={load} />
          )}
        </div>
      ) : null}

      <div className="grid grid-cols-12 gap-x-6 gap-y-8 md:gap-y-10" data-testid="overview-grid">
        {/* Row 1 — KPIs */}
        <div className="col-span-12">
          {loading ? (
            <SkeletonMetrics count={4} />
          ) : (
            <div className="metrics-row grid-12 grid-12-2 gap-4 lg:grid-12-4">
              <MetricCard
                label="Settled volume today"
                value={
                  todayVolumeText ??
                  (settledToday == null ? (
                    <Unavailable />
                  ) : (
                    settledToday.toLocaleString('en-US')
                  ))
                }
                hint={
                  today
                    ? `${today.settledCount ?? 0} settled · ${today.settlements ?? 0} today (UTC)`
                    : 'Today'
                }
                href="/settlements"
              />
              <MetricCard
                label="Completed settlements"
                value={confirmed == null ? <Unavailable /> : confirmed.toLocaleString('en-US')}
                hint={
                  statusTotal != null
                    ? `of ${statusTotal.toLocaleString('en-US')} settlements${statusScope ? ` · ${statusScope}` : ''}${pending != null ? ` · ${pending} pending` : ''}`
                    : pending != null
                      ? `${pending} pending`
                      : undefined
                }
                href="/settlements?status=confirmed"
              />
              <MetricCard
                label="Success rate"
                value={successText ?? <Unavailable />}
                hint={successHint}
                href="/settlements?status=failed"
              />
              <MetricCard
                label="Needs attention"
                value={needsAttention == null ? <Unavailable /> : needsAttention.toLocaleString('en-US')}
                hint={`${failed ?? '—'} failed · ${pendingApprovals ?? '—'} awaiting approval`}
                href="/approvals"
              />
            </div>
          )}
        </div>

        {/* Full-set headline counts (backend walk21 overview.counts):
            institutions/KYB, corridors, network and rails over the
            whole platform, not any returned page. Null = that
            source was unavailable, shown as unavailable, not zero. */}
        {overview?.counts ? (
          <div className="col-span-12">
            <div className="metrics-row grid-12 grid-12-2 gap-4 lg:grid-12-4">
              <MetricCard
                label="Institutions"
                value={overview.counts.institutions ?? <Unavailable />}
                hint={
                  pendingKyb != null
                    ? `${pendingKyb} waiting for a KYB decision`
                    : 'KYB decision count unavailable'
                }
                href="/institutions"
              />
              <MetricCard
                label="Corridors"
                value={overview.counts.corridors ?? <Unavailable />}
                hint={
                  overview.counts.corridorsByStatus?.active != null
                    ? `${overview.counts.corridorsByStatus.active} active`
                    : undefined
                }
                href="/corridors"
              />
              <MetricCard
                label="Network integrations"
                value={overview.counts.network ?? <Unavailable />}
                hint={
                  overview.counts.networkByStatus?.active != null
                    ? `${overview.counts.networkByStatus.active} active`
                    : undefined
                }
                href="/network"
              />
              <MetricCard
                label="Rails"
                value={overview.counts.rails ?? overview.railHealth?.rails ?? <Unavailable />}
                hint={
                  railHealthBuckets
                    ? `${railHealthBuckets.text}${railHealthBuckets.total != null ? ` · of ${railHealthBuckets.total} rails` : ''}`
                    : 'Rail health unavailable'
                }
                href="/rails"
              />
            </div>
          </div>
        ) : null}

        {/* Row 2 — volume chart + status donut */}
        <ChartCard
          className="col-span-12 h-auto self-start xl:col-span-8"
          title="Settlement volume by day"
          actions={
            seriesUnavailable ? (
              <span className="text-sm text-fg-muted">
                Daily series unavailable{seriesError ? ` — ${seriesError}` : ''}
              </span>
            ) : today ? (
              <span className="text-sm text-fg-muted">
                Today{' '}
                <span className="font-semibold text-fg">{todayVolumeText}</span>
              </span>
            ) : settledToday != null ? (
              <span className="text-sm text-fg-muted">
                Today <span className="font-semibold text-fg">{settledToday.toLocaleString('en-US')}</span>
              </span>
            ) : undefined
          }
          loading={loading}
        >
          {seriesUnavailable ? (
            <Empty>Daily volume unavailable.</Empty>
          ) : hasDailyVolume ? (
            <VolumeBarChart data={areaData} valueLabel="Volume" emptyText="No daily volume yet." />
          ) : (
            <Empty>No daily settlement volume reported yet.</Empty>
          )}
        </ChartCard>
        <ChartCard
          className="col-span-12 h-auto self-start xl:col-span-4"
          title="Settlements by status"
          actions={
            statusScope ? (
              <span className="text-sm text-fg-muted">{statusScope}</span>
            ) : undefined
          }
          loading={loading}
        >
          {byStatus && statusTotal != null && statusTotal > 0 ? (
            <>
              <DonutChart
                centreLabel="settlements"
                slices={[
                  ...SETTLEMENT_STATUSES.filter((status) => statusCounts.has(status)),
                  ...[...statusCounts.keys()].filter(
                    (status) => !SETTLEMENT_STATUSES.includes(status),
                  ),
                ].map((status) => ({
                  label: STATUS_LABELS[status] ?? plainAction(status),
                  value: statusCounts.get(status) as number,
                  valueText: (statusCounts.get(status) as number).toLocaleString('en-US'),
                  href: `/settlements?status=${status}`,
                  tone: SETTLEMENT_STATUS_TONES[status],
                }))}
              />
              {backendTotal != null && backendTotal !== statusTotal ? (
                <p className="pt-3 text-xs text-fg-muted">
                  {`These statuses add to ${statusTotal.toLocaleString('en-US')}. The backend reports ${backendTotal.toLocaleString('en-US')} settlements in total, so ${Math.abs(backendTotal - statusTotal).toLocaleString('en-US')} are outside the statuses above.`}
                </p>
              ) : null}
            </>
          ) : byStatus ? (
            <Empty>No settlements reported yet.</Empty>
          ) : (
            <Unavailable />
          )}
        </ChartCard>

        {/* Row 3 — corridor + rail value */}
        <ChartCard
          className="col-span-12 h-auto self-start xl:col-span-8"
          title="Value by corridor"
          actions={<ViewAll href="/corridors" />}
          loading={loading}
        >
          {overview?.valueByCorridor && corridorBars.some((row) => row.amountMinor > 0) ? (
            <HorizontalBars
              bars={corridorBars.map((row) => ({
                label: row.label,
                value: row.amountMinor,
                valueText: valueText(row.amountMinor, row.currency),
                href: `/settlements?corridor=${encodeURIComponent(row.corridor)}`,
              }))}
              emptyText="No settlement value reported by corridor."
            />
          ) : overview?.valueByCorridor ? (
            <Empty>No settlement value reported by corridor yet.</Empty>
          ) : (
            <Unavailable />
          )}
        </ChartCard>
        <ChartCard className="col-span-12 h-auto self-start xl:col-span-4" title="Value by rail" loading={loading}>
          {overview?.valueByRail && railBars.some((row) => row.amountMinor > 0) ? (
            <HorizontalBars
              bars={railBars.map((row) => ({
                label: railName(row.rail),
                value: row.amountMinor,
                valueText: valueText(row.amountMinor, row.currency),
                href: `/settlements?rail=${encodeURIComponent(row.rail)}`,
              }))}
              emptyText="No settlement value reported by rail."
            />
          ) : overview?.valueByRail ? (
            <Empty>No settlement value reported by rail yet.</Empty>
          ) : (
            <Unavailable />
          )}
        </ChartCard>

        {/* Row 4 — recent settlements + pending approvals */}
        <ChartCard
          className="col-span-12 h-auto self-start xl:col-span-7"
          title="Recent settlements"
          actions={<ViewAll href="/settlements" />}
          loading={recent.loading}
          error={recent.error}
          onRetry={recent.reload}
        >
          {recentRows.length === 0 ? (
            <Empty>No settlements yet.</Empty>
          ) : (
            <div className="table-scroll">
              <table className="ledger-table">
                <thead>
                  <tr>
                    <th >Institution</th>
                    <th >Amount</th>
                    <th >Status</th>
                    <th className="num">When</th>
                  </tr>
                </thead>
                <tbody>{recentRows.map(settlementRow)}</tbody>
              </table>
            </div>
          )}
          {byStatus ? (
            <div className="flex flex-wrap gap-x-5 gap-y-1 pt-3 text-sm text-fg-muted">
              {statusTotal != null ? (
                <span>
                  <span className="font-semibold text-fg">{statusTotal.toLocaleString('en-US')}</span>{' '}
                  settlements{statusScope ? ` · ${statusScope}` : ''}
                </span>
              ) : null}
              <span><span className="font-semibold text-fg">{confirmed ?? '—'}</span> completed</span>
              <span><span className="font-semibold text-fg">{pending ?? '—'}</span> pending</span>
              <span><span className="font-semibold text-fg">{failed ?? '—'}</span> failed</span>
            </div>
          ) : null}
        </ChartCard>
        <ChartCard
          className="col-span-12 h-auto self-start xl:col-span-5"
          title="Pending approvals"
          actions={
            pendingApprovals != null ? (
              <StatusBadge status="pending" variant={pendingApprovals === 0 ? 'neutral' : undefined}>{`${pendingApprovals} waiting`}</StatusBadge>
            ) : undefined
          }
          loading={approvals.loading}
          error={approvals.error}
          onRetry={approvals.reload}
        >
          {approvalRows.length === 0 ? (
            <Empty>Nothing waiting for a checker.</Empty>
          ) : (
            <>
            <ol className="border-t border-line">
              {approvalRows.map((row: ApprovalRecord, index: number) => (
                <li key={row.approvalId} className="flex items-center gap-3 border-b border-line py-2.5">
                  <span aria-hidden className="w-7 shrink-0 text-base font-medium text-fg-muted">
                    {String(index + 1).padStart(2, '0')}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="break-words text-sm font-medium text-fg">{approvalActionLabel(row)}</p>
                    <p className="truncate text-xs text-fg-muted">
                      {personName(row.makerId)} · {formatLagosTime(row.createdAt) ?? '—'}
                    </p>
                  </div>
                  <Link
                    to="/approvals"
                    className="shrink-0 rounded-[var(--radius-control)] border border-accent bg-accent px-3 py-1.5 text-label font-semibold text-accent-fg hover:bg-accent-deep"
                  >
                    Review
                  </Link>
                </li>
              ))}
            </ol>
            <div className="flex justify-end pt-3 text-sm">
              <ViewAll href="/approvals" label="Review queue" />
            </div>
            </>
          )}
        </ChartCard>

        {/* Row 5 — failed settlements + alerts */}
        <ChartCard
          className="col-span-12 xl:col-span-6"
          title="Failed settlements"
          actions={<ViewAll href="/settlements?status=failed" />}
          loading={failedList.loading}
          error={failedList.error}
          onRetry={failedList.reload}
        >
          {failedRows.length === 0 ? (
            <Empty>No failed settlements. </Empty>
          ) : (
            <div className="table-scroll">
              <table className="ledger-table">
                <tbody>{failedRows.map(settlementRow)}</tbody>
              </table>
            </div>
          )}
        </ChartCard>
        <ChartCard
          className="col-span-12 xl:col-span-6"
          title="Alerts"
          actions={<ViewAll href="/alerts" />}
          loading={alerts.loading}
          error={alerts.error}
          onRetry={alerts.reload}
        >
          {alertGroups.length === 0 ? (
            <Empty>No open alerts.</Empty>
          ) : (
            <ul className="divide-y divide-line">
              {alertGroups.map(({ row, count }) => (
                <li key={row.id} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <p className="break-words text-sm font-medium text-fg">{row.title ?? 'Alert'}{count > 1 ? <span className="text-fg-muted"> ×{count}</span> : null}</p>
                    <p className="truncate text-xs text-fg-muted">
                      {row.source ?? 'Source not recorded'}
                      {row.createdAt ? ` · ${formatLagosTime(row.createdAt) ?? ''}` : ''}
                      {staleNote(row.createdAt) ? (
                        <span className="block font-semibold text-danger-text">{staleNote(row.createdAt)}</span>
                      ) : null}
                    </p>
                  </div>
                  <span className="flex shrink-0 gap-1.5">
                    {row.severity ? <StatusBadge status={row.severity} /> : null}
                    {row.status ? <StatusBadge status={row.status} /> : null}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {overview?.openBreaks ? (
            <p className="mt-3 text-xs text-fg-muted">
              <Link to="/reconciliation" className="font-medium text-accent-text hover:underline">
                {`Open breaks: ${overview.openBreaks.count}`}
              </Link>
              {overview.openBreaks.oldestAgeDays != null
                ? ` · oldest ${overview.openBreaks.oldestAgeDays} days`
                : ''}
            </p>
          ) : null}
          {overview?.failedEvents ? (
            <p className="mt-1 text-xs text-fg-muted"><Link to="/events" className="font-medium text-accent-text hover:underline">{`${overview.failedEvents.count} failed events`}</Link></p>
          ) : null}
          {(() => {
            const services = health.data?.services ?? []
            const down = services.filter((s) =>
              ['down', 'unhealthy', 'failed'].includes((s.status ?? '').toLowerCase()),
            )
            const notDeployed = services.filter(
              (s) => (s.status ?? '').toLowerCase() === 'not-deployed',
            )
            if (down.length === 0 && notDeployed.length === 0) return null
            return (
              <p
                role={down.length > 0 ? 'alert' : undefined}
                className={`mt-2 rounded-[var(--radius-panel)] border px-3 py-2 text-sm text-fg ${down.length > 0 ? 'border-danger/40' : 'border-line'}`}
              >
                {down.length > 0 ? `${down.length} service${down.length === 1 ? '' : 's'} down` : 'No deployed service is down'}
                {notDeployed.length > 0
                  ? ` · ${notDeployed.length} not deployed in staging yet (${notDeployed.map((s) => plainServiceName(s.name)).join(', ')})`
                  : ''}{' '}
                — <Link to="/health" className="font-medium text-accent-text hover:underline">System health</Link>.
              </p>
            )
          })()}
        </ChartCard>

        {/* Row 6 — liquidity + rail health */}
        <ChartCard
          className="col-span-12 xl:col-span-6"
          title="Liquidity — your institution"
          actions={<ViewAll href="/treasury" label="Treasury" />}
          loading={liquidity.loading}
          error={liquidity.error}
          onRetry={liquidity.reload}
        >
          {liquidityByCurrency.length === 0 ? (
            <Empty>No treasury positions reported for your institution.</Empty>
          ) : (
            <ul className="divide-y divide-line">
              {liquidityByCurrency.map((row) => (
                <li key={row.currency} className="flex items-center justify-between gap-3 py-2.5">
                  <span className="text-sm font-medium text-fg">
                    {`${row.currency} available`}
                    <span className="block text-xs font-normal text-fg-muted">
                      Treasury position{user?.institutionId ? ` · ${institutionName(user.institutionId)}` : ''}
                    </span>
                  </span>
                  <span className="text-right">
                    <span className="block tabular-nums text-sm font-semibold text-fg">
                      {row.known ? (formatMinor(row.available, row.currency) ?? <Unavailable />) : <Unavailable />}
                    </span>
                    <span className="block text-xs text-fg-muted">
                      {`${formatMinor(row.reserved, row.currency) ?? 'unavailable'} reserved`}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </ChartCard>
        <ChartCard
          className="col-span-12 xl:col-span-6"
          title="Rail health"
          actions={<ViewAll href="/rails" />}
          loading={rails.loading}
          error={rails.error}
          onRetry={rails.reload}
        >
          {railRows.length === 0 ? (
            railHealthBuckets ? (
              <p className="py-4 text-sm text-fg">
                {railHealthBuckets.text}
                {railHealthBuckets.total != null
                  ? ` · of ${railHealthBuckets.total} rails`
                  : ''}
                {overview?.railHealth?.integrations != null
                  ? ` (${overview.railHealth.integrations} integrations)`
                  : ''}
              </p>
            ) : (
              <Empty>No rails reported.</Empty>
            )
          ) : (
            <ul className="divide-y divide-line">
              {railRows.slice(0, 6).map((rail) => {
                const corridors = rail.corridors ?? []
                const worst = corridors.some((c) => c.health === 'down')
                  ? 'down'
                  : corridors.some((c) => c.health === 'unknown')
                    ? 'unknown'
                    : corridors.length > 0
                      ? 'up'
                      : 'unknown'
                const gate = corridors[0]?.goLiveGate
                return (
                  <li key={rail.rail} className="flex items-center justify-between gap-3 py-2.5">
                    <div className="min-w-0">
                      <Link
                        to={`/rails/${encodeURIComponent(rail.rail)}`}
                        className="break-words text-sm font-medium text-fg hover:text-accent-text"
                      >
                        {railName(rail.rail)}
                      </Link>
                      <p className="truncate text-xs text-fg-muted">
                        {corridors.length === 0 ? 'No corridors configured' : `${corridors.length} corridor${corridors.length === 1 ? '' : 's'}`}
                        {corridors[0]?.environment ? ` · ${environmentLabelText(corridors[0].environment)}` : ''}
                      </p>
                    </div>
                    <span className="flex shrink-0 gap-1.5">
                      {gate && gate !== 'live' ? (
                        <StatusBadge status="planned">{NOT_LIVE_LABEL}</StatusBadge>
                      ) : null}
                      {corridors.length === 0 ? (
                        <StatusBadge status="unknown" variant="neutral">No corridors</StatusBadge>
                      ) : (
                        <StatusBadge status={worst} />
                      )}
                    </span>
                  </li>
                )
              })}
            </ul>
          )}
        </ChartCard>

        {/* Row 7 — recent audit activity */}
        <ChartCard
          className="col-span-12"
          title="Recent audit activity"
          actions={<ViewAll href="/audit" label="Audit log" />}
          loading={audit.loading}
          error={audit.error}
          onRetry={audit.reload}
        >
          {auditRows.length === 0 ? (
            <Empty>No audit activity returned.</Empty>
          ) : (
            <div className="table-scroll">
              <table className="ledger-table">
                <thead>
                  <tr>
                    <th >Who</th>
                    <th >Action</th>
                    <th >Result</th>
                    <th className="num">When</th>
                  </tr>
                </thead>
                <tbody>
                  {auditRows.map((row: AuditRecord) => (
                    <tr key={row.recordId}>
                      <td className="font-semibold text-fg">
                        {auditActor(row.actorId)}
                        {plainRole(row.actorRole) ? (
                          <span className="block text-xs font-normal text-fg-muted">{plainRole(row.actorRole)}</span>
                        ) : null}
                      </td>
                      <td className="text-fg">
                        {plainAction(row.action)}
                        {auditTarget(row) ? (
                          <span className="block text-xs text-fg-muted">{auditTarget(row)}</span>
                        ) : null}
                      </td>
                      <td>
                        <StatusBadge status={row.result} />
                      </td>
                      <td className="text-right text-xs text-fg-muted">
                        {formatLagosTime(row.createdAt) ?? '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </ChartCard>
      </div>
    </>
  )
}
