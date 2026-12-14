import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Alert, Button, Card, Input, ListBox, Select, Table } from '@heroui/react'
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
import {
  fetchRailDetail,
  newIdempotencyKey,
  requestCorridorPause,
  requestRailPause,
  requestRailResume,
  type ApprovalRecord,
  type RailDetail as RailDetailData,
} from '../api'
import { formatLagosTime } from '../lib/money'
import { goLiveLabel } from './Rails'

/**
 * A8 Rail / corridor controls (`/rails/:rail`) — Phase A2.
 *
 * Calls E24 `GET /api/v1/admin/rails/{rail}`: pause history, in-flight
 * settlements on the rail, per-corridor gate state.
 *
 * Pause / resume (E25/E26/E27) are REQUESTS in this phase: the call writes
 * an audit record and creates a pending dual-control approval (E22). The
 * backend pause enforcement lands in B-15, so until it does the UI shows
 * "pause requested — awaiting backend" — never "paused". A pause never
 * terminates in-flight settlements automatically (D-07): they are listed
 * here, not hidden. No new initiations while paused (fail-closed, once
 * B-15 lands).
 */
export default function RailDetail() {
  const { rail = '' } = useParams()
  const [state, setState] = useState<DataState>({ status: 'loading' })
  const [detail, setDetail] = useState<RailDetailData | null>(null)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [fetchMs, setFetchMs] = useState<number | null>(null)
  const [loading, setLoading] = useState(true)

  const [pauseReason, setPauseReason] = useState('')
  const [pauseConfirm, setPauseConfirm] = useState(false)
  const [pauseState, setPauseState] = useState<DataState | null>(null)
  const [pauseApproval, setPauseApproval] = useState<ApprovalRecord | null>(null)
  const [pauseScope, setPauseScope] = useState<'rail' | 'corridor'>('rail')
  const [pauseCorridor, setPauseCorridor] = useState('')

  const [resumeReason, setResumeReason] = useState('')
  const [resumeState, setResumeState] = useState<DataState | null>(null)
  const [resumeApproval, setResumeApproval] = useState<ApprovalRecord | null>(null)

  const load = useCallback(() => {
    if (!rail) {
      setState({ status: 'not-found', message: 'No rail was named in the URL.' })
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

  const submitPause = () => {
    if (!pauseReason.trim()) {
      setPauseState({ status: 'error', message: 'A reason is required to request a pause. The reason is written to the audit trail.' })
      return
    }
    if (pauseScope === 'corridor' && !pauseCorridor.trim()) {
      setPauseState({ status: 'error', message: 'Name the corridor to pause.' })
      return
    }
    setPauseState({ status: 'loading' })
    const call =
      pauseScope === 'rail'
        ? requestRailPause(rail, pauseReason, { idempotencyKey: newIdempotencyKey() })
        : requestCorridorPause(pauseCorridor, pauseReason, { idempotencyKey: newIdempotencyKey() })
    call
      .then((approval) => {
        setPauseApproval(approval)
        setPauseState(null)
        setPauseConfirm(false)
      })
      .catch((error: unknown) => {
        setPauseState(stateForError(error))
      })
  }

  const submitResume = () => {
    if (!resumeReason.trim()) {
      setResumeState({ status: 'error', message: 'A reason is required to request a resume. The reason is written to the audit trail.' })
      return
    }
    setResumeState({ status: 'loading' })
    requestRailResume(rail, resumeReason, { idempotencyKey: newIdempotencyKey() })
      .then((approval) => {
        setResumeApproval(approval)
        setResumeState(null)
      })
      .catch((error: unknown) => {
        setResumeState(stateForError(error))
      })
  }

  return (
    <>
      <PageHeader
        title={`Rail / corridor controls — ${rail || '—'}`}
        description="Enable, disable and pause per rail or corridor, with who paused it, when, why, and what it affects. Pause is fail-closed: no new initiations while paused; in-flight settlements are listed, not hidden."
      />
      <p className="mb-4 text-sm text-fg-muted">
        <Link className="text-accent underline" to="/rails">
          ← Back to Rails &amp; corridors
        </Link>
      </p>
      <RefreshBar lastUpdated={lastUpdated} fetchMs={fetchMs} loading={loading} onRefresh={load} />

      {state.status === 'error' ||
      state.status === 'forbidden' ||
      state.status === 'not-found' ||
      state.status === 'unavailable' ||
      state.status === 'not-configured' ? (
        <DataStateView state={state} onRetry={load} />
      ) : loading && detail === null ? (
        <SkeletonTable cols={7} />
      ) : detail === null ? (
        <DataStateView state={state} onRetry={load} />
      ) : null}

      {detail ? (
        <>
          <Alert className="mb-4 max-w-2xl">
            <Alert.Indicator />
            <Alert.Content>
              <Alert.Title>Pause is a request until the backend enforces it (B-15)</Alert.Title>
              <Alert.Description>
                Requesting a pause writes an audit record and creates a pending
                dual-control approval. The settlement flow does not reject new
                initiations on this rail until the backend pause enforcement
                (B-15) lands — so a requested pause shows as “pause requested
                — awaiting backend”, never as “paused”.
              </Alert.Description>
            </Alert.Content>
          </Alert>

          <Card className="mb-4 border border-line bg-canvas-elevated">
            <Card.Header>
              <Card.Title>Corridors on this rail</Card.Title>
            </Card.Header>
            <Card.Content>
              <div className="overflow-hidden rounded-[var(--radius-panel)] border border-line">
              <Table aria-label="Corridors on this rail">
                <Table.Content>
                  <Table.Header>
                    <Table.Column isRowHeader>Corridor</Table.Column>
                    <Table.Column>Environment</Table.Column>
                    <Table.Column>Health</Table.Column>
                    <Table.Column>GetStatus</Table.Column>
                    <Table.Column>Credential</Table.Column>
                    <Table.Column>Last poll</Table.Column>
                    <Table.Column>Go-live gate</Table.Column>
                  </Table.Header>
                  <Table.Body>
                    {/*
                      `corridors` arrives as `null` for a rail with no
                      corridors (Go nil slice); the API layer normalises
                      it to `[]`, and this guard is defence in depth.
                    */}
                    {(detail.corridors ?? []).map((corridor) => {
                      const credential = corridor.credential ?? {
                        present: false as const,
                        missingCredentialName: 'unknown',
                      }
                      return (
                      <Table.Row key={corridor.corridor}>
                        <Table.Cell>{corridor.corridor}</Table.Cell>
                        <Table.Cell>{corridor.environment}</Table.Cell>
                        <Table.Cell>
                          {corridor.health ? <StatusBadge status={corridor.health} /> : '—'}
                        </Table.Cell>
                        <Table.Cell>
                          {corridor.getStatus ? <StatusBadge status={corridor.getStatus} /> : '—'}
                        </Table.Cell>
                        <Table.Cell>
                          {credential.present
                            ? 'present'
                            : `missing: ${credential.missingCredentialName}`}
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
                    })}
                  </Table.Body>
                </Table.Content>
              </Table>
              </div>
            </Card.Content>
          </Card>

          <Card className="mb-4 border border-line bg-canvas-elevated">
            <Card.Header>
              <Card.Title>In-flight settlements on this rail</Card.Title>
            </Card.Header>
            <Card.Content>
              {detail.inFlightSettlements && detail.inFlightSettlements.length > 0 ? (
                <Table aria-label="In-flight settlements">
                  <Table.Content>
                    <Table.Header>
                      <Table.Column isRowHeader>ID</Table.Column>
                      <Table.Column>Status</Table.Column>
                      <Table.Column>Amount</Table.Column>
                    </Table.Header>
                    <Table.Body>
                      {detail.inFlightSettlements.map((s) => (
                        <Table.Row key={s.id}>
                          <Table.Cell>
                            <Link className="font-mono text-accent underline" to={`/settlements/${encodeURIComponent(s.id)}`}>
                              {s.id}
                            </Link>
                          </Table.Cell>
                          <Table.Cell>{s.status ?? '—'}</Table.Cell>
                          <Table.Cell>
                            {s.amountMinor === null || s.amountMinor === undefined ? (
                              <span className="text-fg-muted">unavailable</span>
                            ) : (
                              <Money amountMinor={s.amountMinor} currency={s.currency ?? 'NGN'} />
                            )}
                          </Table.Cell>
                        </Table.Row>
                      ))}
                    </Table.Body>
                  </Table.Content>
                </Table>
              ) : (
                <p className="text-sm text-fg-muted">
                  No in-flight settlements on this rail. A pause never terminates
                  in-flight settlements automatically — when there are any, they
                  are listed here, not hidden.
                </p>
              )}
            </Card.Content>
          </Card>

          <Card className="mb-4 border border-line bg-canvas-elevated">
            <Card.Header>
              <Card.Title>Pause history</Card.Title>
            </Card.Header>
            <Card.Content>
              {detail.pauseHistory && detail.pauseHistory.length > 0 ? (
                <Table aria-label="Pause history">
                  <Table.Content>
                    <Table.Header>
                      <Table.Column isRowHeader>Action</Table.Column>
                      <Table.Column>Actor</Table.Column>
                      <Table.Column>Reason</Table.Column>
                      <Table.Column>When</Table.Column>
                    </Table.Header>
                    <Table.Body>
                      {detail.pauseHistory.map((entry, index) => (
                        <Table.Row key={`${entry.action}-${entry.createdAt ?? index}`}>
                          <Table.Cell>{entry.action}</Table.Cell>
                          <Table.Cell>{entry.actorId ?? '—'}</Table.Cell>
                          <Table.Cell>{entry.reason ?? '—'}</Table.Cell>
                          <Table.Cell>{formatLagosTime(entry.createdAt) ?? '—'}</Table.Cell>
                        </Table.Row>
                      ))}
                    </Table.Body>
                  </Table.Content>
                </Table>
              ) : (
                <p className="text-sm text-fg-muted">
                  No pause or resume has been recorded for this rail.
                  {detail.paused && detail.pausedBy ? (
                    <span>
                      {' '}
                      Currently paused by {detail.pausedBy}
                      {detail.pausedAt ? ` at ${formatLagosTime(detail.pausedAt) ?? detail.pausedAt}` : ''}
                      {detail.pauseReason ? ` — ${detail.pauseReason}` : ''}.
                    </span>
                  ) : null}
                </p>
              )}
            </Card.Content>
          </Card>

          <Card className="mb-4 border border-line bg-canvas-elevated">
            <Card.Header>
              <Card.Title>Request a pause</Card.Title>
            </Card.Header>
            <Card.Content className="flex flex-col gap-3">
              <div className="grid gap-3 md:grid-cols-2">
                <label className="flex flex-col gap-1 text-sm text-fg-muted">
                  Scope
                  <Select
                    aria-label="Pause scope"
                    selectedKey={pauseScope}
                    onSelectionChange={(key) =>
                      setPauseScope(key === 'corridor' ? 'corridor' : 'rail')
                    }
                  >
                    <Select.Trigger>
                      <Select.Value />
                      <Select.Indicator />
                    </Select.Trigger>
                    <Select.Popover>
                      <ListBox>
                        <ListBox.Item key="rail" id="rail">Whole rail ({rail})</ListBox.Item>
                        <ListBox.Item key="corridor" id="corridor">Single corridor</ListBox.Item>
                      </ListBox>
                    </Select.Popover>
                  </Select>
                </label>
                <label className="flex flex-col gap-1 text-sm text-fg-muted">
                  Corridor (only when pausing a corridor)
                  <Input
                    aria-label="Corridor to pause"
                    value={pauseCorridor}
                    onChange={(e) => setPauseCorridor(e.target.value)}
                    placeholder="e.g. NG-USD"
                  />
                </label>
              </div>
              <label className="flex flex-col gap-1 text-sm text-fg-muted">
                Reason (written to the audit trail)
                <Input
                  aria-label="Pause reason"
                  value={pauseReason}
                  onChange={(e) => setPauseReason(e.target.value)}
                  placeholder="Why is this rail/corridor being paused?"
                />
              </label>
              {pauseConfirm ? (
                <div className="flex flex-col gap-2">
                  <p className="text-sm">
                    Confirm pause request for {pauseScope === 'rail' ? `rail ${rail}` : `corridor ${pauseCorridor}`}:
                    “{pauseReason}”. A fresh Idempotency-Key is generated for
                    each submission.
                  </p>
                  <div className="flex gap-2">
                    <Button variant="primary" size="sm" onPress={submitPause}>Confirm pause request</Button>
                    <Button variant="secondary" size="sm" onPress={() => setPauseConfirm(false)}>Back</Button>
                  </div>
                </div>
              ) : (
                <div>
                  <Button variant="primary" size="sm" onPress={() => setPauseConfirm(true)}>Review &amp; request pause</Button>
                </div>
              )}
              {pauseState ? <DataStateView state={pauseState} /> : null}
              {pauseApproval ? (
                <Alert>
                  <Alert.Indicator />
                  <Alert.Content>
                    <Alert.Title>Pause requested — awaiting backend</Alert.Title>
                    <Alert.Description>
                      Approval {pauseApproval.approvalId} is {pauseApproval.status}
                      {pauseApproval.expiresAt ? ` (expires ${formatLagosTime(pauseApproval.expiresAt) ?? pauseApproval.expiresAt})` : ''}.
                      A second, different approver must approve it (dual control),
                      and the settlement flow will only reject new initiations
                      once the backend pause enforcement (B-15) lands. Until
                      then, do not treat this rail as paused.
                    </Alert.Description>
                  </Alert.Content>
                </Alert>
              ) : null}
            </Card.Content>
          </Card>

          <Card className="mb-4 border border-line bg-canvas-elevated">
            <Card.Header>
              <Card.Title>Request a resume</Card.Title>
            </Card.Header>
            <Card.Content className="flex flex-col gap-3">
              <label className="flex flex-col gap-1 text-sm text-fg-muted">
                Reason (written to the audit trail)
                <Input
                  aria-label="Resume reason"
                  value={resumeReason}
                  onChange={(e) => setResumeReason(e.target.value)}
                  placeholder="Why is this rail resuming?"
                />
              </label>
              <div>
                <Button variant="secondary" size="sm" onPress={submitResume}>Request resume</Button>
              </div>
              {resumeState ? <DataStateView state={resumeState} /> : null}
              {resumeApproval ? (
                <Alert>
                  <Alert.Indicator />
                  <Alert.Content>
                    <Alert.Title>Resume requested — awaiting backend</Alert.Title>
                    <Alert.Description>
                      Approval {resumeApproval.approvalId} is {resumeApproval.status}.
                      A second, different approver must approve it (dual control).
                    </Alert.Description>
                  </Alert.Content>
                </Alert>
              ) : null}
            </Card.Content>
          </Card>
        </>
      ) : null}
    </>
  )
}
