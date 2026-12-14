import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Alert, Table } from '@heroui/react'
import {
  DataStateView,
  PageHeader,
  SkeletonTable,
  StatusBadge,
  stateForError,
  type DataState,
} from '../components/ui'
import RefreshBar from '../components/RefreshBar'
import { fetchRails, type GoLiveGate, type RailStatus } from '../api'
import { formatLagosTime } from '../lib/money'

/**
 * A7 Rails & corridors (`/rails`) — Phase A2.
 *
 * Calls E23 `GET /api/v1/admin/rails`. Per rail + corridor: environment
 * (sandbox/testnet only), health, GetStatus liveness, auth status (named
 * missing credential, never the secret), last successful poll, go-live
 * gate state.
 *
 * Hard rule (roadmap §2.3, contract E23): a rail that has not passed its
 * go-live gate must never show as "live". Only `goLiveGate === 'live'`
 * renders the word "live"; every other gate renders its own state plus
 * the blocking reason where the backend returned one.
 */
export function goLiveLabel(gate: GoLiveGate): string {
  switch (gate) {
    case 'live':
      return 'live'
    case 'not-started':
      return 'not started'
    case 'sandbox':
      return 'sandbox'
    case 'uat':
      return 'UAT'
    case 'go-live-gated':
      return 'go-live gated'
    default:
      return gate
  }
}

export default function Rails() {
  const [state, setState] = useState<DataState>({ status: 'loading' })
  const [rails, setRails] = useState<RailStatus[]>([])
  const [loaded, setLoaded] = useState(false)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [fetchMs, setFetchMs] = useState<number | null>(null)
  const [loading, setLoading] = useState(true)

  const load = useCallback(() => {
    const started = Date.now()
    setLoading(true)
    setState({ status: 'loading' })
    setLoaded(false)
    fetchRails()
      .then((result) => {
        setRails(result)
        setLoaded(true)
        setLoading(false)
        setLastUpdated(new Date())
        setFetchMs(Date.now() - started)
        if (result.length === 0) {
          setState({
            status: 'empty',
            title: 'No rails configured',
            description:
              'The Integration Registry (A25) has no rails to show. A rail with no go-live gate result shows this empty state — it is not the same as a live rail.',
          })
        }
      })
      .catch((error: unknown) => {
        setLoading(false)
        setState(stateForError(error))
      })
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const hasData = loaded && rails.length > 0

  return (
    <>
      <PageHeader
        title="Rails & corridors"
        description="Per rail and corridor: environment, health, GetStatus liveness, auth status, last poll, go-live gate state. A rail that has not passed its go-live gate never shows as live."
      />
      <RefreshBar lastUpdated={lastUpdated} fetchMs={fetchMs} loading={loading} onRefresh={load} />
      <Alert className="mb-4 max-w-2xl">
        <Alert.Indicator />
        <Alert.Content>
          <Alert.Title>Go-live gate, not a status light</Alert.Title>
          <Alert.Description>
            “Live” means the rail passed its go-live gate. Sandbox and testnet
            rails are shown as sandbox or testnet — never as live, and never
            as operational.
          </Alert.Description>
        </Alert.Content>
      </Alert>

      {state.status === 'error' ||
      state.status === 'forbidden' ||
      state.status === 'not-found' ||
      state.status === 'unavailable' ||
      state.status === 'not-configured' ? (
        <DataStateView state={state} onRetry={load} />
      ) : !loaded && state.status === 'loading' ? (
        <SkeletonTable cols={8} />
      ) : !hasData ? (
        <DataStateView state={state} onRetry={load} />
      ) : null}

      {hasData ? (
        <>
        <div className="overflow-hidden rounded-[var(--radius-panel)] border border-line bg-canvas-elevated">
            <Table aria-label="Rails and corridors">
              <Table.Content>
                <Table.Header>
                  <Table.Column isRowHeader>Rail</Table.Column>
                  <Table.Column>Corridor</Table.Column>
                  <Table.Column>Environment</Table.Column>
                  <Table.Column>Health</Table.Column>
                  <Table.Column>GetStatus</Table.Column>
                  <Table.Column>Credential</Table.Column>
                  <Table.Column>Last poll</Table.Column>
                  <Table.Column>Go-live gate</Table.Column>
                </Table.Header>
                <Table.Body>
                  {rails.flatMap((rail) =>
                    // `corridors` arrives as `null` for a rail with no
                    // corridors (Go nil slice); the API layer normalises
                    // it to `[]`, and this guard is defence in depth.
                    (rail.corridors ?? []).map((corridor) => {
                      const credential = corridor.credential ?? {
                        present: false as const,
                        missingCredentialName: 'unknown',
                      }
                      return (
                      <Table.Row key={`${rail.rail}:${corridor.corridor}`}>
                        <Table.Cell>
                          <Link
                            className="font-mono text-accent underline"
                            to={`/rails/${encodeURIComponent(rail.rail)}`}
                          >
                            {rail.rail}
                          </Link>
                        </Table.Cell>
                        <Table.Cell>{corridor.corridor}</Table.Cell>
                        <Table.Cell>{corridor.environment}</Table.Cell>
                        <Table.Cell>
                          {corridor.health ? <StatusBadge status={corridor.health} /> : '—'}
                        </Table.Cell>
                        <Table.Cell>
                          {corridor.getStatus ? <StatusBadge status={corridor.getStatus} /> : '—'}
                        </Table.Cell>
                        <Table.Cell>
                          {credential.present ? (
                            'present'
                          ) : (
                            <span>
                              missing: <span className="font-mono">{credential.missingCredentialName}</span>
                            </span>
                          )}
                        </Table.Cell>
                        <Table.Cell>{formatLagosTime(corridor.lastPollAt) ?? '—'}</Table.Cell>
                        <Table.Cell>
                          {goLiveLabel(corridor.goLiveGate)}
                          {corridor.goLiveGate !== 'live' && corridor.gateBlockingReason ? (
                            <span className="block text-xs text-fg-muted">{corridor.gateBlockingReason}</span>
                          ) : null}
                        </Table.Cell>
                      </Table.Row>
                      )
                    }),
                  )}
                </Table.Body>
              </Table.Content>
            </Table>
        </div>
            <p className="mt-4 text-sm text-fg-muted">
              Rail and corridor controls (pause, resume) live on the{' '}
              <Link className="text-accent underline" to="/rails">
                rail detail page
              </Link>{' '}
              — select a rail above. The full integration catalogue is under{' '}
              <Link className="text-accent underline" to="/network">
                Network &amp; integrations
              </Link>
              .
            </p>
        </>
      ) : null}
    </>
  )
}
