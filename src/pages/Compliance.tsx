import { useCallback, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Alert, Button, Card, Input, Table } from '@heroui/react'
import {
  DataStateView,
  FilterBar,
  Money,
  FilterField,
  MetricsRow,
  MetricCard,
  PageHeader,
  PaginationControls,
  SkeletonMetrics,
  StatusBadge,
  stateForError,
  type DataState,
} from '../components/ui'
import RefreshBar from '../components/RefreshBar'
import {
  approveKyb,
  decideComplianceApproval,
  fetchComplianceApprovals,
  fetchComplianceHolds,
  fetchComplianceSummary,
  fetchScreeningResults,
  fetchTravelRuleRecords,
  fetchWatchlist,
  newIdempotencyKey,
  type ComplianceApproval,
  type ComplianceHold,
  type ComplianceSummary,
  type PageInfo,
  type ScreeningResult,
  type TravelRuleRecord,
  type WatchlistInfo,
} from '../api'
import { formatLagosTime } from '../lib/money'

/**
 * A15 Compliance oversight (`/compliance`) — Phase A3.
 *
 * Calls E64 summary, E65 holds, E66 screening list, E67 Travel Rule,
 * E68 watchlist version/date. Every number links to its list on this
 * page; case detail lives in Compliance Console (roadmap §2.5).
 *
 * CORRECTED screening shape (B-19, W6 `feat/backend-a3-a4`): sanctions
 * matches and KYB failures are SEPARATE numbers. A sanctions match is
 * rendered as a sanctions match — never as a KYB failure. Field names
 * are verified against W6's persisted `ComplianceDecision` (E66) and
 * the E64 summary: flat counts, reason "sanctions match" (risk 100) /
 * "KYB not completed" (risk 90), `sanctionsListStatus` /
 * `sanctionsWarning` / `vendor` passed through unchanged.
 *
 * Institution-scoped: E64/E66/E67 all require `?institutionId=` (the
 * BFF and the compliance engine both 400 without it), so the page
 * takes it from the URL like Ledger/Corridors do and prompts for one
 * instead of firing requests that cannot succeed. E68 (watchlist) is
 * not institution-scoped and loads regardless.
 *
 * NO case actions in Admin: no clearing/rejecting/escalating a case, no
 * editing a sanctions list, no reviewing KYB documents, no releasing a
 * hold. An `admin` token attempting a case mutation gets 403 `requires
 * Compliance Console`.
 */
function countOf(value: number | { count?: number } | null | undefined): string {
  if (value === undefined || value === null) return 'unavailable'
  if (typeof value === 'number') return String(value)
  return value.count === undefined || value.count === null ? 'unavailable' : String(value.count)
}

const NO_INSTITUTION: DataState = {
  status: 'empty',
  title: 'Choose an institution',
  description:
    'Compliance oversight is institution-scoped: E64/E66/E67 require an institutionId. Add ?institutionId=<id> to the URL.',
}

export default function Compliance() {
  const [searchParams, setSearchParams] = useSearchParams()
  const institutionId = searchParams.get('institutionId') ?? ''
  const [state, setState] = useState<DataState>({ status: 'loading' })
  const [summary, setSummary] = useState<ComplianceSummary | null>(null)
  const [watchlist, setWatchlist] = useState<WatchlistInfo | null>(null)

  const [holds, setHolds] = useState<ComplianceHold[]>([])
  const [holdsPage, setHoldsPage] = useState<PageInfo>({ page: 1, pageSize: 25, totalItems: 0, totalPages: 0 })
  const [holdsPageNumber, setHoldsPageNumber] = useState(1)
  const [holdsState, setHoldsState] = useState<DataState | null>(null)

  const [screening, setScreening] = useState<ScreeningResult[]>([])
  const [screeningPage, setScreeningPage] = useState<PageInfo>({ page: 1, pageSize: 25, totalItems: 0, totalPages: 0 })
  const [screeningPageNumber, setScreeningPageNumber] = useState(1)
  const [screeningState, setScreeningState] = useState<DataState | null>(null)

  const [travelRule, setTravelRule] = useState<TravelRuleRecord[]>([])
  const [travelPage, setTravelPage] = useState<PageInfo>({ page: 1, pageSize: 25, totalItems: 0, totalPages: 0 })
  const [travelPageNumber, setTravelPageNumber] = useState(1)
  const [travelState, setTravelState] = useState<DataState | null>(null)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [fetchMs, setFetchMs] = useState<number | null>(null)
  const [loading, setLoading] = useState(true)

  const setParam = (key: string, value: string) => {
    const next = new URLSearchParams(searchParams)
    if (value) next.set(key, value)
    else next.delete(key)
    setSearchParams(next)
  }

  const load = useCallback(() => {
    const started = Date.now()
    setLoading(true)
    setState({ status: 'loading' })
    Promise.all([
      institutionId ? fetchComplianceSummary(institutionId) : Promise.resolve(null),
      fetchWatchlist(),
    ])
      .then(([summaryResult, watchlistResult]) => {
        setSummary(summaryResult)
        setWatchlist(watchlistResult)
        setLastUpdated(new Date())
        setFetchMs(Date.now() - started)
        setLoading(false)
        if (!institutionId) setState(NO_INSTITUTION)
        else setState({ status: 'empty', title: '', description: '' })
      })
      .catch((error: unknown) => {
        setLoading(false)
        setState(stateForError(error))
      })
  }, [institutionId])

  const loadHolds = useCallback(() => {
    if (!institutionId) {
      setHoldsState(NO_INSTITUTION)
      return
    }
    setHoldsState({ status: 'loading' })
    fetchComplianceHolds({ page: holdsPageNumber, pageSize: 25 }, { institutionId })
      .then((result) => {
        setHolds(result.items)
        setHoldsPage(result.page)
        setHoldsState(null)
      })
      .catch((error: unknown) => {
        setHoldsState(stateForError(error))
      })
  }, [holdsPageNumber, institutionId])

  const loadScreening = useCallback(() => {
    if (!institutionId) {
      setScreeningState(NO_INSTITUTION)
      return
    }
    setScreeningState({ status: 'loading' })
    fetchScreeningResults({ page: screeningPageNumber, pageSize: 25 }, institutionId)
      .then((result) => {
        setScreening(result.items)
        setScreeningPage(result.page)
        setScreeningState(null)
      })
      .catch((error: unknown) => {
        setScreeningState(stateForError(error))
      })
  }, [screeningPageNumber, institutionId])

  const loadTravelRule = useCallback(() => {
    if (!institutionId) {
      setTravelState(NO_INSTITUTION)
      return
    }
    setTravelState({ status: 'loading' })
    fetchTravelRuleRecords({ page: travelPageNumber, pageSize: 25 }, institutionId)
      .then((result) => {
        setTravelRule(result.items)
        setTravelPage(result.page)
        setTravelState(null)
      })
      .catch((error: unknown) => {
        setTravelState(stateForError(error))
      })
  }, [travelPageNumber, institutionId])

  useEffect(() => {
    load()
    loadHolds()
    loadScreening()
    loadTravelRule()
  }, [load, loadHolds, loadScreening, loadTravelRule])

  // Compliance actions (Wave 4): KYB approval for the scoped
  // institution and the compliance approvals queue. Casework beyond
  // these real endpoints (clearing a screening, releasing a hold)
  // is deliberately not offered here.
  const [kybExpiry, setKybExpiry] = useState('')
  const [kybConfirm, setKybConfirm] = useState(false)
  const [actionState, setActionState] = useState<DataState | null>(null)
  const [actionResult, setActionResult] = useState<string | null>(null)
  const [compApprovals, setCompApprovals] = useState<ComplianceApproval[]>([])
  const [compApprovalsState, setCompApprovalsState] = useState<DataState>({ status: 'loading' })
  const [deciding, setDeciding] = useState<string | null>(null)
  const loadCompApprovals = useCallback(() => {
    setCompApprovalsState({ status: 'loading' })
    fetchComplianceApprovals('PENDING')
      .then((items) => {
        setCompApprovals(items)
        setCompApprovalsState(
          items.length === 0
            ? { status: 'empty', title: 'Nothing waiting', description: 'No compliance approvals are waiting for a decision.' }
            : { status: 'loading' },
        )
      })
      .catch((error: unknown) => setCompApprovalsState(stateForError(error)))
  }, [])
  useEffect(() => {
    loadCompApprovals()
  }, [loadCompApprovals])
  const submitKyb = () => {
    if (!institutionId) return
    if (!kybConfirm) {
      setActionState({ status: 'error', message: 'Tick the confirmation first — this records a real KYB approval.' })
      return
    }
    let expiresAt: string | undefined
    if (kybExpiry.trim()) {
      const parsed = new Date(kybExpiry.trim())
      if (Number.isNaN(parsed.getTime())) {
        setActionState({ status: 'error', message: 'Expiry must be a valid date, for example 2027-12-31.' })
        return
      }
      expiresAt = parsed.toISOString()
    }
    setActionState({ status: 'loading' })
    approveKyb(institutionId, expiresAt ?? null, { idempotencyKey: newIdempotencyKey() })
      .then(() => {
        setActionState(null)
        setKybConfirm(false)
        setActionResult(`KYB approved for ${institutionId}${expiresAt ? ` until ${kybExpiry.trim()}` : ' with no expiry recorded'}.`)
        load()
      })
      .catch((error: unknown) => setActionState(stateForError(error)))
  }
  const decide = (row: ComplianceApproval, decision: 'approve' | 'reject') => {
    setDeciding(row.id)
    decideComplianceApproval(row.id, decision, { idempotencyKey: newIdempotencyKey() })
      .then(() => {
        setActionResult(`${decision === 'approve' ? 'Approved' : 'Rejected'}: ${row.action ?? row.kind ?? 'compliance approval'} (${row.id}).`)
        loadCompApprovals()
      })
      .catch((error: unknown) => setActionState(stateForError(error)))
      .finally(() => setDeciding(null))
  }
  const [screeningSearch, setScreeningSearch] = useState('')

  const screeningVolume =
    summary?.screeningVolume === undefined || summary.screeningVolume === null
      ? 'unavailable'
      : String(summary.screeningVolume)

  return (
    <>
      <PageHeader
        title="Compliance"
        description="Screening results, sanctions matches, holds, identity checks (KYB) and decisions waiting for you."
      />
      <RefreshBar lastUpdated={lastUpdated} fetchMs={fetchMs} loading={loading} onRefresh={load} />
      <FilterBar>
        <FilterField label="Institution ID">
          <Input
            aria-label="Institution ID filter"
            value={institutionId}
            onChange={(e) => setParam('institutionId', e.target.value)}
            placeholder="inst_…"
          />
        </FilterField>
      </FilterBar>
      <Alert className="mb-4 max-w-2xl">
        <Alert.Indicator />
        <Alert.Content>
          <Alert.Title>What you can and cannot do here</Alert.Title>
          <Alert.Description>
            You can approve an institution&apos;s identity check (KYB) and decide compliance
            approvals below. You cannot clear a screening result, edit the sanctions list, or
            release a hold from this console — those stay with the compliance process, so nobody
            can quietly clear their own block. The backend refuses them here too.
          </Alert.Description>
        </Alert.Content>
      </Alert>

      {state.status === 'error' ||
      state.status === 'forbidden' ||
      state.status === 'not-found' ||
      state.status === 'unavailable' ||
      state.status === 'not-configured' ? (
        <DataStateView state={state} onRetry={load} />
      ) : loading && summary === null && institutionId ? (
        <SkeletonMetrics count={4} />
      ) : state.status === 'empty' && summary === null && institutionId === '' ? (
        <DataStateView state={state} onRetry={load} />
      ) : null}

      {institutionId ? (
        <Card className="mb-4 border border-line bg-canvas-elevated">
          <Card.Header><Card.Title>Compliance actions</Card.Title></Card.Header>
          <Card.Content className="flex flex-col gap-4">
            <div className="flex flex-col gap-2">
              <p className="text-sm font-medium">Approve identity check (KYB) for this institution</p>
              <p className="text-sm text-fg-muted">
                Only do this once the institution&apos;s documents have actually been checked.
                A suspended institution cannot be brought back this way.
              </p>
              <div className="grid gap-3 md:grid-cols-2">
                <label className="flex flex-col gap-1 text-sm text-fg-muted">
                  Expiry date (optional)
                  <Input aria-label="KYB expiry date" value={kybExpiry} onChange={(e) => setKybExpiry(e.target.value)} placeholder="e.g. 2027-12-31" />
                </label>
                <label className="flex items-center gap-2 self-end text-sm text-fg">
                  <input type="checkbox" aria-label="I confirm the documents were checked" checked={kybConfirm} onChange={(e) => setKybConfirm(e.target.checked)} />
                  I confirm the documents were checked
                </label>
              </div>
              <div>
                <Button variant="primary" size="sm" onPress={submitKyb} isDisabled={actionState?.status === 'loading'}>
                  {actionState?.status === 'loading' ? 'Saving…' : 'Approve KYB'}
                </Button>
              </div>
            </div>
            <div className="flex flex-col gap-2">
              <p className="text-sm font-medium">Decisions waiting</p>
              {compApprovals.length === 0 ? (
                compApprovalsState.status === 'empty' ? (
                  <p className="text-sm text-fg-muted">{compApprovalsState.description}</p>
                ) : compApprovalsState.status === 'loading' ? (
                  <p className="text-sm text-fg-muted">Loading decisions waiting…</p>
                ) : (
                  <p className="text-sm text-fg-muted">
                    Decisions waiting could not be loaded.{' '}
                    <Button variant="secondary" size="sm" onPress={loadCompApprovals}>Retry</Button>
                  </p>
                )
              ) : (
                <Table aria-label="Compliance approvals waiting">
                  <Table.Content>
                    <Table.Header>
                      <Table.Column isRowHeader>What</Table.Column>
                      <Table.Column>Asked by</Table.Column>
                      <Table.Column>When</Table.Column>
                      <Table.Column>Decision</Table.Column>
                    </Table.Header>
                    <Table.Body>
                      {compApprovals.map((row) => (
                        <Table.Row key={row.id}>
                          <Table.Cell>{row.action ?? row.kind ?? 'Compliance approval'}<span className="block text-xs text-fg-muted">{row.resourceId ?? row.id}</span></Table.Cell>
                          <Table.Cell>{row.maker ?? '—'}</Table.Cell>
                          <Table.Cell>{formatLagosTime(row.createdAt) ?? '—'}</Table.Cell>
                          <Table.Cell>
                            <div className="flex gap-2">
                              <Button variant="primary" size="sm" isDisabled={deciding === row.id} onPress={() => decide(row, 'approve')}>Approve</Button>
                              <Button variant="secondary" size="sm" isDisabled={deciding === row.id} onPress={() => decide(row, 'reject')}>Reject</Button>
                            </div>
                          </Table.Cell>
                        </Table.Row>
                      ))}
                    </Table.Body>
                  </Table.Content>
                </Table>
              )}
              <p className="text-sm text-fg-muted">You cannot decide something you filed yourself — the backend refuses it.</p>
            </div>
            {actionState ? <DataStateView state={actionState} /> : null}
            {actionResult ? <p className="text-sm text-fg">{actionResult}</p> : null}
          </Card.Content>
        </Card>
      ) : null}

      {summary ? (
        <>
          <Card className="mb-4 border border-line bg-canvas-elevated">
            <Card.Header>
              <Card.Title>Screening summary</Card.Title>
            </Card.Header>
            <Card.Content className="flex flex-col gap-4">
              <MetricsRow>
                <MetricCard label="Screening volume" value={screeningVolume} />
                <MetricCard
                  label="Sanctions matches"
                  value={
                    <Link className="text-accent underline" to="#screening">
                      {countOf(summary.sanctionsMatches)}
                    </Link>
                  }
                />
                <MetricCard
                  label="KYB failures"
                  value={
                    <Link className="text-accent underline" to="#screening">
                      {countOf(summary.kybFailures)}
                    </Link>
                  }
                />
                <MetricCard label="Open cases" value={countOf(summary.openCases)} />
              </MetricsRow>
              <p className="text-sm text-fg-muted">
                Sanctions matches and KYB failures are separate findings. A
                sanctions match is the most serious finding and is never
                hidden under a KYB label (B-19 corrected shape).
              </p>
              <dl className="grid gap-3 text-sm md:grid-cols-4">
                <div>
                  <dt className="text-fg-muted">Open holds</dt>
                  <dd>
                    <Link className="text-accent underline" to="#holds">
                      {countOf(summary.holdsCount)}
                    </Link>
                  </dd>
                </div>
                <div>
                  <dt className="text-fg-muted">Travel Rule — records</dt>
                  <dd>{summary.travelRuleStatus?.records ?? 'unavailable'}</dd>
                </div>
                <div>
                  <dt className="text-fg-muted">Travel Rule — vendors</dt>
                  <dd>
                    {summary.travelRuleStatus?.vendors?.length
                      ? summary.travelRuleStatus.vendors.join(', ')
                      : 'unavailable'}
                  </dd>
                </div>
                <div>
                  <dt className="text-fg-muted">Travel Rule — latest</dt>
                  <dd>{formatLagosTime(summary.travelRuleStatus?.latestAt) ?? 'unavailable'}</dd>
                </div>
                <div>
                  <dt className="text-fg-muted">Sanctions list entries</dt>
                  <dd>{countOf(summary.sanctionsListEntries)}</dd>
                </div>
                <div>
                  <dt className="text-fg-muted">AML alerts open</dt>
                  <dd>{countOf(summary.amlAlertsOpen)}</dd>
                </div>
              </dl>
              <p className="text-sm text-fg-muted">
                Watchlist status:{' '}
                <span className="font-mono">{watchlist?.listStatus ?? 'unavailable'}</span>
                {' '}· last sync:{' '}
                {formatLagosTime(watchlist?.lastSyncAt) ?? 'unavailable'}
                {watchlist?.localCount !== undefined ? ` · local entries: ${watchlist.localCount}` : ''}
                {watchlist?.vendor ? ` · vendor: ${watchlist.vendor}` : ''}
              </p>
            </Card.Content>
          </Card>

          <Card id="holds" className="mb-4 border border-line bg-canvas-elevated">
            <Card.Header>
              <Card.Title>Holds on money</Card.Title>
            </Card.Header>
            <Card.Content>
              {holdsState ? (
                <DataStateView state={holdsState} />
              ) : holds.length === 0 ? (
                <p className="text-sm text-fg-muted">No holds returned for this institution.</p>
              ) : (
                <>
                  <Table aria-label="Compliance holds">
                    <Table.Content>
                      <Table.Header>
                        <Table.Column isRowHeader>Reason</Table.Column>
                        <Table.Column>Amount</Table.Column>
                        <Table.Column>Account</Table.Column>
                        <Table.Column>Placed by</Table.Column>
                        <Table.Column>Placed</Table.Column>
                        <Table.Column>Status</Table.Column>
                      </Table.Header>
                      <Table.Body>
                        {holds.map((row) => (
                          <Table.Row key={row.id ?? row.holdId}>
                            <Table.Cell>
                              {row.reason ?? '—'}
                              <span className="block text-xs text-fg-muted">{row.reference ?? row.settlementId ?? row.caseId ?? row.id ?? row.holdId ?? ''}</span>
                            </Table.Cell>
                            <Table.Cell><Money amountMinor={row.amountMinor} currency={row.currency} /></Table.Cell>
                            <Table.Cell>{row.accountId ?? row.paymentId ?? '—'}</Table.Cell>
                            <Table.Cell>{row.placedBy ?? '—'}</Table.Cell>
                            <Table.Cell>{formatLagosTime(row.createdAt) ?? (row.ageDays !== undefined ? `${row.ageDays} days ago` : '—')}</Table.Cell>
                            <Table.Cell>
                              {row.status ? <StatusBadge status={row.status} /> : '—'}
                            </Table.Cell>
                          </Table.Row>
                        ))}
                      </Table.Body>
                    </Table.Content>
                  </Table>
                  <PaginationControls
                    page={holdsPage}
                    onPageChange={(next) => setHoldsPageNumber(next)}
                    onPageSizeChange={() => setHoldsPageNumber(1)}
                  />
                </>
              )}
              <p className="mt-4 text-sm text-fg-muted">
                Holds are read-only here. Releasing a hold is a Compliance
                Console action — Admin cannot release its own compliance block.
              </p>
            </Card.Content>
          </Card>

          <Card id="screening" className="mb-4 border border-line bg-canvas-elevated">
            <Card.Header>
              <Card.Title>Screening results</Card.Title>
            </Card.Header>
            <Card.Content>
              <div className="mb-3 max-w-sm">
                <label className="flex flex-col gap-1 text-sm text-fg-muted">
                  Search screening results
                  <Input aria-label="Search screening results" value={screeningSearch} onChange={(e) => setScreeningSearch(e.target.value)} placeholder="Reason, vendor or reference" />
                </label>
              </div>
              {screeningState ? (
                <DataStateView state={screeningState} />
              ) : screening.length === 0 ? (
                <p className="text-sm text-fg-muted">No screening results returned.</p>
              ) : (
                <>
                  <Table aria-label="Screening results">
                    <Table.Content>
                      <Table.Header>
                        <Table.Column isRowHeader>Screening</Table.Column>
                        <Table.Column>Institution</Table.Column>
                        <Table.Column>Reason</Table.Column>
                        <Table.Column>Risk score</Table.Column>
                        <Table.Column>Approved</Table.Column>
                        <Table.Column>Sanctions list status</Table.Column>
                        <Table.Column>Sanctions warning</Table.Column>
                        <Table.Column>Vendor</Table.Column>
                        <Table.Column>Screened at</Table.Column>
                      </Table.Header>
                      <Table.Body>
                        {screening.filter((row) => !screeningSearch.trim() || `${row.id} ${row.reason ?? ''} ${row.vendor ?? ''} ${row.institutionId ?? ''}`.toLowerCase().includes(screeningSearch.trim().toLowerCase())).map((row) => (
                          <Table.Row key={row.id}>
                            <Table.Cell>
                              <span className="font-mono">{row.id}</span>
                            </Table.Cell>
                            <Table.Cell>{row.institutionId ?? '—'}</Table.Cell>
                            <Table.Cell>
                              {row.reason === 'sanctions match' ? (
                                <span className="text-fg">sanctions match</span>
                              ) : (
                                (row.reason ?? '—')
                              )}
                            </Table.Cell>
                            <Table.Cell>{row.riskScore ?? '—'}</Table.Cell>
                            <Table.Cell>
                              {row.approved === undefined ? '—' : row.approved ? 'yes' : 'no'}
                            </Table.Cell>
                            <Table.Cell>{row.sanctionsListStatus ?? '—'}</Table.Cell>
                            <Table.Cell>{row.sanctionsWarning ?? '—'}</Table.Cell>
                            <Table.Cell>{row.vendor ? row.vendor : 'none'}</Table.Cell>
                            <Table.Cell>{formatLagosTime(row.createdAt) ?? '—'}</Table.Cell>
                          </Table.Row>
                        ))}
                      </Table.Body>
                    </Table.Content>
                  </Table>
                  <PaginationControls
                    page={screeningPage}
                    onPageChange={(next) => setScreeningPageNumber(next)}
                    onPageSizeChange={() => setScreeningPageNumber(1)}
                  />
                </>
              )}
            </Card.Content>
          </Card>

          <Card id="travel-rule" className="mb-4 border border-line bg-canvas-elevated">
            <Card.Header>
              <Card.Title>Travel Rule status</Card.Title>
            </Card.Header>
            <Card.Content>
              {travelState ? (
                <DataStateView state={travelState} />
              ) : travelRule.length === 0 ? (
                <p className="text-sm text-fg-muted">No Travel Rule records returned.</p>
              ) : (
                <>
                  <Table aria-label="Travel Rule records">
                    <Table.Content>
                      <Table.Header>
                        <Table.Column isRowHeader>Exchange</Table.Column>
                        <Table.Column>Originator</Table.Column>
                        <Table.Column>Beneficiary</Table.Column>
                        <Table.Column>Asset</Table.Column>
                        <Table.Column>Amount</Table.Column>
                        <Table.Column>Vendor actually used</Table.Column>
                        <Table.Column>Protocol</Table.Column>
                        <Table.Column>Status</Table.Column>
                        <Table.Column>Created at</Table.Column>
                      </Table.Header>
                      <Table.Body>
                        {travelRule.map((row) => (
                          <Table.Row key={row.id}>
                            <Table.Cell>
                              <span className="font-mono">{row.exchangeId ?? row.id}</span>
                            </Table.Cell>
                            <Table.Cell>{row.originator ?? '—'}</Table.Cell>
                            <Table.Cell>{row.beneficiary ?? '—'}</Table.Cell>
                            <Table.Cell>{row.asset ?? '—'}</Table.Cell>
                            <Table.Cell>{row.amount ?? '—'}</Table.Cell>
                            <Table.Cell>{row.vendor ?? 'unavailable'}</Table.Cell>
                            <Table.Cell>{row.protocol ?? '—'}</Table.Cell>
                            <Table.Cell>
                              {row.status ? <StatusBadge status={row.status} /> : '—'}
                            </Table.Cell>
                            <Table.Cell>{formatLagosTime(row.createdAt) ?? '—'}</Table.Cell>
                          </Table.Row>
                        ))}
                      </Table.Body>
                    </Table.Content>
                  </Table>
                  <PaginationControls
                    page={travelPage}
                    onPageChange={(next) => setTravelPageNumber(next)}
                    onPageSizeChange={() => setTravelPageNumber(1)}
                  />
                </>
              )}
              <p className="mt-4 text-sm text-fg-muted">
                The vendor shown is the vendor actually used. No vendor is
                assumed — Notabene/TRISA selection is deferred (RX-002).
              </p>
            </Card.Content>
          </Card>
        </>
      ) : null}
    </>
  )
}
