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
  CopyableRef,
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
import { environmentLabel } from '../config/env'
import { BreakdownDonut, ExportShareBar } from './waveC'
import { canonicalLabel } from '../lib/labels'
import { plainAction, plainActor } from './wave5-plain'

function plainPerson(value: string | null | undefined): string {
  const name = plainActor(value)
  return /^[a-z]+(?:[-_][a-z0-9]+)+$/.test(name) ? canonicalLabel(name) : name
}
/** Pause-history action in plain words (kill-switch.release → Release the pause). */
function plainPauseAction(action: string | null | undefined): string {
  const text = (action ?? '').trim().toLowerCase()
  if (text === 'kill-switch' || text === 'pause' || text === 'global-pause') return 'Pause new settlements'
  if (text === 'kill-switch.release' || text === 'release' || text === 'resume') return 'Release the pause'
  return plainAction(action)
}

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
      setKsState({ status: 'error', message: 'Emergency pause requires an incident reference.' })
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
      .then(() => {
        setKsResult(
          `Pause requested. A different admin must approve it before anything is paused.${
            ksEmergency ? ' Emergency pause lasts at most 1 hour and does not stop settlements already in progress.' : ''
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
      .then(() => {
        setRelResult(
          'Release requested. A different admin must approve it before settlements restart.'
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
            <MetricCard label="Pause confirmed?" value={data.enginePause?.verified ? 'Confirmed' : 'Unconfirmed'} hint={data.enginePause?.verified ? undefined : 'Treat state as unconfirmed'} />
            <MetricCard label="Pause history" value={history.length} />
            <MetricCard label="Emergency pause" value={pause?.emergency ? 'Active' : 'No'} hint={pause?.emergency ? 'Ends within 1 hour' : 'Not active'} />
          </MetricsRow>
          <div className="mt-6 grid items-start gap-6 lg:grid-cols-[1fr_2fr]">
          <LedgerSection className="mt-0" title={<>Environment</>}>
            <dl className="grid gap-4 text-sm">
              <div><dt className="text-fg-muted">Environment</dt><dd className="mt-1 font-semibold text-fg">{environmentLabel()}</dd></div>
              <div><dt className="text-fg-muted">New settlements</dt><dd className="mt-1"><StatusBadge status={pause?.active ? 'paused' : 'active'}>{pause?.active ? 'Paused' : 'Running'}</StatusBadge></dd></div>
            </dl>
          </LedgerSection>
          <LedgerSection className="mt-0" title={<>Settlement pause</>}>
<div className="flex flex-col gap-2 text-sm">
              <p>
                New settlements:{' '}
                <StatusBadge status={pause?.active ? 'active' : 'inactive'}>
                  {pause?.active ? 'Paused' : 'Running'}
                </StatusBadge>
                {pause?.active && pause.reason ? ` — ${pause.reason}` : ''}
              </p>
              {pause?.active ? (
                <p>
                  Paused {formatLagosTime(pause.activatedAt) ?? '—'}.
                  {pause.emergency
                    ? ` Emergency pause — ends ${formatLagosTime(pause.emergencyExpiresAt) ?? '—'} at the latest. Settlements already in progress are not stopped.`
                    : ''}
                </p>
              ) : null}
              <p>
                Pause check:{' '}
                {data.enginePause?.verified
                  ? pause?.active
                    ? 'confirmed paused.'
                    : 'confirmed running.'
                  : 'unconfirmed.'}
              </p>
              <p>Stops new settlements only — in-progress settlements, balances, reports and notifications continue. A different admin must approve.</p>
            </div>
          </LedgerSection>
          </div>

          {!pause?.active ? (
          <RoleGate action="mutate">
          <LedgerSection title={<>Pause new settlements</>}>
<div className="flex flex-col gap-4">
              <Alert>
                <Alert.Indicator />
                <Alert.Content>
                  <Alert.Title>Request only</Alert.Title>
                  <Alert.Description>A different admin must approve before anything pauses.</Alert.Description>
                </Alert.Content>
              </Alert>
              <label className="flex flex-col gap-1 text-sm text-fg-muted">
                Reason (required)
                <Input aria-label="Kill-switch reason" value={ksReason} onChange={(e) => setKsReason(e.target.value)} placeholder="Why pause new settlements?" />
              </label>
              <label className="flex flex-col gap-1 text-sm text-fg-muted">
                Incident reference (required for emergency)
                <Input aria-label="Incident reference" value={ksIncidentId} onChange={(e) => setKsIncidentId(e.target.value)} placeholder="Incident reference" />
              </label>
              <label className="flex items-center gap-2 text-sm text-fg">
                <input
                  type="checkbox"
                  aria-label="Emergency pause (1 hour maximum)"
                  checked={ksEmergency}
                  onChange={(e) => setKsEmergency(e.target.checked)}
                />
                Emergency pause (1 hour maximum)
              </label>
              <label className="flex flex-col gap-1 text-sm text-fg-muted">
                Type PAUSE to confirm
                <Input aria-label="Type PAUSE to confirm" value={ksConfirm} onChange={(e) => setKsConfirm(e.target.value)} placeholder="PAUSE" />
              </label>
              {ksEmergency && !ksIncidentId.trim() ? <p className="text-sm text-fg-muted">Emergency pause requires an incident reference.</p> : null}
              <div>
                <Button variant="primary" size="sm" className="disabled:cursor-not-allowed disabled:cursor-not-allowed disabled:bg-canvas-subtle disabled:text-fg-muted" onPress={submitKillSwitch} isDisabled={ksState?.status === 'loading' || !ksReason.trim() || ksConfirm.trim() !== 'PAUSE' || (ksEmergency && !ksIncidentId.trim())}>
                  {ksState?.status === 'loading' ? 'Filing…' : 'Request pause'}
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
          <LedgerSection title={<>Release the pause</>}>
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
                <Button variant="primary" size="sm" className="disabled:cursor-not-allowed disabled:cursor-not-allowed disabled:bg-canvas-subtle disabled:text-fg-muted" onPress={submitRelease} isDisabled={relState?.status === 'loading' || !relReason.trim() || relConfirm.trim() !== 'RELEASE'}>
                  {relState?.status === 'loading' ? 'Filing…' : 'Request release'}
                </Button>
              </div>
              {relState ? <DataStateView state={relState} /> : null}
              {relResult ? <p className="text-sm text-fg">{relResult}</p> : null}
              <p className="text-sm text-fg-muted">
                A different admin must approve — see the{' '}
                <Link className="text-accent underline" to="/approvals">approvals queue</Link>.
              </p>
            </div>
          </LedgerSection>
          </RoleGate>
          ) : null}

          <div className="mb-6 mt-6 grid gap-6 lg:grid-cols-2">
            <BreakdownDonut title="Pause history by action" rows={history} labelOf={(r) => plainPauseAction(r.action)} centreLabel="events" />
            <BreakdownDonut title="Pause history by person" rows={history} labelOf={(r) => plainPerson(r.actor ?? r.actorId)} centreLabel="events" />
          </div>
          <ExportShareBar filename="pause-history.csv" headers={['action','actor','reason','approval','when']} rows={history.map((r) => [plainPauseAction(r.action), plainPerson(r.actor ?? r.actorId), r.reason ?? '', r.approvalId ?? '', r.at ?? ''])} />
          <LedgerSection title={<>Pause history</>}>
<div>
              {history.length === 0 ? (
                <p className="text-sm text-fg-muted">No pause history returned.</p>
              ) : (
                <LedgerTable label="Pause history">
                  <thead>
                    <tr>
                      <th scope="col">Action</th>
                    <th scope="col">Who</th>
                    <th scope="col">Reason</th>
                    <th scope="col">Approval</th>
                    <th scope="col">When</th>
                    </tr>
                  </thead>
                  <tbody>
                    {history.map((row, index) => (
                      <tr key={`${row.action}-${row.at ?? index}`}>
                        <td>{plainPauseAction(row.action)}</td>
                        <td>{plainPerson(row.actor ?? row.actorId)}</td>
                        <td>{row.reason ?? '—'}</td>
                        <td>
                          {row.approvalId ? <CopyableRef id={row.approvalId} label="approval reference" /> : '—'}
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
