import { useCallback, useEffect, useState } from 'react'
import { Input } from '@heroui/react'
import {
  DataStateView,
  MetricCard,
  MetricsRow,
  PageHeader,
  SkeletonMetrics,
  SkeletonTable,
  stateForError,
  StatusBadge,
  type DataState,
  FilterBar,
  FilterField,
  LedgerTable,
  PlannedNote,
} from '../components/ui'
import RefreshBar from '../components/RefreshBar'
import { fetchHealth, type HealthData } from '../api'
import { formatLagosTime } from '../lib/money'
import { plainServiceName } from './wave5-plain'

/**
 * System health (`/health`) — Wave 5.
 *
 * Plain service names, up/down at a glance, and the last successful
 * check for anything down — never "unknown" with no timestamp.
 * Readiness is dependency-checked; a service that has never been
 * seen up says so. Counts the backend does not report here
 * (dead-letter and webhook totals live on Events) are not invented.
 */
export default function Health() {
  const [state, setState] = useState<DataState>({ status: 'loading' })
  const [data, setData] = useState<HealthData | null>(null)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [fetchMs, setFetchMs] = useState<number | null>(null)
  const [search, setSearch] = useState('')

  const load = useCallback(() => {
    const started = Date.now()
    setState({ status: 'loading' })
    fetchHealth()
      .then((result) => {
        setData(result)
        setLastUpdated(new Date())
        setFetchMs(Date.now() - started)
        setState({ status: 'empty', title: '', description: '' })
      })
      .catch((error: unknown) => {
        setState(stateForError(error))
      })
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const isLoading = state.status === 'loading'
  const isError = state.status !== 'loading' && state.status !== 'empty' && data === null

  const services = data?.services ?? []
  const up = services.filter((s) => (s.status ?? '').toLowerCase() === 'up')
  const down = services.filter((s) => (s.status ?? '').toLowerCase() !== 'up')
  const gatewayUp = (data?.gateway?.status ?? '').toLowerCase() === 'ok'

  return (
    <>
      <PageHeader
        title="System health"
        description="Which parts of SupaCore are up right now, checked against their real dependencies — and when a down service was last seen working."
      />
      <RefreshBar lastUpdated={lastUpdated} fetchMs={fetchMs} loading={isLoading} onRefresh={load} />

      {isError ? <DataStateView state={state} onRetry={load} /> : null}

      {isLoading ? (
        <>
          <SkeletonMetrics count={3} />
          <div className="mt-4">
            <SkeletonTable rows={6} cols={4} />
          </div>
        </>
      ) : data !== null ? (
        <>
          <MetricsRow className="mb-4">
            <MetricCard
              label="API gateway"
              value={gatewayUp ? 'Up' : (data.gateway?.status ?? 'unavailable')}
              hint={
                data.gateway?.checkedAt
                  ? `Checked ${formatLagosTime(data.gateway.checkedAt)}`
                  : undefined
              }
            />
            <MetricCard
              label="Services up"
              value={services.length === 0 ? 'unavailable' : `${up.length} of ${services.length}`}
              hint="Dependency-checked readiness"
            />
            <MetricCard label="Services reported" value={services.length === 0 ? 'unavailable' : services.length} />
            <MetricCard
              label="Services down"
              value={services.length === 0 ? 'unavailable' : down.length}
              hint={down.length > 0 ? 'See the table below' : 'Nothing down in this check'}
              href="/alerts"
            />
          </MetricsRow>

          {down.length > 0 ? (
            <p className="mb-4 text-sm text-fg-muted">
              <strong className="text-fg">
                {down.length} service{down.length === 1 ? '' : 's'} down:
              </strong>{' '}
              {down.map((s) => plainServiceName(s.name)).join(', ')} — last successful checks are
              in the table below.
            </p>
          ) : services.length > 0 ? (
            <p className="mb-4 text-sm text-fg-muted">Every service reports up in this check.</p>
          ) : null}

          {services.length === 0 ? (
            <DataStateView
              state={{
                status: 'empty',
                title: 'No per-service health returned',
                description:
                  'The health check returned no service list. Per-service readiness is unknown — that is not the same as “all healthy”.',
              }}
            />
          ) : (
            <div>
              <FilterBar>
                <FilterField label="Search services by name">
                  <Input aria-label="Search services" placeholder="Service name or status" value={search} onChange={(e) => setSearch(e.target.value)} />
                </FilterField>
              </FilterBar>
              <LedgerTable label="Per-service health">
                  <thead>
                    <th scope="col">Service</th>
                    <th scope="col">Status</th>
                    <th scope="col">Last successful check</th>
                    <th scope="col">Checked</th>
                  </thead>
                  <tbody>
                    {services.filter((row) => !search.trim() || [plainServiceName(row.name), row.name, row.status].filter(Boolean).join(' ').toLowerCase().includes(search.trim().toLowerCase())).map((row) => {
                      const isUp = (row.status ?? '').toLowerCase() === 'up'
                      return (
                        <tr key={row.name}>
                          <td>
                            {plainServiceName(row.name)}
                            <span className="block text-xs text-fg-muted">{row.name}</span>
                          </td>
                          <td>
                            <StatusBadge status={isUp ? 'up' : 'down'}>
                              {isUp ? 'Up' : 'Down'}
                            </StatusBadge>
                          </td>
                          <td>
                            {row.lastSuccessfulCheckAt
                              ? formatLagosTime(row.lastSuccessfulCheckAt)
                              : 'Never seen up since the gateway started'}
                          </td>
                          <td>{formatLagosTime(row.checkedAt) ?? '—'}</td>
                        </tr>
                      )
                    })}
                  </tbody>
              </LedgerTable>
            </div>
          )}
          <PlannedNote title="Disaster-recovery drills">
            Failed events and webhook failures are counted on the Events page, not here.
            Disaster-recovery drills are scheduled, not yet proven — this page does not claim
            otherwise.
          </PlannedNote>
        </>
      ) : null}
    </>
  )
}
