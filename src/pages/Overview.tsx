import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Alert } from '@heroui/react'
import {
  DataStateView,
  MetricCard,
  PageHeader,
  SkeletonMetrics,
  StatusBadge,
  stateForError,
  type DataState,
} from '../components/ui'
import { AreaChart } from '../components/charts/AreaChart'
import { ChartCard } from '../components/charts/ChartCard'
import { DonutChart } from '../components/charts/DonutChart'
import { HorizontalBars } from '../components/charts/HorizontalBars'
import type { ChartTone } from '../components/charts/BarChart'
import RefreshBar from '../components/RefreshBar'
import { formatLagosTime, formatMinor } from '../lib/money'
import { useSessionUser } from '../auth/session-context'
import {
  fetchAnalyticsExecutive,
  fetchApprovals,
  fetchAudit,
  fetchIncidents,
  fetchInstitutions,
  fetchOverview,
  fetchOverviewFallback,
  fetchRails,
  fetchSettlements,
  fetchTreasury,
  fetchUsers,
  isApiError,
  type AnalyticsDailyPoint,
  type AnalyticsExecutive,
  type ApprovalRecord,
  type AuditRecord,
  type IncidentItem,
  type OverviewData,
  type RailStatus,
  type SettlementSummary,
  type TreasuryData,
} from '../api'

/**
 * Overview (Wave 1 redesign): a 12-column desktop grid where every
 * panel reads its own real endpoint, shows a skeleton while loading,
 * and fails on its own with a plain error + Retry (the API client
 * times out at 10s — no spinner traps). Names lead every list;
 * IDs appear only as a short secondary reference. A figure the
 * backend did not return renders "unavailable", never a fake zero.
 */

const SETTLEMENT_STATUSES = ['confirmed', 'pending', 'accepted', 'failed', 'reversed', 'cancelled']

const STATUS_LABELS: Record<string, string> = {
  confirmed: 'Completed',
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
  reversed: 'warning',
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
}

function Unavailable() {
  return <span className="text-sm text-fg-muted">unavailable</span>
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="py-6 text-center text-sm text-fg-muted">{children}</p>
}

function ViewAll({ href, label = 'View all' }: { href: string; label?: string }) {
  return (
    <Link to={href} className="text-sm font-medium text-accent-text hover:underline">
      {label} →
    </Link>
  )
}

function shortId(id: string | null | undefined): string {
  if (!id) return '—'
  return id.length > 13 ? `${id.slice(0, 8)}…` : id
}

function plainAction(action: string): string {
  if (APPROVAL_LABELS[action]) return APPROVAL_LABELS[action]
  const words = action.replace(/[._-]+/g, ' ').trim()
  return words ? words[0].toUpperCase() + words.slice(1) : action
}

function panelError(error: unknown): string {
  if (isApiError(error)) {
    if (error.code === 'timeout') return 'This panel timed out. The data is unknown — it is not zero.'
    if (error.kind === 'forbidden') return 'Your role cannot see this panel.'
    if (error.kind === 'not-found') return 'This data is not available yet.'
    return error.message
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
  const [fallbackUsed, setFallbackUsed] = useState(false)
  const [seriesUnavailable, setSeriesUnavailable] = useState(false)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [fetchMs, setFetchMs] = useState<number | null>(null)

  const load = useCallback(() => {
    setState({ status: 'loading' })
    setOverview(null)
    setExecutive(null)
    setFallbackUsed(false)
    setSeriesUnavailable(false)
    const started = performance.now()

    const loadSeries = () =>
      fetchAnalyticsExecutive()
        .then((data) => {
          setExecutive(data)
          setSeriesUnavailable(false)
        })
        .catch(() => {
          setExecutive(null)
          setSeriesUnavailable(true)
        })

    fetchOverview()
      .then(async (data) => {
        setOverview(data)
        setState({ status: 'empty', title: 'No overview data', description: 'The overview endpoint returned no figures.' })
        await loadSeries()
        setFetchMs(Math.round(performance.now() - started))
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
            setFallbackUsed(true)
            setState({ status: 'empty', title: 'No overview data', description: 'The overview endpoint returned no figures.' })
            await loadSeries()
            setFetchMs(Math.round(performance.now() - started))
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
    return (id: string | null | undefined) => (id ? (map.get(id) ?? shortId(id)) : '—')
  }, [institutions.data])
  const personName = useMemo(() => {
    const map = new Map<string, string>()
    for (const row of people.data ?? []) {
      const record = row as unknown as Record<string, unknown>
      const name = (record.name ?? record.displayName ?? record.email) as string | undefined
      const id = (record.id ?? record.userId ?? record.sub) as string | undefined
      if (id && name) map.set(id, name)
    }
    return (id: string | null | undefined) => (id ? (map.get(id) ?? shortId(id)) : '—')
  }, [people.data])

  const recent = usePanel(() => fetchSettlements({}, { page: 1, pageSize: 6 }).then((p) => p.items))
  const failedList = usePanel(() =>
    fetchSettlements({ status: 'failed' }, { page: 1, pageSize: 5 }).then((p) => p.items),
  )
  const approvals = usePanel(() =>
    fetchApprovals({ status: 'PENDING' }, { page: 1, pageSize: 5 }),
  )
  const alerts = usePanel(() => fetchIncidents({}, { page: 1, pageSize: 5 }).then((p) => p.items))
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
    liquidity.reload()
    rails.reload()
    audit.reload()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load])

  if (state.status === 'forbidden' && !overview) {
    return (
      <>
        <PageHeader title="Overview" description="Did money move, where is it stuck, and who did what?" />
        <DataStateView state={state} onRetry={load} />
      </>
    )
  }

  const loading = state.status === 'loading'
  const byStatus = overview?.settlementsByStatus
  const confirmed = byStatus?.confirmed
  const failed = byStatus?.failed
  const pending = byStatus?.pending
  const pendingApprovals = approvals.data?.page.totalItems
  const needsAttention =
    failed != null && pendingApprovals != null
      ? failed + pendingApprovals
      : (failed ?? pendingApprovals)
  const successRate = executive?.settlementSuccessRate
  const successText =
    successRate == null
      ? null
      : `${(successRate <= 1 ? successRate * 100 : successRate).toFixed(1)}%`
  const settledToday = executive?.dailyVolume

  const daily: AnalyticsDailyPoint[] | undefined = executive?.daily
  const areaData =
    daily?.filter((point) => point != null).map((point) => ({
      label: point.date,
      value: point.volume ?? 0,
      valueText: (point.volume ?? 0).toLocaleString('en-US'),
    })) ?? []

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

  const settlementRow = (row: SettlementSummary) => (
    <tr key={row.id} className="border-b border-line last:border-b-0 hover:bg-canvas-subtle">
      <td className="py-2.5 pr-3">
        <Link to={`/settlements/${encodeURIComponent(row.id)}`} className="font-medium text-fg hover:text-accent-text">
          {institutionName(row.institutionId)}
        </Link>
        <div className="text-xs text-fg-muted">
          {row.corridor || '—'} · Ref {shortId(row.id)}
        </div>
      </td>
      <td className="py-2.5 pr-3 tabular-nums text-fg">
        {formatMinor(row.amountMinor, row.currency) ?? <Unavailable />}
      </td>
      <td className="py-2.5 pr-3">
        <StatusBadge status={STATUS_LABELS[row.status] ?? row.status} />
      </td>
      <td className="py-2.5 text-right text-xs text-fg-muted">
        {formatLagosTime(row.createdAt ?? row.updatedAt) ?? '—'}
      </td>
    </tr>
  )

  return (
    <>
      <PageHeader
        title="Overview"
        description="Did money move, where is it stuck, and who did what?"
      />
      <RefreshBar lastUpdated={lastUpdated} fetchMs={fetchMs} loading={loading} onRefresh={refreshAll} />

      {fallbackUsed ? (
        <Alert className="mb-4">
          <Alert.Indicator />
          <Alert.Content>
            <Alert.Title>Overview source: analytics fallback — main overview unavailable</Alert.Title>
            <Alert.Description>
              Figures come from the analytics service. Missing fields show as unavailable.
            </Alert.Description>
          </Alert.Content>
        </Alert>
      ) : null}
      {state.status !== 'loading' && state.status !== 'empty' && !overview ? (
        <div className="mb-4">
          <DataStateView state={state} onRetry={load} />
        </div>
      ) : null}

      <div className="grid grid-cols-12 gap-4">
        {/* Row 1 — KPIs */}
        <div className="col-span-12">
          {loading ? (
            <SkeletonMetrics count={4} />
          ) : (
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <MetricCard
                label="Settled today"
                value={settledToday == null ? <Unavailable /> : settledToday.toLocaleString('en-US')}
                hint="Volume as reported today (UTC)"
                href="/settlements"
              />
              <MetricCard
                label="Completed settlements"
                value={confirmed == null ? <Unavailable /> : confirmed.toLocaleString('en-US')}
                hint={pending != null ? `${pending} pending` : 'All time, as reported'}
                href="/settlements?status=confirmed"
              />
              <MetricCard
                label="Success rate"
                value={successText ?? <Unavailable />}
                hint={failed != null ? `${failed} failed` : 'As reported by analytics'}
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

        {/* Row 2 — volume chart + status donut */}
        <ChartCard
          className="col-span-12 xl:col-span-8"
          title="Settlement volume"
          description={
            seriesUnavailable
              ? 'Daily series unavailable'
              : settledToday != null
                ? `Today (UTC): ${settledToday.toLocaleString('en-US')}`
                : 'Daily volume as reported'
          }
          loading={loading}
        >
          {seriesUnavailable ? (
            <Empty>unavailable</Empty>
          ) : (
            <AreaChart data={areaData} valueLabel="Volume" emptyText="No daily volume points returned." />
          )}
        </ChartCard>
        <ChartCard
          className="col-span-12 xl:col-span-4"
          title="By status"
          description="Counts link to filtered lists"
          loading={loading}
        >
          {byStatus ? (
            <DonutChart
              centreLabel="settlements"
              slices={SETTLEMENT_STATUSES.filter((status) => byStatus[status] != null).map(
                (status) => ({
                  label: STATUS_LABELS[status] ?? status,
                  value: byStatus[status] as number,
                  valueText: String(byStatus[status]),
                  href: `/settlements?status=${status}`,
                  tone: SETTLEMENT_STATUS_TONES[status],
                }),
              )}
            />
          ) : (
            <Unavailable />
          )}
        </ChartCard>

        {/* Row 3 — corridor + rail value */}
        <ChartCard
          className="col-span-12 xl:col-span-8"
          title="Value by corridor"
          actions={<ViewAll href="/corridors" />}
          loading={loading}
        >
          {overview?.valueByCorridor ? (
            <HorizontalBars
              bars={overview.valueByCorridor.filter((row) => row != null).map((row) => ({
                label: row.corridor,
                value: row.amountMinor,
                valueText: formatMinor(row.amountMinor, row.currency) ?? 'unavailable',
                href: `/settlements?corridor=${encodeURIComponent(row.corridor)}`,
              }))}
              emptyText="No settlement value reported by corridor."
            />
          ) : (
            <Unavailable />
          )}
        </ChartCard>
        <ChartCard className="col-span-12 xl:col-span-4" title="Value by rail" loading={loading}>
          {overview?.valueByRail ? (
            <HorizontalBars
              bars={overview.valueByRail.filter((row) => row != null).map((row) => ({
                label: row.rail,
                value: row.amountMinor,
                valueText: formatMinor(row.amountMinor, row.currency) ?? 'unavailable',
                href: `/settlements?rail=${encodeURIComponent(row.rail)}`,
              }))}
              emptyText="No settlement value reported by rail."
            />
          ) : (
            <Unavailable />
          )}
        </ChartCard>

        {/* Row 4 — recent settlements + pending approvals */}
        <ChartCard
          className="col-span-12 xl:col-span-8"
          title="Recent settlements"
          actions={<ViewAll href="/settlements" />}
          loading={recent.loading}
          error={recent.error}
          onRetry={recent.reload}
        >
          {(recent.data ?? []).length === 0 ? (
            <Empty>No settlements yet.</Empty>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-line text-left text-xs uppercase tracking-wide text-fg-muted">
                    <th className="py-2 pr-3 font-medium">Institution</th>
                    <th className="py-2 pr-3 font-medium">Amount</th>
                    <th className="py-2 pr-3 font-medium">Status</th>
                    <th className="py-2 text-right font-medium">When</th>
                  </tr>
                </thead>
                <tbody>{(recent.data ?? []).map(settlementRow)}</tbody>
              </table>
            </div>
          )}
        </ChartCard>
        <ChartCard
          className="col-span-12 xl:col-span-4"
          title="Pending approvals"
          actions={
            pendingApprovals != null ? (
              <StatusBadge status="pending">{pendingApprovals} waiting</StatusBadge>
            ) : undefined
          }
          loading={approvals.loading}
          error={approvals.error}
          onRetry={approvals.reload}
        >
          {(approvals.data?.items ?? []).length === 0 ? (
            <Empty>Nothing waiting for a checker.</Empty>
          ) : (
            <ul className="divide-y divide-line">
              {(approvals.data?.items ?? []).map((row: ApprovalRecord) => (
                <li key={row.approvalId} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-fg">{plainAction(row.action)}</p>
                    <p className="truncate text-xs text-fg-muted">
                      {personName(row.makerId)} · {formatLagosTime(row.createdAt) ?? '—'}
                    </p>
                  </div>
                  <Link
                    to="/approvals"
                    className="shrink-0 rounded-[var(--radius-control)] bg-accent px-3 py-1.5 text-sm font-medium text-accent-fg hover:bg-accent-deep"
                  >
                    Review
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </ChartCard>

        {/* Row 5 — failed settlements + alerts */}
        <ChartCard
          className="col-span-12 xl:col-span-6"
          title="Failed settlements"
          description="Needs action — open one to see the plain reason"
          actions={<ViewAll href="/settlements?status=failed" />}
          loading={failedList.loading}
          error={failedList.error}
          onRetry={failedList.reload}
        >
          {(failedList.data ?? []).length === 0 ? (
            <Empty>No failed settlements. </Empty>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <tbody>{(failedList.data ?? []).map(settlementRow)}</tbody>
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
          {(alerts.data ?? []).length === 0 ? (
            <Empty>No open alerts.</Empty>
          ) : (
            <ul className="divide-y divide-line">
              {(alerts.data ?? []).map((row: IncidentItem) => (
                <li key={row.id} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-fg">{row.title ?? 'Incident'}</p>
                    <p className="truncate text-xs text-fg-muted">
                      {row.owner ? `Owner ${personName(row.owner)}` : 'No owner yet'}
                      {row.createdAt ? ` · ${formatLagosTime(row.createdAt) ?? ''}` : ''}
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
                Open breaks: {overview.openBreaks.count}
              </Link>
              {overview.openBreaks.oldestAgeDays != null
                ? ` · oldest ${overview.openBreaks.oldestAgeDays} days`
                : ''}
              {overview.failedEvents ? ` · ${overview.failedEvents.count} failed events` : ''}
            </p>
          ) : null}
        </ChartCard>

        {/* Row 6 — liquidity + rail health */}
        <ChartCard
          className="col-span-12 xl:col-span-6"
          title="Liquidity"
          description="Available by currency — reserved shown separately"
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
                  <span className="text-sm font-medium text-fg">{row.currency} available</span>
                  <span className="text-right">
                    <span className="block tabular-nums text-sm font-semibold text-fg">
                      {row.known ? (formatMinor(row.available, row.currency) ?? <Unavailable />) : <Unavailable />}
                    </span>
                    {row.reserved !== 0 ? (
                      <span className="block text-xs text-fg-muted">
                        {formatMinor(row.reserved, row.currency)} reserved
                      </span>
                    ) : null}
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
          {(rails.data ?? []).length === 0 ? (
            overview?.railHealth ? (
              <p className="py-4 text-sm text-fg">
                {overview.railHealth.up ?? '—'} up · {overview.railHealth.down ?? '—'} down ·{' '}
                {overview.railHealth.unknown ?? '—'} unknown
              </p>
            ) : (
              <Empty>No rails reported.</Empty>
            )
          ) : (
            <ul className="divide-y divide-line">
              {(rails.data ?? []).slice(0, 6).map((rail) => {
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
                        className="truncate text-sm font-medium capitalize text-fg hover:text-accent-text"
                      >
                        {rail.rail.replace(/[-_]+/g, ' ')}
                      </Link>
                      <p className="truncate text-xs text-fg-muted">
                        {corridors.length} corridor{corridors.length === 1 ? '' : 's'}
                        {corridors[0]?.environment ? ` · ${corridors[0].environment}` : ''}
                      </p>
                    </div>
                    <span className="flex shrink-0 gap-1.5">
                      {gate && gate !== 'live' ? (
                        <StatusBadge status="planned">{gate.replace(/-/g, ' ')}</StatusBadge>
                      ) : null}
                      <StatusBadge status={worst} />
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
          {(audit.data ?? []).length === 0 ? (
            <Empty>No audit activity returned.</Empty>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-line text-left text-xs uppercase tracking-wide text-fg-muted">
                    <th className="py-2 pr-3 font-medium">Who</th>
                    <th className="py-2 pr-3 font-medium">Action</th>
                    <th className="py-2 pr-3 font-medium">Result</th>
                    <th className="py-2 text-right font-medium">When</th>
                  </tr>
                </thead>
                <tbody>
                  {(audit.data ?? []).map((row: AuditRecord) => (
                    <tr key={row.recordId} className="border-b border-line last:border-b-0 hover:bg-canvas-subtle">
                      <td className="py-2.5 pr-3 font-medium text-fg">
                        {personName(row.actorId)}
                        {row.actorRole ? (
                          <span className="block text-xs font-normal text-fg-muted">{row.actorRole}</span>
                        ) : null}
                      </td>
                      <td className="py-2.5 pr-3 text-fg">
                        {plainAction(row.action)}
                        {row.targetType ? (
                          <span className="block text-xs text-fg-muted">
                            {row.targetType}
                            {row.targetId ? ` · ${shortId(row.targetId)}` : ''}
                          </span>
                        ) : null}
                      </td>
                      <td className="py-2.5 pr-3">
                        <StatusBadge status={row.result} />
                      </td>
                      <td className="py-2.5 text-right text-xs text-fg-muted">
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
