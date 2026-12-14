import { useCallback, useEffect, useState } from 'react'
import { Table } from '@heroui/react'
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
} from '../components/ui'
import RefreshBar from '../components/RefreshBar'
import { fetchHealth, type HealthData } from '../api'
import { formatLagosTime } from '../lib/money'

/**
 * A20 System health (`/health`) — Phase A4.
 *
 * Per-service health/readiness from dependency-checked `/ready` (not static
 * `/health`), gateway status, outbox dead-letters, Kafka/event failures,
 * webhook delivery failures. A service that is down shows as down with the
 * last successful check time — never "unknown" with no timestamp.
 *
 * Endpoint status: E96 is MISSING (B-30/B-36) — the page calls it and
 * renders the backend's honest 404 until it lands. Admin health must use
 * `/ready`, never `/health` alone (contract E99).
 */
export default function Health() {
  const [state, setState] = useState<DataState>({ status: 'loading' })
  const [data, setData] = useState<HealthData | null>(null)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [fetchMs, setFetchMs] = useState<number | null>(null)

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
  const down = services.filter(
    (s) => s.status && s.status.toLowerCase() !== 'ok' && s.status.toLowerCase() !== 'up',
  )

  const gatewayStatus = data?.gateway?.status ?? 'unavailable'
  const gatewayHint =
    data?.gateway?.lastSuccessfulCheckAt
      ? `Last check ${formatLagosTime(data.gateway.lastSuccessfulCheckAt)}`
      : undefined

  return (
    <>
      <PageHeader
        title="System health"
        description="Per-service health/readiness from dependency-checked /ready, gateway status, outbox dead-letters, Kafka/event failures, webhook delivery failures. A down service shows its last successful check — never “unknown” with no timestamp."
      />
      <RefreshBar lastUpdated={lastUpdated} fetchMs={fetchMs} loading={isLoading} onRefresh={load} />

      {isError ? <DataStateView state={state} onRetry={load} /> : null}

      {isLoading ? (
        <>
          <SkeletonMetrics count={4} />
          <div className="mt-4">
            <SkeletonTable rows={6} cols={5} />
          </div>
        </>
      ) : data !== null ? (
        <>
          <MetricsRow className="mb-4">
            <MetricCard label="Gateway status" value={gatewayStatus} hint={gatewayHint} href="/events" />
            <MetricCard
              label="Outbox dead-letters"
              value={data.outboxDeadLetters ?? 'unavailable'}
              hint="Events that never reached reconciliation"
              href="/events"
            />
            <MetricCard
              label="Kafka / event failures"
              value={data.kafkaFailures ?? 'unavailable'}
            />
            <MetricCard
              label="Webhook failures"
              value={data.webhookFailures ?? 'unavailable'}
              href="/events"
            />
          </MetricsRow>

          {down.length > 0 ? (
            <p className="mb-4 text-sm text-fg-muted">
              <strong className="text-fg">{down.length} service(s) down:</strong>{' '}
              {down.map((s) => s.service).join(', ')} — last successful checks are in the table
              below.
            </p>
          ) : (
            <p className="mb-4 text-sm text-fg-muted">No service reports down in this check.</p>
          )}

          {services.length === 0 ? (
            <DataStateView
              state={{
                status: 'empty',
                title: 'No per-service health returned',
                description:
                  'The health endpoint returned no service list. Per-service readiness is unknown — it is not “all healthy”.',
              }}
            />
          ) : (
            <Table aria-label="Per-service health">
              <Table.Content>
                <Table.Header>
                  <Table.Column isRowHeader>Service</Table.Column>
                  <Table.Column>Status</Table.Column>
                  <Table.Column>Last successful check</Table.Column>
                  <Table.Column>Last checked</Table.Column>
                  <Table.Column>Detail</Table.Column>
                </Table.Header>
                <Table.Body>
                  {services.map((row) => (
                    <Table.Row key={row.service}>
                      <Table.Cell>
                        <span className="font-mono">{row.service}</span>
                      </Table.Cell>
                      <Table.Cell>
                        <StatusBadge status={row.status ?? 'unknown'} />
                      </Table.Cell>
                      <Table.Cell>
                        {formatLagosTime(row.lastSuccessfulCheckAt) ?? 'unavailable'}
                      </Table.Cell>
                      <Table.Cell>{formatLagosTime(row.lastCheckedAt) ?? '—'}</Table.Cell>
                      <Table.Cell>{row.detail ?? '—'}</Table.Cell>
                    </Table.Row>
                  ))}
                </Table.Body>
              </Table.Content>
            </Table>
          )}
          <p className="mt-4 text-sm text-fg-muted">
            Readiness is dependency-checked <span className="font-mono">/ready</span>, never the
            static <span className="font-mono">/health</span> OK. Disaster-recovery state (drills,
            restores) is not proven here — DR drills are still scheduled, not proven (RX-004).
          </p>
        </>
      ) : null}
    </>
  )
}