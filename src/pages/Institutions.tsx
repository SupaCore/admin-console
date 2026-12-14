import { useCallback, useEffect, useState } from 'react'
import { Button, Card, Input, ListBox, Select, Table } from '@heroui/react'
import {
  DataStateView,
  PageHeader,
  SkeletonTable,
  StatusBadge,
  stateForError,
  type DataState,
} from '../components/ui'
import RefreshBar from '../components/RefreshBar'
import {
  fetchInstitutionDetail,
  fetchInstitutions,
  fetchOnboarding,
  newIdempotencyKey,
  updateInstitutionStatus,
  type InstitutionDetail,
  type InstitutionSummary,
  type OnboardingRecord,
} from '../api'
import { formatLagosTime } from '../lib/money'

/**
 * A16 Institutions & onboarding (`/institutions`) — Phase A3.
 *
 * Calls E72 list (proxy, EXISTS), E76 detail (KYB status + expiry,
 * rails/corridors enabled, onboarding + certification state) and E77
 * onboarding list (proxy, EXISTS). An institution with expired KYB shows
 * as expired with the expiry date. An E77 failure shows "onboarding
 * unavailable" in the card — it never fails the institutions list.
 *
 * Approve/suspend is a status change (E75) that writes an audit record.
 * Suspend is dual control in Phase A4 (B-23): until then the page says
 * so plainly next to the action. Full onboarding workflow (KYB document
 * upload, approval chain) is OUT of v1 — status view only.
 */
function kybLabel(detail: InstitutionDetail, now: number): { text: string; expired: boolean } {
  if (!detail.kybExpiresAt) {
    return { text: `${detail.kybStatus ?? 'unknown'} (no expiry returned)`, expired: false }
  }
  const expiry = new Date(detail.kybExpiresAt)
  const expired = !Number.isNaN(expiry.getTime()) && expiry.getTime() < now
  return {
    text: `${detail.kybStatus ?? 'unknown'} — expires ${formatLagosTime(detail.kybExpiresAt) ?? detail.kybExpiresAt}${expired ? ' (expired)' : ''}`,
    expired,
  }
}

export default function Institutions() {
  // One "now" for the whole page lifetime: KYB-expiry is judged against a
  // stable instant, not a fresh Date.now() on every render (oxlint purity).
  const [now] = useState(() => Date.now())
  const [state, setState] = useState<DataState>({ status: 'loading' })
  const [items, setItems] = useState<InstitutionSummary[]>([])
  const [loaded, setLoaded] = useState(false)
  const [onboarding, setOnboarding] = useState<OnboardingRecord[]>([])
  // E77 (onboarding list) is a proxied read that can fail independently of
  // the BFF institutions list — e.g. the certification-engine path
  // mismatch returns 500 for it while E76 succeeds. Tolerate that failure
  // (like the BFF does for the same data) instead of failing the page.
  const [onboardingUnavailable, setOnboardingUnavailable] = useState(false)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [fetchMs, setFetchMs] = useState<number | null>(null)
  const [loading, setLoading] = useState(true)

  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [detail, setDetail] = useState<InstitutionDetail | null>(null)
  const [detailState, setDetailState] = useState<DataState | null>(null)

  const [statusTarget, setStatusTarget] = useState('')
  const [statusReason, setStatusReason] = useState('')
  const [statusState, setStatusState] = useState<DataState | null>(null)
  const [statusResult, setStatusResult] = useState<string | null>(null)

  const load = useCallback(() => {
    const started = Date.now()
    setLoading(true)
    setState({ status: 'loading' })
    setLoaded(false)
    setOnboardingUnavailable(false)
    // Load the two lists independently: an onboarding (E77) failure must
    // not fail the institutions list. Promise.all would reject the whole
    // load on either failure and show an error state with no institutions.
    Promise.allSettled([fetchInstitutions(), fetchOnboarding()]).then(
      ([institutionsResult, onboardingResult]) => {
        if (institutionsResult.status === 'rejected') {
          setState(stateForError(institutionsResult.reason))
          return
        }
        const institutions = institutionsResult.value
        setItems(institutions)
        if (onboardingResult.status === 'fulfilled') {
          setOnboarding(onboardingResult.value)
        } else {
          setOnboarding([])
          setOnboardingUnavailable(true)
        }
        setLoaded(true)
        setLoading(false)
        setLastUpdated(new Date())
        setFetchMs(Date.now() - started)
        if (institutions.length === 0) {
          setState({
            status: 'empty',
            title: 'No institutions yet',
            description:
              'No institutions have been registered. An empty list means no institutions exist — it is not a claim that all institutions are active.',
          })
        }
      },
    )
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const openDetail = (id: string) => {
    setSelectedId(id)
    setDetail(null)
    setDetailState({ status: 'loading' })
    fetchInstitutionDetail(id)
      .then((result) => {
        setDetail(result)
        setDetailState(null)
      })
      .catch((error: unknown) => {
        setDetailState(stateForError(error))
      })
  }

  const submitStatus = (status: string) => {
    if (!selectedId) return
    if (!statusReason.trim()) {
      setStatusState({ status: 'error', message: 'A reason is required. The status change is written to the audit trail.' })
      return
    }
    setStatusState({ status: 'loading' })
    updateInstitutionStatus(selectedId, { status, reason: statusReason }, { idempotencyKey: newIdempotencyKey() })
      .then((updated) => {
        setStatusResult(`Institution ${updated.id} is now ${updated.status ?? status}.`)
        setStatusState(null)
        load()
        openDetail(selectedId)
      })
      .catch((error: unknown) => {
        setStatusState(stateForError(error))
      })
  }

  const hasData = loaded && items.length > 0

  return (
    <>
      <PageHeader
        title="Institutions & onboarding"
        description="List/detail, KYB status + expiry, rails/corridors enabled, approve/suspend, onboarding + certification state. An institution with expired KYB shows as expired with the expiry date."
      />
      <RefreshBar lastUpdated={lastUpdated} fetchMs={fetchMs} loading={loading} onRefresh={load} />

      {state.status === 'error' ||
      state.status === 'forbidden' ||
      state.status === 'not-found' ||
      state.status === 'unavailable' ||
      state.status === 'not-configured' ? (
        <DataStateView state={state} onRetry={load} />
      ) : !loaded && state.status === 'loading' ? (
        <SkeletonTable cols={6} />
      ) : !hasData ? (
        <DataStateView state={state} onRetry={load} />
      ) : null}

      {hasData ? (
        <>
          <div className="overflow-hidden rounded-[var(--radius-panel)] border border-line bg-canvas-elevated">
          <Table aria-label="Institutions">
            <Table.Content>
              <Table.Header>
                <Table.Column isRowHeader>Institution</Table.Column>
                <Table.Column>Name</Table.Column>
                <Table.Column>Status</Table.Column>
                <Table.Column>KYB status</Table.Column>
                <Table.Column>KYB expiry</Table.Column>
                <Table.Column>Detail</Table.Column>
              </Table.Header>
              <Table.Body>
                {items.map((row) => {
                  const id = row.institutionId ?? row.id
                  const expired = row.kybExpiresAt
                    ? new Date(row.kybExpiresAt).getTime() < now
                    : false
                  return (
                    <Table.Row key={id}>
                      <Table.Cell>
                        <span className="font-mono">{id}</span>
                      </Table.Cell>
                      <Table.Cell>{row.name ?? '—'}</Table.Cell>
                      <Table.Cell>
                        {row.status ? <StatusBadge status={row.status} /> : '—'}
                      </Table.Cell>
                      <Table.Cell>
                        {row.kybStatus ?? '—'}
                        {expired ? ' (expired)' : ''}
                      </Table.Cell>
                      <Table.Cell>{formatLagosTime(row.kybExpiresAt) ?? '—'}</Table.Cell>
                      <Table.Cell>
                        <Button variant="secondary" size="sm" onPress={() => openDetail(id)}>
                          View detail
                        </Button>
                      </Table.Cell>
                    </Table.Row>
                  )
                })}
              </Table.Body>
            </Table.Content>
          </Table>
          </div>

          <Card className="mt-4 border border-line bg-canvas-elevated">
            <Card.Header>
              <Card.Title>Onboarding &amp; certification state</Card.Title>
            </Card.Header>
            <Card.Content>
              {onboardingUnavailable ? (
                <p className="text-sm text-fg-muted">
                  Onboarding unavailable — the onboarding list could not be
                  loaded. The institutions list above is unaffected.
                </p>
              ) : onboarding.length === 0 ? (
                <p className="text-sm text-fg-muted">
                  No onboarding records returned. The full onboarding workflow
                  (KYB document upload, approval chain) is out of v1 — this
                  page shows status only.
                </p>
              ) : (
                <Table aria-label="Onboarding records">
                  <Table.Content>
                    <Table.Header>
                      <Table.Column isRowHeader>Onboarding</Table.Column>
                      <Table.Column>Institution</Table.Column>
                      <Table.Column>Status</Table.Column>
                      <Table.Column>Stage</Table.Column>
                      <Table.Column>Updated</Table.Column>
                    </Table.Header>
                    <Table.Body>
                      {onboarding.map((row) => (
                        <Table.Row key={row.onboardingId}>
                          <Table.Cell>
                            <span className="font-mono">{row.onboardingId}</span>
                          </Table.Cell>
                          <Table.Cell>{row.institutionId ?? '—'}</Table.Cell>
                          <Table.Cell>{row.status ?? '—'}</Table.Cell>
                          <Table.Cell>{row.stage ?? '—'}</Table.Cell>
                          <Table.Cell>{formatLagosTime(row.updatedAt) ?? '—'}</Table.Cell>
                        </Table.Row>
                      ))}
                    </Table.Body>
                  </Table.Content>
                </Table>
              )}
            </Card.Content>
          </Card>
        </>
      ) : null}

      {selectedId ? (
        <Card className="mt-4 border border-line bg-canvas-elevated">
          <Card.Header>
            <Card.Title>Institution {selectedId}</Card.Title>
          </Card.Header>
          <Card.Content className="flex flex-col gap-4">
            {detailState ? <DataStateView state={detailState} /> : null}
            {detail ? (
              <>
                {(() => {
                  const kyb = kybLabel(detail, now)
                  return (
                    <p className="text-sm">
                      KYB: <span className="text-fg">{kyb.text}</span>
                      {kyb.expired ? (
                        <span>
                          {' '}
                          — an expired-KYB institution must not appear as
                          active, and suspending it blocks new initiations
                          for that institution.
                        </span>
                      ) : null}
                    </p>
                  )
                })()}
                <dl className="grid gap-3 text-sm md:grid-cols-3">
                  <div>
                    <dt className="text-fg-muted">Status</dt>
                    <dd>{detail.status ?? '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-fg-muted">Rails enabled</dt>
                    <dd>{detail.rails && detail.rails.length > 0 ? detail.rails.join(', ') : 'none returned'}</dd>
                  </div>
                  <div>
                    <dt className="text-fg-muted">Corridors enabled</dt>
                    <dd>{detail.corridors && detail.corridors.length > 0 ? detail.corridors.join(', ') : 'none returned'}</dd>
                  </div>
                  <div>
                    <dt className="text-fg-muted">Contact</dt>
                    <dd>{detail.contact ?? '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-fg-muted">Onboarding</dt>
                    <dd>{detail.onboardingStatus ?? '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-fg-muted">Certification</dt>
                    <dd>{detail.certificationStatus ?? '—'}</dd>
                  </div>
                </dl>

                <div className="flex flex-col gap-3 border-t border-line pt-4">
                  <h3 className="text-sm font-semibold">Approve / suspend</h3>
                  <p className="text-sm text-fg-muted">
                    Suspending an institution is dual control in Phase A4
                    (B-23). Until then this status change executes via E75 and
                    is written to the audit trail — it is not yet
                    dual-controlled, and the page says so rather than
                    implying a second approval happened.
                  </p>
                  <div className="grid gap-3 md:grid-cols-2">
                    <label className="flex flex-col gap-1 text-sm text-fg-muted">
                      New status
                      <Select
                        aria-label="New institution status"
                        selectedKey={statusTarget}
                        onSelectionChange={(key) => setStatusTarget(key == null ? '' : String(key))}
                      >
                        <Select.Trigger>
                          <Select.Value />
                          <Select.Indicator />
                        </Select.Trigger>
                        <Select.Popover>
                          <ListBox>
                            {['approved', 'suspended', 'active', 'inactive'].map((s) => (
                              <ListBox.Item key={s} id={s}>
                                {s}
                              </ListBox.Item>
                            ))}
                          </ListBox>
                        </Select.Popover>
                      </Select>
                    </label>
                    <label className="flex flex-col gap-1 text-sm text-fg-muted">
                      Reason (written to the audit trail)
                      <Input aria-label="Status change reason" value={statusReason} onChange={(e) => setStatusReason(e.target.value)} placeholder="Why is this status changing?" />
                    </label>
                  </div>
                  <div>
                    <Button
                      variant="primary"
                      size="sm"
                      isDisabled={!statusTarget}
                      onPress={() => submitStatus(statusTarget)}
                    >
                      Apply status change
                    </Button>
                  </div>
                  {statusState ? <DataStateView state={statusState} /> : null}
                  {statusResult ? <p className="text-sm text-fg">{statusResult}</p> : null}
                </div>
              </>
            ) : null}
          </Card.Content>
        </Card>
      ) : null}
    </>
  )
}
