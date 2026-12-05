import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Alert, Card } from '@heroui/react'
import { DataStateView, Money, PageHeader, stateForError, type DataState } from '../components/ui'
import { BarChart, type ChartTone } from '../components/charts/BarChart'
import { formatMinor } from '../lib/money'
import { fetchOverview, fetchOverviewFallback, isApiError, type OverviewData } from '../api'
import { portalApp } from '../config/app'

/**
 * A1 Overview (`/`) — Phase A1.
 *
 * Calls `GET /api/v1/admin/overview` (contract E01). If E01 is unavailable
 * (404 / 503 / network), it falls back to the analytics rows E02/E03 and
 * says so in the UI — the fallback is labelled, never silent. Any figure
 * with no backend source renders "unavailable", never a fake zero (roadmap
 * A1, BFF contract §2.2 `meta.unavailable`). Every number links to its list.
 *
 * Open reconciliation breaks are a count only until Phase A2 (linked to
 * `/reconciliation`); rail health is a count only until Phase A2 (linked to
 * `/rails`). The BFF endpoints E04/E06/E13/E16/E17/E19/E21 are MISSING until
 * the A1 backend PR (B-06–B-11) lands — until then this page shows the
 * honest unavailable state, not fabricated figures.
 */
const SETTLEMENT_STATUSES = ['pending', 'accepted', 'confirmed', 'failed', 'reversed', 'cancelled']

/** Decorative bar-fill tones per settlement status — meaning is in the text labels, never the colour. */
const SETTLEMENT_STATUS_TONES: Record<string, ChartTone> = {
  pending: 'warning',
  accepted: 'info',
  confirmed: 'success',
  failed: 'danger',
  reversed: 'warning',
  cancelled: 'muted',
}

function StatCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Card className="border border-line bg-canvas-elevated">
      <Card.Header>
        <Card.Title>{title}</Card.Title>
      </Card.Header>
      <Card.Content>{children}</Card.Content>
    </Card>
  )
}

function Unavailable() {
  return <span className="text-sm text-fg-muted">unavailable</span>
}

export default function Overview() {
  const [state, setState] = useState<DataState>({ status: 'loading' })
  const [overview, setOverview] = useState<OverviewData | null>(null)
  const [fallbackUsed, setFallbackUsed] = useState(false)

  const load = useCallback(() => {
    setState({ status: 'loading' })
    setOverview(null)
    setFallbackUsed(false)
    fetchOverview()
      .then((data) => {
        setOverview(data)
        setState({ status: 'empty', title: 'No overview data', description: 'The overview endpoint returned no figures.' })
      })
      .catch((error: unknown) => {
        // E01 unavailable — fall back to E02/E03 analytics, labelled in the
        // UI. A 403 (or 401 / not-configured) is NOT a fallback case: the
        // caller lacks the role, and the analytics mounts would refuse the
        // same caller — show the 403 state, never silently retry elsewhere.
        const fallbackKinds = ['not-found', 'service-unavailable', 'network', 'server']
        if (!isApiError(error) || !fallbackKinds.includes(error.kind)) {
          setState(stateForError(error))
          return
        }
        fetchOverviewFallback()
          .then((data) => {
            const hasAnything =
              data.settlementsByStatus !== undefined ||
              data.valueByRail !== undefined ||
              data.valueByCorridor !== undefined ||
              data.openBreaks !== undefined ||
              data.failedEvents !== undefined ||
              data.railHealth !== undefined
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
          })
          .catch((error: unknown) => {
            setState(stateForError(error))
          })
      })
  }, [])

  useEffect(() => {
    load()
  }, [load])

  if (!overview) {
    return (
      <>
        <PageHeader title="Overview" description={portalApp.tagline} />
        <DataStateView state={state} onRetry={load} />
      </>
    )
  }

  const byStatus = overview.settlementsByStatus
  const valueByRail = overview.valueByRail
  const valueByCorridor = overview.valueByCorridor
  const openBreaks = overview.openBreaks
  const failedEvents = overview.failedEvents
  const railHealth = overview.railHealth

  return (
    <>
      <PageHeader title="Overview" description={portalApp.tagline} />
      {fallbackUsed ? (
        <Alert className="mb-4 max-w-2xl">
          <Alert.Indicator />
          <Alert.Content>
            <Alert.Title>Overview source: analytics fallback — E01 unavailable</Alert.Title>
            <Alert.Description>
              The Admin BFF overview endpoint (E01) did not answer, so these figures come from the
              analytics rows E02/E03 instead. Figures the analytics rows did not return show as
              unavailable.
            </Alert.Description>
          </Alert.Content>
        </Alert>
      ) : null}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        <StatCard title="Settlements by status">
          {byStatus ? (
            <>
              <BarChart
                title="Settlements by status chart"
                bars={SETTLEMENT_STATUSES.filter((status) => byStatus[status] !== undefined).map(
                  (status) => ({
                    label: status,
                    value: byStatus[status] as number,
                    valueText: String(byStatus[status]),
                    href: `/settlements?status=${status}`,
                    tone: SETTLEMENT_STATUS_TONES[status],
                  }),
                )}
              />
            <ul className="flex flex-col gap-1 text-sm">
              {SETTLEMENT_STATUSES.map((status) => (
                <li key={status} className="flex justify-between gap-2">
                  <span className="capitalize">{status}</span>
                  {byStatus[status] === undefined ? (
                    <Unavailable />
                  ) : (
                    <Link className="font-mono text-accent-text underline" to={`/settlements?status=${status}`}>
                      {byStatus[status]}
                    </Link>
                  )}
                </li>
              ))}
            </ul>
            </>
          ) : (
            <Unavailable />
          )}
        </StatCard>

        <StatCard title="Value by rail">
          {valueByRail ? (
            valueByRail.length === 0 ? (
              <p className="text-sm text-fg-muted">No settlement value reported by rail.</p>
            ) : (
              <>
              <BarChart
                title="Value by rail chart"
                bars={valueByRail.map((row) => ({
                  label: row.rail,
                  value: row.amountMinor,
                  valueText: formatMinor(row.amountMinor, row.currency) ?? 'unavailable',
                  href: `/settlements?rail=${encodeURIComponent(row.rail)}`,
                }))}
              />
              <ul className="flex flex-col gap-1 text-sm">
                {valueByRail.map((row) => (
                  <li key={`${row.rail}-${row.currency}`} className="flex justify-between gap-2">
                    <Link className="text-accent-text underline" to={`/settlements?rail=${encodeURIComponent(row.rail)}`}>
                      {row.rail}
                    </Link>
                    <Money amountMinor={row.amountMinor} currency={row.currency} />
                  </li>
                ))}
              </ul>
              </>
            )
          ) : (
            <Unavailable />
          )}
        </StatCard>

        <StatCard title="Value by corridor">
          {valueByCorridor ? (
            valueByCorridor.length === 0 ? (
              <p className="text-sm text-fg-muted">No settlement value reported by corridor.</p>
            ) : (
              <>
              <BarChart
                title="Value by corridor chart"
                bars={valueByCorridor.map((row) => ({
                  label: row.corridor,
                  value: row.amountMinor,
                  valueText: formatMinor(row.amountMinor, row.currency) ?? 'unavailable',
                  href: `/settlements?corridor=${encodeURIComponent(row.corridor)}`,
                }))}
              />
              <ul className="flex flex-col gap-1 text-sm">
                {valueByCorridor.map((row) => (
                  <li key={`${row.corridor}-${row.currency}`} className="flex justify-between gap-2">
                    <Link
                      className="text-accent-text underline"
                      to={`/settlements?corridor=${encodeURIComponent(row.corridor)}`}
                    >
                      {row.corridor}
                    </Link>
                    <Money amountMinor={row.amountMinor} currency={row.currency} />
                  </li>
                ))}
              </ul>
              </>
            )
          ) : (
            <Unavailable />
          )}
        </StatCard>

        <StatCard title="Open reconciliation breaks">
          {openBreaks ? (
            <p className="text-sm">
              <Link className="font-mono text-accent-text underline" to="/reconciliation">
                {openBreaks.count}
              </Link>{' '}
              <span className="text-fg-muted">
                open{openBreaks.oldestAgeDays !== undefined ? `, oldest ${openBreaks.oldestAgeDays} day(s)` : ''} —
                count only until Phase A2.
              </span>
            </p>
          ) : (
            <Unavailable />
          )}
        </StatCard>

        <StatCard title="Failed / fail-closed events">
          {failedEvents ? (
            <p className="text-sm">
              <Link className="font-mono text-accent-text underline" to="/settlements?status=failed">
                {failedEvents.count}
              </Link>{' '}
              <span className="text-fg-muted">failed events</span>
            </p>
          ) : (
            <Unavailable />
          )}
        </StatCard>

        <StatCard title="Rail health">
          {railHealth ? (
            <p className="text-sm">
              <Link className="font-mono text-accent-text underline" to="/rails">
                {railHealth.up} up · {railHealth.down} down · {railHealth.unknown} unknown
              </Link>{' '}
              <span className="text-fg-muted">— count only until Phase A2.</span>
            </p>
          ) : (
            <Unavailable />
          )}
        </StatCard>
      </div>
    </>
  )
}
