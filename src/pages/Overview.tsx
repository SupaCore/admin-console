import { useCallback, useEffect, useState } from 'react'
import { Alert } from '@heroui/react'
import {
  DataStateView,
  MetricCard,
  MetricsRow,
  PageHeader,
  SkeletonChart,
  SkeletonMetrics,
  stateForError,
  type DataState,
} from '../components/ui'
import { AreaChart } from '../components/charts/AreaChart'
import { ChartCard } from '../components/charts/ChartCard'
import { HorizontalBars } from '../components/charts/HorizontalBars'
import type { ChartTone } from '../components/charts/BarChart'
import RefreshBar from '../components/RefreshBar'
import { formatMinor } from '../lib/money'
import {
  fetchAnalyticsExecutive,
  fetchOverview,
  fetchOverviewFallback,
  isApiError,
  type AnalyticsDailyPoint,
  type AnalyticsExecutive,
  type OverviewData,
} from '../api'
import { portalApp } from '../config/app'

const SETTLEMENT_STATUSES = ['pending', 'accepted', 'confirmed', 'failed', 'reversed', 'cancelled']

const SETTLEMENT_STATUS_TONES: Record<string, ChartTone> = {
  pending: 'warning',
  accepted: 'info',
  confirmed: 'success',
  failed: 'danger',
  reversed: 'warning',
  cancelled: 'muted',
}

function Unavailable() {
  return <span className="text-sm text-fg-muted">unavailable</span>
}

function formatVolumeText(volume: number): string {
  return volume.toLocaleString('en-US')
}

export default function Overview() {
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
                  'The overview endpoint (E01) and the analytics fallback (E02/E03) are both unavailable. The figures are unknown — they are not zero.',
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

  const loading = state.status === 'loading' || overview === null

  if (state.status !== 'loading' && state.status !== 'empty' && !overview) {
    return (
      <>
        <PageHeader title="Overview" description={portalApp.tagline} />
        <DataStateView state={state} onRetry={load} />
      </>
    )
  }

  const byStatus = overview?.settlementsByStatus
  const valueByRail = overview?.valueByRail
  const valueByCorridor = overview?.valueByCorridor
  const openBreaks = overview?.openBreaks
  const failedEvents = overview?.failedEvents
  const railHealth = overview?.railHealth

  const confirmed = byStatus?.confirmed
  const failed = byStatus?.failed
  const pending = byStatus?.pending

  const daily: AnalyticsDailyPoint[] | undefined = executive?.daily
  const areaData =
    daily?.filter((point) => point != null).map((point) => ({
      label: point.date,
      value: point.volume ?? 0,
      valueText: formatVolumeText(point.volume ?? 0),
    })) ?? []

  return (
    <>
      <PageHeader title="Overview" description={portalApp.tagline} />
      <RefreshBar lastUpdated={lastUpdated} fetchMs={fetchMs} loading={loading} onRefresh={load} />

      {fallbackUsed ? (
        <Alert className="mb-4">
          <Alert.Indicator />
          <Alert.Content>
            <Alert.Title>Overview source: analytics fallback — E01 unavailable</Alert.Title>
            <Alert.Description>
              Figures come from analytics rows E02/E03. Missing fields show as unavailable.
            </Alert.Description>
          </Alert.Content>
        </Alert>
      ) : null}

      {loading ? (
        <div className="flex flex-col gap-4">
          <SkeletonMetrics count={4} />
          <SkeletonChart />
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <MetricsRow>
            <MetricCard
              label="Confirmed"
              value={confirmed == null ? <Unavailable /> : confirmed}
              hint="Settlements"
              href="/settlements?status=confirmed"
            />
            <MetricCard
              label="Failed"
              value={failed == null ? <Unavailable /> : failed}
              hint="Settlements"
              href="/settlements?status=failed"
            />
            <MetricCard
              label="Open breaks"
              value={openBreaks == null ? <Unavailable /> : (openBreaks.count ?? <Unavailable />)}
              hint={
                openBreaks?.oldestAgeDays != null
                  ? `Oldest ${openBreaks.oldestAgeDays}d`
                  : 'Reconciliation'
              }
              href="/reconciliation"
            />
            <MetricCard
              label="Rail health"
              value={
                railHealth == null ? (
                  <Unavailable />
                ) : (
                  `${railHealth.up ?? '—'}↑ ${railHealth.down ?? '—'}↓`
                )
              }
              hint={
                railHealth
                  ? `${railHealth.unknown ?? '—'} unknown · ${failedEvents?.count ?? '—'} failed events`
                  : 'Rails'
              }
              href="/rails"
            />
          </MetricsRow>

          <div className="grid gap-4 lg:grid-cols-5">
            <ChartCard
              className="lg:col-span-3"
              title="Settlement volume"
              description={
                seriesUnavailable
                  ? 'Daily series unavailable (E02)'
                  : executive?.dailyVolume != null
                    ? `Today (UTC): ${formatVolumeText(executive.dailyVolume)}`
                    : 'Daily volume from analytics executive'
              }
            >
              {seriesUnavailable ? (
                <p className="py-12 text-center text-sm text-fg-muted">unavailable</p>
              ) : (
                <AreaChart data={areaData} valueLabel="Volume" emptyText="No daily volume points returned." />
              )}
            </ChartCard>

            <ChartCard className="lg:col-span-2" title="By status" description="Counts link to filtered lists">
              {byStatus ? (
                <HorizontalBars
                  bars={SETTLEMENT_STATUSES.filter((status) => byStatus[status] != null).map(
                    (status) => ({
                      label: status,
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
              {pending != null ? (
                <p className="mt-3 text-xs text-fg-muted">
                  Pending: <span className="tabular-nums text-fg">{pending}</span>
                </p>
              ) : null}
            </ChartCard>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <ChartCard title="Value by rail">
              {valueByRail ? (
                <HorizontalBars
                  bars={valueByRail.filter((row) => row != null).map((row) => ({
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
            <ChartCard title="Value by corridor">
              {valueByCorridor ? (
                <HorizontalBars
                  bars={valueByCorridor.filter((row) => row != null).map((row) => ({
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
          </div>
        </div>
      )}
    </>
  )
}
