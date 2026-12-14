import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Alert, Card, Table } from '@heroui/react'
import {
  DataStateView,
  PageHeader,
  PaginationControls,
  SkeletonMetrics,
  StatusBadge,
  stateForError,
  type DataState,
} from '../components/ui'
import RefreshBar from '../components/RefreshBar'
import {
  fetchChangeRequests,
  fetchFeeSchedules,
  fetchFxQuotes,
  fetchRoutingRules,
  type ChangeRequest,
  type FeeSchedule,
  type FxQuote,
  type PageInfo,
  type RoutingRule,
} from '../api'
import { formatLagosTime } from '../lib/money'
import ChangeRequestForm from './ChangeRequestForm'

/**
 * A13 FX, fees & routing (`/pricing`) — Phase A3.
 *
 * Read-only: E50 FX rates/quotes (source + timestamp + expiry; a quote
 * past expiry is shown as stale, never as current), E51 fee schedules,
 * E55 routing rules. Changes are request-change only (E57–E59, D-09):
 * the form below submits a change request; the live rule is unchanged
 * until a second approver approves it.
 *
 * Fee/FX disputes: a dispute is a named record linked to a settlement +
 * the quote/fee assessment that produced it, not a free-text note. There
 * is no dispute endpoint in the contract yet — disputes are therefore
 * raised as change requests of kind `fx` / `fee` against the quote or
 * assessment ID, and are listed with the requests below.
 */
function isStale(quote: FxQuote): boolean {
  if (!quote.expiresAt) return false
  const expiry = new Date(quote.expiresAt)
  return !Number.isNaN(expiry.getTime()) && expiry.getTime() < Date.now()
}

export default function Pricing() {
  const [state, setState] = useState<DataState>({ status: 'loading' })
  const [fx, setFx] = useState<FxQuote[]>([])
  const [fees, setFees] = useState<FeeSchedule[]>([])
  const [routing, setRouting] = useState<RoutingRule[]>([])
  const [loaded, setLoaded] = useState(false)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [fetchMs, setFetchMs] = useState<number | null>(null)
  const [loading, setLoading] = useState(true)

  const [requests, setRequests] = useState<ChangeRequest[]>([])
  const [requestsPage, setRequestsPage] = useState<PageInfo>({ page: 1, pageSize: 25, totalItems: 0, totalPages: 0 })
  const [requestsPageNumber, setRequestsPageNumber] = useState(1)
  const [requestsState, setRequestsState] = useState<DataState | null>(null)

  const load = useCallback(() => {
    const started = Date.now()
    setLoading(true)
    setState({ status: 'loading' })
    setLoaded(false)
    Promise.all([fetchFxQuotes(), fetchFeeSchedules(), fetchRoutingRules()])
      .then(([fxRows, feeRows, routingRows]) => {
        setFx(fxRows)
        setFees(feeRows)
        setRouting(routingRows)
        setLoaded(true)
        setLoading(false)
        setLastUpdated(new Date())
        setFetchMs(Date.now() - started)
        if (fxRows.length === 0 && feeRows.length === 0 && routingRows.length === 0) {
          setState({
            status: 'empty',
            title: 'No pricing data yet',
            description:
              'No FX quotes, fee schedules or routing rules were returned. An empty page means no pricing data is available — it is not a zero rate or a zero fee.',
          })
        } else {
          setState({ status: 'empty', title: '', description: '' })
        }
      })
      .catch((error: unknown) => {
        setLoading(false)
        setState(stateForError(error))
      })
  }, [])

  const loadRequests = useCallback(() => {
    setRequestsState({ status: 'loading' })
    fetchChangeRequests({}, { page: requestsPageNumber, pageSize: 25 })
      .then((result) => {
        setRequests(result.items.filter((r) => r.kind === 'fx' || r.kind === 'fee' || r.kind === 'routing'))
        setRequestsPage(result.page)
        setRequestsState(null)
      })
      .catch((error: unknown) => {
        setRequestsState(stateForError(error))
      })
  }, [requestsPageNumber])

  useEffect(() => {
    load()
  }, [load])

  useEffect(() => {
    loadRequests()
  }, [loadRequests])

  const hasData = loaded

  return (
    <>
      <PageHeader
        title="FX, fees & routing"
        description="FX rates/quotes (read, with source, timestamp and expiry), fee schedules (read), routing rules (read). Changes are request-change only — Admin never silently edits a live rule from the browser."
      />
      <RefreshBar lastUpdated={lastUpdated} fetchMs={fetchMs} loading={loading} onRefresh={load} />

      {state.status === 'error' ||
      state.status === 'forbidden' ||
      state.status === 'not-found' ||
      state.status === 'unavailable' ||
      state.status === 'not-configured' ? (
        <DataStateView state={state} onRetry={load} />
      ) : !loaded && state.status === 'loading' ? (
        <SkeletonMetrics count={3} />
      ) : state.status === 'empty' && !hasData ? (
        <DataStateView state={state} onRetry={load} />
      ) : null}

      {hasData ? (
        <>
          <Card className="mb-4 border border-line bg-canvas-elevated">
            <Card.Header>
              <Card.Title>FX rates &amp; quotes</Card.Title>
            </Card.Header>
            <Card.Content>
              {fx.length === 0 ? (
                <p className="text-sm text-fg-muted">No FX quotes returned.</p>
              ) : (
                <Table aria-label="FX quotes">
                  <Table.Content>
                    <Table.Header>
                      <Table.Column isRowHeader>Pair</Table.Column>
                      <Table.Column>Rate</Table.Column>
                      <Table.Column>Source</Table.Column>
                      <Table.Column>Quoted at</Table.Column>
                      <Table.Column>Expires</Table.Column>
                      <Table.Column>Freshness</Table.Column>
                    </Table.Header>
                    <Table.Body>
                      {fx.map((quote, index) => (
                        <Table.Row key={quote.pair ?? `${quote.fromCurrency}-${quote.toCurrency}-${index}`}>
                          <Table.Cell>
                            {quote.pair ?? `${quote.fromCurrency ?? '—'} → ${quote.toCurrency ?? '—'}`}
                          </Table.Cell>
                          <Table.Cell>
                            <span className="font-mono">{quote.rate ?? 'unavailable'}</span>
                          </Table.Cell>
                          <Table.Cell>{quote.source ?? 'unavailable'}</Table.Cell>
                          <Table.Cell>{formatLagosTime(quote.quotedAt) ?? '—'}</Table.Cell>
                          <Table.Cell>{formatLagosTime(quote.expiresAt) ?? '—'}</Table.Cell>
                          <Table.Cell>
                            {isStale(quote) ? (
                              <StatusBadge status="expired" variant="danger">
                                expired — stale rate, do not use
                              </StatusBadge>
                            ) : (
                              <StatusBadge status="current" variant="success">
                                current
                              </StatusBadge>
                            )}
                          </Table.Cell>
                        </Table.Row>
                      ))}
                    </Table.Body>
                  </Table.Content>
                </Table>
              )}
              <p className="mt-4 text-sm text-fg-muted">
                Quotes carry a 5-minute TTL by default. A pair with no rate
                fails the quote — there is no hard-coded fallback rate.
              </p>
            </Card.Content>
          </Card>

          <Card className="mb-4 border border-line bg-canvas-elevated">
            <Card.Header>
              <Card.Title>Fee schedules</Card.Title>
            </Card.Header>
            <Card.Content>
              {fees.length === 0 ? (
                <p className="text-sm text-fg-muted">No fee schedules returned.</p>
              ) : (
                <Table aria-label="Fee schedules">
                  <Table.Content>
                    <Table.Header>
                      <Table.Column isRowHeader>Schedule</Table.Column>
                      <Table.Column>Name</Table.Column>
                      <Table.Column>Currency</Table.Column>
                      <Table.Column>Effective from</Table.Column>
                      <Table.Column>Effective to</Table.Column>
                    </Table.Header>
                    <Table.Body>
                      {fees.map((row) => (
                        <Table.Row key={row.scheduleId}>
                          <Table.Cell>
                            <span className="font-mono">{row.scheduleId}</span>
                          </Table.Cell>
                          <Table.Cell>{row.name ?? '—'}</Table.Cell>
                          <Table.Cell>{row.currency ?? '—'}</Table.Cell>
                          <Table.Cell>{formatLagosTime(row.effectiveFrom) ?? '—'}</Table.Cell>
                          <Table.Cell>{formatLagosTime(row.effectiveTo) ?? '—'}</Table.Cell>
                        </Table.Row>
                      ))}
                    </Table.Body>
                  </Table.Content>
                </Table>
              )}
            </Card.Content>
          </Card>

          <Card className="mb-4 border border-line bg-canvas-elevated">
            <Card.Header>
              <Card.Title>Routing rules</Card.Title>
            </Card.Header>
            <Card.Content>
              {routing.length === 0 ? (
                <p className="text-sm text-fg-muted">No routing rules returned.</p>
              ) : (
                <Table aria-label="Routing rules">
                  <Table.Content>
                    <Table.Header>
                      <Table.Column isRowHeader>Rule</Table.Column>
                      <Table.Column>Name</Table.Column>
                      <Table.Column>Corridor</Table.Column>
                      <Table.Column>Rail</Table.Column>
                      <Table.Column>Priority</Table.Column>
                      <Table.Column>Condition</Table.Column>
                      <Table.Column>Action</Table.Column>
                    </Table.Header>
                    <Table.Body>
                      {routing.map((row) => (
                        <Table.Row key={row.ruleId}>
                          <Table.Cell>
                            <span className="font-mono">{row.ruleId}</span>
                          </Table.Cell>
                          <Table.Cell>{row.name ?? '—'}</Table.Cell>
                          <Table.Cell>{row.corridor ?? '—'}</Table.Cell>
                          <Table.Cell>{row.rail ?? '—'}</Table.Cell>
                          <Table.Cell>{row.priority ?? '—'}</Table.Cell>
                          <Table.Cell>{row.condition ?? '—'}</Table.Cell>
                          <Table.Cell>{row.action ?? '—'}</Table.Cell>
                        </Table.Row>
                      ))}
                    </Table.Body>
                  </Table.Content>
                </Table>
              )}
              <p className="mt-4 text-sm text-fg-muted">
                Routing fails closed naming the missing engine URL when a
                dependency URL is unset — the BFF surfaces that named failure,
                not a canned route.
              </p>
            </Card.Content>
          </Card>

          <ChangeRequestForm kinds={['fx', 'fee', 'routing']} defaultKind="fee" onSubmitted={loadRequests} />

          <Card className="mb-4 border border-line bg-canvas-elevated">
            <Card.Header>
              <Card.Title>FX / fee / routing change requests</Card.Title>
            </Card.Header>
            <Card.Content>
              {requestsState && requestsState.status !== 'loading' ? (
                <DataStateView state={requestsState} />
              ) : requestsState?.status === 'loading' ? (
                <p className="text-sm text-fg-muted">Loading change requests…</p>
              ) : requests.length === 0 ? (
                <p className="text-sm text-fg-muted">No change requests for FX, fees or routing.</p>
              ) : (
                <>
                  <Table aria-label="Change requests">
                    <Table.Content>
                      <Table.Header>
                        <Table.Column isRowHeader>Request</Table.Column>
                        <Table.Column>Kind</Table.Column>
                        <Table.Column>Target</Table.Column>
                        <Table.Column>Proposed change</Table.Column>
                        <Table.Column>Reason</Table.Column>
                        <Table.Column>Status</Table.Column>
                        <Table.Column>Requested</Table.Column>
                      </Table.Header>
                      <Table.Body>
                        {requests.map((row) => (
                          <Table.Row key={row.id}>
                            <Table.Cell>
                              <span className="font-mono">{row.id}</span>
                            </Table.Cell>
                            <Table.Cell>{row.kind}</Table.Cell>
                            <Table.Cell>{row.targetId ?? '—'}</Table.Cell>
                            <Table.Cell>
                              <span className="font-mono text-xs">{JSON.stringify(row.proposedChange)}</span>
                            </Table.Cell>
                            <Table.Cell>{row.reason}</Table.Cell>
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
                    page={requestsPage}
                    onPageChange={(next) => setRequestsPageNumber(next)}
                    onPageSizeChange={() => setRequestsPageNumber(1)}
                  />
                </>
              )}
            </Card.Content>
          </Card>

          <Alert className="mb-4 max-w-2xl">
            <Alert.Indicator />
            <Alert.Content>
              <Alert.Title>Fee / FX disputes</Alert.Title>
              <Alert.Description>
                A dispute is a named record linked to a settlement and the
                quote or fee assessment that produced it — not a free-text
                note. There is no dispute endpoint in the contract yet, so
                raise a dispute as a change request of kind <span className="font-mono">fx</span> or{' '}
                <span className="font-mono">fee</span> against the quote or
                assessment ID, and find the settlement under{' '}
                <Link className="text-accent underline" to="/settlements">
                  Settlements
                </Link>
                .
              </Alert.Description>
            </Alert.Content>
          </Alert>
        </>
      ) : null}
    </>
  )
}
