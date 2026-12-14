import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Alert, Button, Card, Input, Table } from '@heroui/react'
import {
  DataStateView,
  PageHeader,
  SkeletonMetrics,
  StatusBadge,
  stateForError,
  type DataState,
} from '../components/ui'
import RefreshBar from '../components/RefreshBar'
import {
  fetchPauseState,
  newIdempotencyKey,
  requestKillSwitch,
  requestKillSwitchRelease,
  type PauseState,
} from '../api'
import { RoleGate } from '../auth/session-context'
import { formatLagosTime } from '../lib/money'

/**
 * A22 Configuration & kill-switch (`/config`) — Phase A4.
 *
 * What can be paused/killed, who can do it, what it affects, pause history.
 * The kill-switch itself is a backend control, not a frontend flag: while
 * the global pause is ACTIVE the gateway rejects `POST /api/v1/settlements`
 * and `POST /api/v1/settlements/securities` with 503 before any proxying.
 * A frontend kill-switch that does not stop the backend is a false sense
 * of safety — this page only requests the backend control, and shows the
 * backend's own state.
 *
 * E104 kill-switch: founder/CTO only, dual control (202). Emergency
 * suspension (`emergency: true`) is break-glass, 1-hour maximum, incident
 * reference required, and records `inFlightSuspension: "not-enforced"` —
 * no engine mechanism stops in-flight processing today; stopping in-flight
 * work needs settlement-engine support (trailing). Break-glass cannot
 * bypass ledger invariants. The founder/CTO-only identity restriction is
 * trailing (no token claim names the founder or CTO today; the BFF enforces
 * admin role + dual control + audit).
 *
 * Blast radius (CONTRACT E104): stops new settlement initiations on all
 * rails/corridors; does NOT stop in-flight settlements (listed, not hidden),
 * ledger reads, reconciliation runs, webhook deliveries, audit writes.
 * E105 release is itself dual-controlled and audited; a release while the
 * pause is not active is a 409.
 */
export default function Config() {
  const [state, setState] = useState<DataState>({ status: 'loading' })
  const [data, setData] = useState<PauseState | null>(null)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [fetchMs, setFetchMs] = useState<number | null>(null)

  const load = useCallback(() => {
    const started = Date.now()
    setState({ status: 'loading' })
    fetchPauseState()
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

  // Kill-switch request (E104).
  const [ksReason, setKsReason] = useState('')
  const [ksIncidentId, setKsIncidentId] = useState('')
  const [ksEmergency, setKsEmergency] = useState(false)
  const [ksConfirm, setKsConfirm] = useState('')
  const [ksState, setKsState] = useState<DataState | null>(null)
  const [ksResult, setKsResult] = useState<string | null>(null)

  const submitKillSwitch = () => {
    if (!ksReason.trim()) {
      setKsState({ status: 'error', message: 'A reason is required.' })
      return
    }
    if (ksConfirm.trim() !== 'PAUSE') {
      setKsState({ status: 'error', message: 'Type PAUSE to confirm you want to request this.' })
      return
    }
    if (ksEmergency && !ksIncidentId.trim()) {
      setKsState({ status: 'error', message: 'Emergency suspension requires an incident reference.' })
      return
    }
    setKsState({ status: 'loading' })
    requestKillSwitch(
      {
        reason: ksReason.trim(),
        incidentId: ksIncidentId.trim() || undefined,
        emergency: ksEmergency || undefined,
      },
      { idempotencyKey: newIdempotencyKey() },
    )
      .then((created) => {
        setKsResult(
          `Kill-switch request created (approval ${created.approvalId}). Status: ${created.status} — a different person (founder/CTO) must approve it in the approvals queue before anything is paused. ${
            ksEmergency ? 'Emergency: 1-hour maximum expiry; in-flight suspension is NOT enforced (no engine mechanism stops in-flight processing today).' : ''
          }`,
        )
        setKsState(null)
        setKsReason('')
        setKsIncidentId('')
        setKsEmergency(false)
        setKsConfirm('')
      })
      .catch((error: unknown) => {
        setKsState(stateForError(error))
      })
  }

  // Kill-switch release (E105).
  const [relReason, setRelReason] = useState('')
  const [relConfirm, setRelConfirm] = useState('')
  const [relState, setRelState] = useState<DataState | null>(null)
  const [relResult, setRelResult] = useState<string | null>(null)

  const submitRelease = () => {
    if (!relReason.trim()) {
      setRelState({ status: 'error', message: 'A reason is required.' })
      return
    }
    if (relConfirm.trim() !== 'RELEASE') {
      setRelState({ status: 'error', message: 'Type RELEASE to confirm you want to request this.' })
      return
    }
    setRelState({ status: 'loading' })
    requestKillSwitchRelease({ reason: relReason.trim() }, { idempotencyKey: newIdempotencyKey() })
      .then((created) => {
        setRelResult(
          `Kill-switch release requested (approval ${created.approvalId}). Status: ${created.status} — release is itself dual-controlled; a different person must approve it. A release while the pause is not active is a 409.`,
        )
        setRelState(null)
        setRelReason('')
        setRelConfirm('')
      })
      .catch((error: unknown) => {
        setRelState(stateForError(error))
      })
  }

  const pause = data?.globalPause
  const history = data?.history ?? []

  return (
    <>
      <PageHeader
        title="Configuration"
        description="Pause all new settlements in an emergency, or release the pause. Nothing here takes effect until a second person approves it."
      />
      <RefreshBar lastUpdated={lastUpdated} fetchMs={fetchMs} loading={state.status === 'loading'} onRefresh={load} />

      {state.status === 'error' ||
      state.status === 'forbidden' ||
      state.status === 'not-found' ||
      state.status === 'unavailable' ||
      state.status === 'not-configured' ? (
        <DataStateView state={state} onRetry={load} />
      ) : state.status === 'loading' || data === null ? (
        <SkeletonMetrics count={2} />
      ) : (
        <>
          <Card className="mb-4 border border-line bg-canvas-elevated">
            <Card.Header>
              <Card.Title>Are new settlements paused?</Card.Title>
            </Card.Header>
            <Card.Content className="flex flex-col gap-2 text-sm">
              <p>
                Global pause:{' '}
                <StatusBadge status={pause?.active ? 'active' : 'inactive'}>
                  {pause?.active ? 'Paused' : 'not active'}
                </StatusBadge>
                {pause?.active ? ` — reason: ${pause.reason ?? 'unavailable'}` : ''}
              </p>
              {pause?.active ? (
                <>
                  <p>
                    Activated {formatLagosTime(pause.activatedAt) ?? '—'} by {pause.makerId ?? '—'},
                    approved by {pause.approverId ?? '—'} (approval{' '}
                    <span className="font-mono">{pause.approvalId ?? '—'}</span>).
                  </p>
                  {pause.emergency ? (
                    <p>
                      Emergency (break-glass): expires{' '}
                      {formatLagosTime(pause.emergencyExpiresAt) ?? '—'} (1-hour maximum).
                      In-flight suspension: <strong>{pause.inFlightSuspension ?? 'unavailable'}</strong>
                      {pause.inFlightSuspensionNote ? ` — ${pause.inFlightSuspensionNote}` : ''}.
                    </p>
                  ) : null}
                </>
              ) : null}
              <p>
                Who can act:{' '}
                {Array.isArray(data.whoCanAct)
                  ? data.whoCanAct.join(', ')
                  : (data.whoCanAct?.killSwitch ?? 'Founder or CTO only, with a second person approving.')}
              </p>
              <p>
                Settlement engine check:{' '}
                {data.enginePause?.verified
                  ? data.enginePause.active
                    ? 'confirmed paused in the engine as well.'
                    : 'confirmed not paused in the engine.'
                  : 'could not be confirmed right now — treat the state above as unconfirmed, not as “all clear”.'}
              </p>
              <p>
                <strong>This stops:</strong>{' '}
                {(data.blastRadius?.stops ?? ['New settlement initiations on all rails/corridors']).join('; ')}
              </p>
              <p>
                <strong>This does not stop:</strong>{' '}
                {(data.blastRadius?.doesNotStop ?? [
                  'In-flight settlements (listed, not hidden)',
                  'Ledger reads',
                  'Reconciliation runs',
                  'Webhook deliveries',
                  'Audit writes',
                ]).join('; ')}
              </p>
            </Card.Content>
          </Card>

          <RoleGate action="mutate">
          <Card className="mb-4 border border-line bg-canvas-elevated">
            <Card.Header>
              <Card.Title>Request a pause of all new settlements</Card.Title>
            </Card.Header>
            <Card.Content className="flex flex-col gap-3">
              <Alert>
                <Alert.Indicator />
                <Alert.Content>
                  <Alert.Title>This only files a request</Alert.Title>
                  <Alert.Description>
                    Nothing is paused by this form. It creates a pending approval (E22, action{' '}
                    <span className="font-mono">kill-switch</span>
                    {ksEmergency ? ' / emergency-suspension' : ''}); a different person must approve
                    it in the approvals queue. While ACTIVE the gateway rejects new settlement
                    initiations with 503. A fresh Idempotency-Key is generated for each submission.
                  </Alert.Description>
                </Alert.Content>
              </Alert>
              <label className="flex flex-col gap-1 text-sm text-fg-muted">
                Reason (required)
                <Input aria-label="Kill-switch reason" value={ksReason} onChange={(e) => setKsReason(e.target.value)} placeholder="Why pause all initiations?" />
              </label>
              <label className="flex flex-col gap-1 text-sm text-fg-muted">
                Incident reference (required for emergency)
                <Input aria-label="Incident reference" value={ksIncidentId} onChange={(e) => setKsIncidentId(e.target.value)} placeholder="incident id" />
              </label>
              <label className="flex items-center gap-2 text-sm text-fg">
                <input
                  type="checkbox"
                  aria-label="Emergency suspension (break-glass, 1-hour maximum)"
                  checked={ksEmergency}
                  onChange={(e) => setKsEmergency(e.target.checked)}
                />
                Emergency suspension (break-glass, 1-hour maximum)
              </label>
              <label className="flex flex-col gap-1 text-sm text-fg-muted">
                Type PAUSE to confirm
                <Input aria-label="Type PAUSE to confirm" value={ksConfirm} onChange={(e) => setKsConfirm(e.target.value)} placeholder="PAUSE" />
              </label>
              <div>
                <Button variant="primary" size="sm" onPress={submitKillSwitch} isDisabled={ksState?.status === 'loading'}>
                  {ksState?.status === 'loading' ? 'Filing…' : 'Request kill-switch'}
                </Button>
              </div>
              {ksState ? <DataStateView state={ksState} /> : null}
              {ksResult ? <p className="text-sm text-fg">{ksResult}</p> : null}
            </Card.Content>
          </Card>
          </RoleGate>

          <RoleGate action="mutate">
          <Card className="mb-4 border border-line bg-canvas-elevated">
            <Card.Header>
              <Card.Title>Request releasing the pause</Card.Title>
            </Card.Header>
            <Card.Content className="flex flex-col gap-3">
              <label className="flex flex-col gap-1 text-sm text-fg-muted">
                Reason (required)
                <Input aria-label="Kill-switch release reason" value={relReason} onChange={(e) => setRelReason(e.target.value)} placeholder="Why release the pause?" />
              </label>
              <label className="flex flex-col gap-1 text-sm text-fg-muted">
                Type RELEASE to confirm
                <Input aria-label="Type RELEASE to confirm" value={relConfirm} onChange={(e) => setRelConfirm(e.target.value)} placeholder="RELEASE" />
              </label>
              <div>
                <Button variant="primary" size="sm" onPress={submitRelease} isDisabled={relState?.status === 'loading'}>
                  {relState?.status === 'loading' ? 'Filing…' : 'Request release'}
                </Button>
              </div>
              {relState ? <DataStateView state={relState} /> : null}
              {relResult ? <p className="text-sm text-fg">{relResult}</p> : null}
              <p className="text-sm text-fg-muted">
                Release is itself dual-controlled and audited. Approvals are decided in the{' '}
                <Link className="text-accent underline" to="/approvals">
                  approvals queue
                </Link>
                .
              </p>
            </Card.Content>
          </Card>
          </RoleGate>

          <Card className="mb-4 border border-line bg-canvas-elevated">
            <Card.Header>
              <Card.Title>Pause history</Card.Title>
            </Card.Header>
            <Card.Content>
              {history.length === 0 ? (
                <p className="text-sm text-fg-muted">No pause history returned.</p>
              ) : (
                <Table aria-label="Pause history">
                  <Table.Content>
                  <Table.Header>
                    <Table.Column isRowHeader>Action</Table.Column>
                    <Table.Column>Actor</Table.Column>
                    <Table.Column>Reason</Table.Column>
                    <Table.Column>Approval</Table.Column>
                    <Table.Column>When</Table.Column>
                  </Table.Header>
                  <Table.Body>
                    {history.map((row, index) => (
                      <Table.Row key={`${row.action}-${row.at ?? index}`}>
                        <Table.Cell>
                          <span className="font-mono">{row.action}</span>
                        </Table.Cell>
                        <Table.Cell>{row.actor ?? row.actorId ?? '—'}</Table.Cell>
                        <Table.Cell>{row.reason ?? '—'}</Table.Cell>
                        <Table.Cell>
                          <span className="font-mono">{row.approvalId ?? '—'}</span>
                        </Table.Cell>
                        <Table.Cell>{formatLagosTime(row.at) ?? '—'}</Table.Cell>
                      </Table.Row>
                    ))}
                  </Table.Body>
                  </Table.Content>
                </Table>
              )}
            </Card.Content>
          </Card>
        </>
      )}
    </>
  )
}
