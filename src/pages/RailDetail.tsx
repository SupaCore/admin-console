import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Alert } from '@heroui/react'
import { ListBox, Select } from '../components/ui/Select'
import {
  DataStateView,
  Money,
  PageHeader,
  SkeletonTable,
  StatusBadge,
  stateForError,
  type DataState,
  LedgerSection,
  LedgerTable,
  MetricCard,
  MetricsRow,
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
import { goLiveLabel, plainGateReason, plainHealth } from './Rails'
import { ApprovalReceipt, ReasonAction } from './wave3'
import { plainStatus } from './wave3-helpers'
import { statusLabel } from '../components/ui/StatusBadge'
import { canonicalLabel, environmentLabelText, railLabel } from '../lib/labels'
import { plainActor } from './wave5-plain'

/**
 * Rail detail — Wave 3. Pause/resume the whole rail or one corridor.
 * Every request is dual control: filed by one admin, approved by a
 * different admin before new settlements are blocked or reopened.
 * Settlements already moving are listed, never hidden or cancelled.
 */
const NO_WORD_BREAK = { overflowWrap: 'normal', wordBreak: 'normal' } as const
const WRAP_AT_SPACES = { overflowWrap: 'normal', wordBreak: 'normal' } as const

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
        title={rail ? railLabel(rail) : 'Rail'}
        actions={
          <RoleGate action="mutate" label="Edit rail">
            <Link className="text-accent underline" to="/network">
              Edit rail
            </Link>
          </RoleGate>
        }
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
                  Paused{detail.pausedBy ? ` by ${plainActor(detail.pausedBy).replace(/ \(ref [^)]+\)$/, '')}` : ''}
                  {detail.pausedAt ? ` at ${formatLagosTime(detail.pausedAt) ?? detail.pausedAt}` : ''}
                  {detail.pauseReason ? ` — ${detail.pauseReason}` : ''}. New settlements are
                  blocked.
                </Alert.Description>
              </Alert.Content>
            </Alert>
          ) : null}

          <MetricsRow>
            <MetricCard label="Corridors" value={(detail.corridors ?? []).length} />
            <MetricCard label="Live corridors" value={(detail.corridors ?? []).filter((c) => c.goLiveGate === 'live').length} />
            <MetricCard label="Settlements moving" value={detail.inFlightSettlements?.length ?? 0} />
          </MetricsRow>
          <LedgerSection className="mb-4" title={<>Corridors on this rail</>}>
<div>
              {(detail.corridors ?? []).length ? (
                <div>
                  <LedgerTable label="Corridors on this rail" className="[&_td]:py-2 [&_th]:py-2">
                      <thead>
<tr>
                        <th scope="col" style={NO_WORD_BREAK}>Corridor</th>
                        <th scope="col" style={NO_WORD_BREAK}>Environment</th>
                        <th scope="col" style={NO_WORD_BREAK}>Health</th>
                        <th scope="col" style={NO_WORD_BREAK}>Responding?</th>
                        <th scope="col" style={NO_WORD_BREAK}>Credential</th>
                        <th scope="col" style={NO_WORD_BREAK}>Last checked</th>
                        <th scope="col" style={NO_WORD_BREAK}>Go-live</th>
                      </tr>
</thead>
                      <tbody>
                        {(detail.corridors ?? []).map((corridor) => {
                          const credential = corridor.credential ?? { present: false as const, missingCredentialName: 'unknown' }
                          return (
                            <tr key={corridor.corridor}>
                              <td style={NO_WORD_BREAK}><Link className="text-accent underline" to="/corridors">{corridor.corridor.trim().toUpperCase()}</Link></td>
                              <td style={NO_WORD_BREAK}>{environmentLabelText(corridor.environment)}</td>
                              <td style={NO_WORD_BREAK}>{corridor.health ? <StatusBadge status={corridor.health}>{plainHealth(corridor.health)}</StatusBadge> : '—'}</td>
                              <td style={NO_WORD_BREAK}>{corridor.getStatus === 'live' ? 'Yes' : corridor.getStatus === 'stored-only' ? 'Last known only' : corridor.getStatus === 'unreachable' ? 'No' : '—'}</td>
                              <td style={NO_WORD_BREAK}>{credential.present ? 'Present' : `Missing: ${canonicalLabel(credential.missingCredentialName.toLowerCase(), 'Credential not named')}`}</td>
                              <td style={NO_WORD_BREAK}>{formatLagosTime(corridor.lastPollAt) ?? 'Never'}</td>
                              <td style={WRAP_AT_SPACES}>
                                <StatusBadge status={corridor.goLiveGate === 'live' ? 'live' : corridor.goLiveGate === 'go-live-gated' ? 'blocked' : 'planned'}>{goLiveLabel(corridor.goLiveGate)}</StatusBadge>
                                {corridor.goLiveGate !== 'live' && corridor.gateBlockingReason ? (
                                  <span className="block max-w-56 whitespace-normal text-xs leading-snug text-fg-muted">{plainGateReason(corridor.gateBlockingReason)}</span>
                                ) : null}
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                  </LedgerTable>
                </div>
              ) : (
                <p className="text-sm text-fg-muted">No corridors on this rail.</p>
              )}
            </div>
          </LedgerSection>

          <LedgerSection className="mb-4" title={<>Settlements moving</>}>
<div>
              {detail.inFlightSettlements && detail.inFlightSettlements.length > 0 ? (
                <LedgerTable label="In-flight settlements">
                    <thead>
<tr>
                      <th scope="col">Settlement</th>
                      <th scope="col">Status</th>
                      <th scope="col" className="num">Amount</th>
                    </tr>
</thead>
                    <tbody>
                      {detail.inFlightSettlements.map((s) => (
                        <tr key={s.id}>
                          <td>
                            <Link className="text-accent underline" to={`/settlements/${encodeURIComponent(s.id)}`}>View settlement</Link>
                          </td>
                          <td>{s.status ? <StatusBadge status={s.status}>{statusLabel(s.status)}</StatusBadge> : '—'}</td>
                          <td>
                            {s.amountMinor === null || s.amountMinor === undefined
                              ? <span className="text-fg-muted">Amount not reported</span>
                              : <Money amountMinor={s.amountMinor} currency={s.currency ?? 'NGN'} />}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                </LedgerTable>
              ) : (
<p className="text-sm text-fg-muted">None moving.</p>
              )}
            </div>
          </LedgerSection>

          <LedgerSection className="mb-4" title={<>Pause history</>}>
<div>
              {detail.pauseHistory && detail.pauseHistory.length > 0 ? (
                <LedgerTable label="Pause history">
                    <thead>
<tr>
                      <th scope="col">Action</th>
                      <th scope="col">Who</th>
                      <th scope="col">Reason</th>
                      <th scope="col">When</th>
                    </tr>
</thead>
                    <tbody>
                      {detail.pauseHistory.map((entry, index) => (
                        <tr key={`${entry.action}-${entry.createdAt ?? index}`}>
                          <td>{canonicalLabel(entry.action.trim().toLowerCase(), 'Action not reported')}</td>
                          <td>{entry.actorId ? plainActor(entry.actorId).replace(/ \(ref [^)]+\)$/, '') : 'Name not reported'}</td>
                          <td>{plainGateReason(entry.reason) || 'No reason recorded'}</td>
                          <td>{formatLagosTime(entry.createdAt) ?? '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                </LedgerTable>
              ) : (
                <p className="text-sm text-fg-muted">No pause or resume recorded.</p>
              )}
            </div>
          </LedgerSection>

          <RoleGate action="mutate">
            <div className="mt-6 grid gap-6 lg:grid-cols-2">
              <ReasonAction
                title="Pause new settlements"
                description="A second admin must approve. New settlements then stop; ones already moving finish."
                buttonLabel="Review & file pause"
                confirmLabel={pauseScope === 'rail' ? `pause ${railLabel(rail)}` : `pause corridor ${pauseCorridor || '(choose one)'}`}
                onSubmit={async (reason) => {
                  if (pauseScope === 'corridor' && !pauseCorridor) {
                    throw new Error('Choose the corridor to pause.')
                  }
                  const approval = pauseScope === 'rail'
                    ? await requestRailPause(rail, reason, { idempotencyKey: newIdempotencyKey() })
                    : await requestCorridorPause(pauseCorridor, reason, { idempotencyKey: newIdempotencyKey() })
                  return <ApprovalReceipt approval={approval} what={pauseScope === 'rail' ? `Pausing ${railLabel(rail)}` : `Pausing corridor ${pauseCorridor}`} />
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
                          <ListBox.Item key="rail" id="rail" textValue="Whole rail">Whole rail ({railLabel(rail)})</ListBox.Item>
                          <ListBox.Item key="corridor" id="corridor" textValue="One corridor">One corridor</ListBox.Item>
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
                              <ListBox.Item key={name} id={name} textValue={name.trim().toUpperCase()}>{name.trim().toUpperCase()}</ListBox.Item>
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
                description="A second admin must approve before settlements restart."
                buttonLabel="Review & file resume"
                confirmLabel={pauseScope === 'rail' ? `resume ${railLabel(rail)}` : `resume corridor ${pauseCorridor || '(choose above)'}`}
                onSubmit={async (reason) => {
                  if (pauseScope === 'corridor' && !pauseCorridor) {
                    throw new Error('Choose the corridor above first, then file the resume.')
                  }
                  const approval = pauseScope === 'rail'
                    ? await requestRailResume(rail, reason, { idempotencyKey: newIdempotencyKey() })
                    : await requestCorridorResume(pauseCorridor, reason, { idempotencyKey: newIdempotencyKey() })
                  return <ApprovalReceipt approval={approval} what={pauseScope === 'rail' ? `Resuming ${railLabel(rail)}` : `Resuming corridor ${pauseCorridor}`} />
                }}
              />
            </div>
          </RoleGate>
        </>
      ) : null}
    </>
  )
}
