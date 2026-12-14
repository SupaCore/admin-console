import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Alert, Card, Table } from '@heroui/react'
import { ListBox, Select } from '../components/ui/Select'
import {
  DataStateView,
  Money,
  PageHeader,
  SkeletonTable,
  StatusBadge,
  stateForError,
  type DataState,
} from '../components/ui'
import RefreshBar from '../components/RefreshBar'
import { RoleGate } from '../auth/session-context'
import {
  fetchRailDetail,
  newIdempotencyKey,
  requestCorridorPause,
  requestCorridorResume,
  requestRailPause,
  requestRailResume,
  type RailDetail as RailDetailData,
} from '../api'
import { formatLagosTime } from '../lib/money'
import { goLiveLabel } from './Rails'
import { ApprovalReceipt, ReasonAction } from './wave3'
import { plainStatus } from './wave3-helpers'

/**
 * Rail detail — Wave 3. Pause/resume the whole rail or one corridor.
 * Every request is dual control: filed by one admin, approved by a
 * different admin before new settlements are blocked or reopened.
 * Settlements already moving are listed, never hidden or cancelled.
 */
export default function RailDetail() {
  const { rail = '' } = useParams()
  const [state, setState] = useState<DataState>({ status: 'loading' })
  const [detail, setDetail] = useState<RailDetailData | null>(null)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [fetchMs, setFetchMs] = useState<number | null>(null)
  const [loading, setLoading] = useState(true)
  const [pauseScope, setPauseScope] = useState<'rail' | 'corridor'>('rail')
  const [pauseCorridor, setPauseCorridor] = useState('')

  const load = useCallback(() => {
    if (!rail) {
      setState({ status: 'not-found', message: 'No rail was named in the address.' })
      setLoading(false)
      return
    }
    const started = Date.now()
    setLoading(true)
    setState({ status: 'loading' })
    setDetail(null)
    fetchRailDetail(rail)
      .then((result) => {
        setDetail(result)
        setLastUpdated(new Date())
        setFetchMs(Date.now() - started)
        setLoading(false)
        setState({ status: 'empty', title: '', description: '' })
      })
      .catch((error: unknown) => {
        setLoading(false)
        setState(stateForError(error))
      })
  }, [rail])

  useEffect(() => {
    load()
  }, [load])

  const corridorNames = (detail?.corridors ?? []).map((c) => c.corridor)

  return (
    <>
      <PageHeader
        title={`Rail: ${rail || '—'}`}
        description="Corridors on this rail, settlements still moving, pause history, and pause/resume controls."
      />
      <p className="mb-4 text-sm text-fg-muted">
        <Link className="text-accent underline" to="/rails">← Back to Rails</Link>
      </p>
      <RefreshBar lastUpdated={lastUpdated} fetchMs={fetchMs} loading={loading} onRefresh={load} />

      {state.status === 'error' || state.status === 'forbidden' || state.status === 'not-found' ||
      state.status === 'unavailable' || state.status === 'not-configured' ? (
        <DataStateView state={state} onRetry={load} />
      ) : loading && detail === null ? (
        <SkeletonTable cols={7} />
      ) : detail === null ? (
        <DataStateView state={state} onRetry={load} />
      ) : null}

      {detail ? (
        <>
          {detail.paused ? (
            <Alert className="mb-4 max-w-2xl">
              <Alert.Indicator />
              <Alert.Content>
                <Alert.Title>This rail is paused</Alert.Title>
                <Alert.Description>
                  Paused{detail.pausedBy ? ` by ${detail.pausedBy}` : ''}
                  {detail.pausedAt ? ` at ${formatLagosTime(detail.pausedAt) ?? detail.pausedAt}` : ''}
                  {detail.pauseReason ? ` — ${detail.pauseReason}` : ''}. New settlements are
                  blocked; settlements already moving are listed below.
                </Alert.Description>
              </Alert.Content>
            </Alert>
          ) : null}

          <Card className="mb-4 border border-line bg-canvas-elevated">
            <Card.Header><Card.Title>Corridors on this rail</Card.Title></Card.Header>
            <Card.Content>
              {(detail.corridors ?? []).length ? (
                <div className="overflow-hidden rounded-[var(--radius-panel)] border border-line">
                  <Table aria-label="Corridors on this rail">
                    <Table.Content>
                      <Table.Header>
                        <Table.Column isRowHeader>Corridor</Table.Column>
                        <Table.Column>Environment</Table.Column>
                        <Table.Column>Health</Table.Column>
                        <Table.Column>Responding?</Table.Column>
                        <Table.Column>Credential</Table.Column>
                        <Table.Column>Last checked</Table.Column>
                        <Table.Column>Go-live</Table.Column>
                      </Table.Header>
                      <Table.Body>
                        {(detail.corridors ?? []).map((corridor) => {
                          const credential = corridor.credential ?? { present: false as const, missingCredentialName: 'unknown' }
                          return (
                            <Table.Row key={corridor.corridor}>
                              <Table.Cell><Link className="text-accent underline" to="/corridors">{corridor.corridor}</Link></Table.Cell>
                              <Table.Cell>{plainStatus(corridor.environment)}</Table.Cell>
                              <Table.Cell>{corridor.health ? <StatusBadge status={corridor.health}>{plainStatus(corridor.health)}</StatusBadge> : '—'}</Table.Cell>
                              <Table.Cell>{corridor.getStatus === 'live' ? 'Yes' : corridor.getStatus === 'stored-only' ? 'Stored status only' : corridor.getStatus === 'unreachable' ? 'No — unreachable' : '—'}</Table.Cell>
                              <Table.Cell>{credential.present ? 'Present' : `Missing: ${credential.missingCredentialName}`}</Table.Cell>
                              <Table.Cell>{formatLagosTime(corridor.lastPollAt) ?? 'Never'}</Table.Cell>
                              <Table.Cell>
                                {goLiveLabel(corridor.goLiveGate)}
                                {corridor.goLiveGate !== 'live' && corridor.gateBlockingReason ? (
                                  <span className="block text-xs text-fg-muted">{corridor.gateBlockingReason}</span>
                                ) : null}
                              </Table.Cell>
                            </Table.Row>
                          )
                        })}
                      </Table.Body>
                    </Table.Content>
                  </Table>
                </div>
              ) : (
                <p className="text-sm text-fg-muted">This rail serves no corridors yet.</p>
              )}
            </Card.Content>
          </Card>

          <Card className="mb-4 border border-line bg-canvas-elevated">
            <Card.Header><Card.Title>Settlements still moving on this rail</Card.Title></Card.Header>
            <Card.Content>
              {detail.inFlightSettlements && detail.inFlightSettlements.length > 0 ? (
                <Table aria-label="In-flight settlements">
                  <Table.Content>
                    <Table.Header>
                      <Table.Column isRowHeader>Settlement</Table.Column>
                      <Table.Column>Status</Table.Column>
                      <Table.Column>Amount</Table.Column>
                    </Table.Header>
                    <Table.Body>
                      {detail.inFlightSettlements.map((s) => (
                        <Table.Row key={s.id}>
                          <Table.Cell>
                            <Link className="font-mono text-accent underline" to={`/settlements/${encodeURIComponent(s.id)}`}>{s.id}</Link>
                          </Table.Cell>
                          <Table.Cell>{s.status ? <StatusBadge status={s.status}>{plainStatus(s.status)}</StatusBadge> : '—'}</Table.Cell>
                          <Table.Cell>
                            {s.amountMinor === null || s.amountMinor === undefined
                              ? <span className="text-fg-muted">unavailable</span>
                              : <Money amountMinor={s.amountMinor} currency={s.currency ?? 'NGN'} />}
                          </Table.Cell>
                        </Table.Row>
                      ))}
                    </Table.Body>
                  </Table.Content>
                </Table>
              ) : (
                <p className="text-sm text-fg-muted">
                  None right now. A pause never cancels settlements already moving — when there
                  are any, they are listed here.
                </p>
              )}
            </Card.Content>
          </Card>

          <Card className="mb-4 border border-line bg-canvas-elevated">
            <Card.Header><Card.Title>Pause history</Card.Title></Card.Header>
            <Card.Content>
              {detail.pauseHistory && detail.pauseHistory.length > 0 ? (
                <Table aria-label="Pause history">
                  <Table.Content>
                    <Table.Header>
                      <Table.Column isRowHeader>Action</Table.Column>
                      <Table.Column>Who</Table.Column>
                      <Table.Column>Reason</Table.Column>
                      <Table.Column>When</Table.Column>
                    </Table.Header>
                    <Table.Body>
                      {detail.pauseHistory.map((entry, index) => (
                        <Table.Row key={`${entry.action}-${entry.createdAt ?? index}`}>
                          <Table.Cell>{plainStatus(entry.action)}</Table.Cell>
                          <Table.Cell>{entry.actorId ?? '—'}</Table.Cell>
                          <Table.Cell>{entry.reason ?? '—'}</Table.Cell>
                          <Table.Cell>{formatLagosTime(entry.createdAt) ?? '—'}</Table.Cell>
                        </Table.Row>
                      ))}
                    </Table.Body>
                  </Table.Content>
                </Table>
              ) : (
                <p className="text-sm text-fg-muted">No pause or resume has been recorded for this rail.</p>
              )}
            </Card.Content>
          </Card>

          <RoleGate action="mutate">
            <div className="grid gap-4 lg:grid-cols-2">
              <ReasonAction
                title="Pause new settlements"
                description="Files a pause request for a second admin to approve. Until they approve, nothing is paused. Once approved, new settlements are blocked; ones already moving finish normally. Only one pause can be active at a time — if another is active, this will say so."
                buttonLabel="Review & file pause"
                confirmLabel={pauseScope === 'rail' ? `pause rail ${rail}` : `pause corridor ${pauseCorridor || '(choose one)'}`}
                onSubmit={async (reason) => {
                  if (pauseScope === 'corridor' && !pauseCorridor) {
                    throw new Error('Choose the corridor to pause.')
                  }
                  const approval = pauseScope === 'rail'
                    ? await requestRailPause(rail, reason, { idempotencyKey: newIdempotencyKey() })
                    : await requestCorridorPause(pauseCorridor, reason, { idempotencyKey: newIdempotencyKey() })
                  return <ApprovalReceipt approval={approval} what={pauseScope === 'rail' ? `Pausing rail ${rail}` : `Pausing corridor ${pauseCorridor}`} />
                }}
              >
                <div className="grid gap-3 md:grid-cols-2">
                  <label className="flex flex-col gap-1 text-sm text-fg-muted">
                    Pause what?
                    <Select
                      aria-label="Pause scope"
                      selectedKey={pauseScope}
                      onSelectionChange={(key) => setPauseScope(key === 'corridor' ? 'corridor' : 'rail')}
                    >
                      <Select.Trigger><Select.Value /><Select.Indicator /></Select.Trigger>
                      <Select.Popover>
                        <ListBox>
                          <ListBox.Item key="rail" id="rail">Whole rail ({rail})</ListBox.Item>
                          <ListBox.Item key="corridor" id="corridor">One corridor</ListBox.Item>
                        </ListBox>
                      </Select.Popover>
                    </Select>
                  </label>
                  {pauseScope === 'corridor' ? (
                    <label className="flex flex-col gap-1 text-sm text-fg-muted">
                      Corridor
                      <Select
                        aria-label="Corridor to pause"
                        selectedKey={pauseCorridor}
                        onSelectionChange={(key) => setPauseCorridor(key == null ? '' : String(key))}
                      >
                        <Select.Trigger><Select.Value /><Select.Indicator /></Select.Trigger>
                        <Select.Popover>
                          <ListBox>
                            {corridorNames.map((name) => (
                              <ListBox.Item key={name} id={name}>{name}</ListBox.Item>
                            ))}
                          </ListBox>
                        </Select.Popover>
                      </Select>
                    </label>
                  ) : null}
                </div>
              </ReasonAction>

              <ReasonAction
                title="Resume settlements"
                description="Files a resume request for a second admin to approve. Use when a pause is active and the rail or corridor is safe to reopen."
                buttonLabel="Review & file resume"
                confirmLabel={pauseScope === 'rail' ? `resume rail ${rail}` : `resume corridor ${pauseCorridor || '(choose above)'}`}
                onSubmit={async (reason) => {
                  if (pauseScope === 'corridor' && !pauseCorridor) {
                    throw new Error('Choose the corridor above first, then file the resume.')
                  }
                  const approval = pauseScope === 'rail'
                    ? await requestRailResume(rail, reason, { idempotencyKey: newIdempotencyKey() })
                    : await requestCorridorResume(pauseCorridor, reason, { idempotencyKey: newIdempotencyKey() })
                  return <ApprovalReceipt approval={approval} what={pauseScope === 'rail' ? `Resuming rail ${rail}` : `Resuming corridor ${pauseCorridor}`} />
                }}
              />
            </div>
          </RoleGate>
        </>
      ) : null}
    </>
  )
}
