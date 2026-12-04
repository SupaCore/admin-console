import { useCallback, useEffect, useState } from 'react'
import { Card, Table } from '@heroui/react'
import {
  DataStateView,
  PageHeader,
  stateForError,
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

  const services = data?.services ?? []
  const down = services.filter((s) => s.status && s.status.toLowerCase() !== 'ok' && s.status.toLowerCase() !== 'up')

  return (
    <>
      <PageHeader
        title="System health"
        description="Per-service health/readiness from dependency-checked /ready, gateway status, outbox dead-letters, Kafka/event failures, webhook delivery failures. A down service shows its last successful check — never “unknown” with no timestamp."
      />
      <RefreshBar lastUpdated={lastUpdated} fetchMs={fetchMs} loading={state.status === 'loading'} onRefresh={load} />

      {state.status === 'loading' || data === null ? (
        <DataStateView state={state} onRetry={load} />
      ) : (
        <>
          <Card className="mb-4 border border-line bg-canvas-elevated">
            <Card.Header>
              <Card.Title>Gateway &amp; queues</Card.Title>
            </Card.Header>
            <Card.Content className="flex flex-col gap-2 text-sm">
              <p>
                Gateway status: <strong>{data.gateway?.status ?? 'unavailable'}</strong>
                {data.gateway?.lastSuccessfulCheckAt
                  ? ` (last successful check ${formatLagosTime(data.gateway.lastSuccessfulCheckAt)})`
                  : ''}
              </p>
              <p>
                Outbox dead-letters:{' '}
                <strong>{data.outboxDeadLetters ?? 'unavailable'}</strong> — a dead-letter is an
                event that never reached reconciliation (see Events).
              </p>
              <p>
                Kafka/event failures:{' '}
                <strong>{data.kafkaFailures ?? 'unavailable'}</strong>
              </p>
              <p>
                Webhook delivery failures:{' '}
                <strong>{data.webhookFailures ?? 'unavailable'}</strong>
              </p>
              {down.length > 0 ? (
                <p>
                  <strong>{down.length} service(s) down:</strong>{' '}
                  {down.map((s) => s.service).join(', ')} — last successful checks are in the table
                  below.
                </p>
              ) : (
                <p>No service reports down in this check.</p>
              )}
            </Card.Content>
          </Card>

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
                    <Table.Cell>{row.status}</Table.Cell>
                    <Table.Cell>{formatLagosTime(row.lastSuccessfulCheckAt) ?? 'unavailable'}</Table.Cell>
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
      )}
    </>
  )
}
