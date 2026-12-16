import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Alert, Button, Input } from '@heroui/react'
import {
  DataStateView,
  PageHeader,
  SkeletonMetrics,
  StatusBadge,
  stateForError,
  type DataState,
  LedgerSection,
  LedgerTable,
  MetricCard,
  MetricsRow,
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
import { environmentLabel, getApiBaseUrl } from '../config/env'
import { BreakdownDonut, ExportShareBar } from './waveC'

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
 * E104 kill-switch: admin role, dual control (202). Emergency
 * suspension (`emergency: true`) is break-glass, 1-hour maximum, incident
 * reference required, and records `inFlightSuspension: "not-enforced"` —
 * no engine mechanism stops in-flight processing today; stopping in-flight
 * work needs settlement-engine support (trailing). Break-glass cannot
 * bypass ledger invariants. No token claim names a founder or CTO; the BFF enforces
 * admin role + dual control + audit, and the page says exactly that.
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
          `Kill-switch request created (approval ${created.approvalId}). Status: ${created.status} — a different admin must approve it in the approvals queue before anything is paused. ${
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
  // Backend whoCanAct text historically claimed "founder/CTO only" — no
  // token claim names a founder or CTO, so never repeat that claim.
  const cleanWho = (text: string) =>
    text.replace(/founder\/CTO only/gi, 'admin role').replace(/founder or CTO only/gi, 'admin role')

  return (
    <>
      <PageHeader
        title="Configuration"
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
          <MetricsRow>
            <MetricCard label="New settlements" value={pause?.active ? 'Paused' : 'Running'} hint={pause?.active ? (pause.reason ?? 'No reason recorded') : 'No pause active'} />
            <MetricCard label="Engine check" value={data.enginePause?.verified ? 'Confirmed' : 'Unconfirmed'} hint={data.enginePause?.verified ? undefined : 'Treat state as unconfirmed'} />
            <MetricCard label="Pause history" value={history.length} />
            <MetricCard label="Emergency" value={pause?.emergency ? 'Active' : 'No'} />
          </MetricsRow>
          <LedgerSection className="mb-4" title={<>Environment</>}>
            <div className="flex flex-col gap-2 text-sm">
              <p>Environment: <strong>{environmentLabel()}</strong></p>
              <p>API endpoint: <span className="font-mono">{(() => { try { return getApiBaseUrl() } catch { return 'not configured' } })()}</span></p>
            </div>
          </LedgerSection>
          <LedgerSection className="mb-4" title={<>Are new settlements paused?</>}>
<div className="flex flex-col gap-2 text-sm">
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
                  ? cleanWho(data.whoCanAct.join(', '))
                  : cleanWho(data.whoCanAct?.killSwitch ?? 'Admin role, with a second person approving.')}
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
            </div>
          </LedgerSection>

          {!pause?.active ? (
          <RoleGate action="mutate">
          <LedgerSection className="mb-4" title={<>Request a pause of all new settlements</>}>
<div className="flex flex-col gap-3">
              <Alert>
                <Alert.Indicator />
                <Alert.Content>
                  <Alert.Title>This only files a request</Alert.Title>
                  <Alert.Description>
                    Nothing is paused by this form — a different person must approve the request.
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
              {ksEmergency && !ksIncidentId.trim() ? <p className="text-sm text-fg-muted">Emergency suspension requires an incident reference.</p> : null}
              <div>
                <Button variant="primary" size="sm" className="disabled:cursor-not-allowed disabled:opacity-50" onPress={submitKillSwitch} isDisabled={ksState?.status === 'loading' || !ksReason.trim() || ksConfirm.trim() !== 'PAUSE' || (ksEmergency && !ksIncidentId.trim())}>
                  {ksState?.status === 'loading' ? 'Filing…' : 'Request kill-switch'}
                </Button>
              </div>
              {ksState ? <DataStateView state={ksState} /> : null}
              {ksResult ? <p className="text-sm text-fg">{ksResult}</p> : null}
            </div>
          </LedgerSection>
          </RoleGate>
          ) : null}

          {pause?.active ? (
          <RoleGate action="mutate">
          <LedgerSection className="mb-4" title={<>Request releasing the pause</>}>
<div className="flex flex-col gap-3">
              <label className="flex flex-col gap-1 text-sm text-fg-muted">
                Reason (required)
                <Input aria-label="Kill-switch release reason" value={relReason} onChange={(e) => setRelReason(e.target.value)} placeholder="Why release the pause?" />
              </label>
              <label className="flex flex-col gap-1 text-sm text-fg-muted">
                Type RELEASE to confirm
                <Input aria-label="Type RELEASE to confirm" value={relConfirm} onChange={(e) => setRelConfirm(e.target.value)} placeholder="RELEASE" />
              </label>
              <div>
                <Button variant="primary" size="sm" className="disabled:cursor-not-allowed disabled:opacity-50" onPress={submitRelease} isDisabled={relState?.status === 'loading' || !relReason.trim() || relConfirm.trim() !== 'RELEASE'}>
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
            </div>
          </LedgerSection>
          </RoleGate>
          ) : null}

          <div className="mb-4 grid gap-4 lg:grid-cols-2">
            <BreakdownDonut title="Pause history by action" rows={history} labelOf={(r) => r.action} centreLabel="events" />
            <BreakdownDonut title="Pause history by actor" rows={history} labelOf={(r) => r.actor ?? r.actorId ?? 'unknown'} centreLabel="events" />
          </div>
          <ExportShareBar filename="pause-history.csv" headers={['action','actor','reason','approval','when']} rows={history.map((r) => [r.action, r.actor ?? r.actorId ?? '', r.reason ?? '', r.approvalId ?? '', r.at ?? ''])} />
          <LedgerSection className="mb-4" title={<>Pause history</>}>
<div>
              {history.length === 0 ? (
                <p className="text-sm text-fg-muted">No pause history returned.</p>
              ) : (
                <LedgerTable label="Pause history">
                  <thead>
                    <tr>
                      <th scope="col">Action</th>
                    <th scope="col">Actor</th>
                    <th scope="col">Reason</th>
                    <th scope="col">Approval</th>
                    <th scope="col">When</th>
                    </tr>
                  </thead>
                  <tbody>
                    {history.map((row, index) => (
                      <tr key={`${row.action}-${row.at ?? index}`}>
                        <td>
                          <span className="font-mono">{row.action}</span>
                        </td>
                        <td>{row.actor ?? row.actorId ?? '—'}</td>
                        <td>{row.reason ?? '—'}</td>
                        <td>
                          <span className="font-mono">{row.approvalId ?? '—'}</span>
                        </td>
                        <td>{formatLagosTime(row.at) ?? '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </LedgerTable>
              )}
            </div>
          </LedgerSection>
        </>
      )}
    </>
  )
}
