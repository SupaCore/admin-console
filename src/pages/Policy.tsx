import { useCallback, useEffect, useState } from 'react'
import { Card, Table } from '@heroui/react'
import {
  DataStateView,
  Money,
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
  fetchPolicy,
  fetchRiskLimits,
  type ChangeRequest,
  type PageInfo,
  type PolicyRule,
  type RiskLimit,
} from '../api'
import { formatLagosTime } from '../lib/money'
import ChangeRequestForm from './ChangeRequestForm'

/**
 * A14 Policy & limits (`/policy`) — Phase A3.
 *
 * Read-only: E60 policy rules + amount/currency/per-institution limits
 * (with effective version/date) and E61 risk limits. Changes are
 * request-change only (E57–E59, D-09): the form submits a change request
 * with reason + effective date; the request is listed with its status
 * (pending/approved/rejected); the change itself is applied by the
 * owning service after approval in Phase A4. Admin never silently edits
 * a live rule from the browser.
 */
export default function Policy() {
  const [state, setState] = useState<DataState>({ status: 'loading' })
  const [rules, setRules] = useState<PolicyRule[]>([])
  const [limits, setLimits] = useState<RiskLimit[]>([])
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
    Promise.all([fetchPolicy(), fetchRiskLimits()])
      .then(([policyRows, limitRows]) => {
        setRules(policyRows)
        setLimits(limitRows)
        setLoaded(true)
        setLoading(false)
        setLastUpdated(new Date())
        setFetchMs(Date.now() - started)
        if (policyRows.length === 0 && limitRows.length === 0) {
          setState({
            status: 'empty',
            title: 'No policy or limit data yet',
            description:
              'No policy rules or risk limits were returned. An empty page means no policy data is available — it is not an absence of limits.',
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
        setRequests(result.items.filter((r) => r.kind === 'policy' || r.kind === 'limit'))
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
        title="Policy & limits"
        description="Policy rules, amount/currency limits, per-institution limits, risk limits — read, with effective version/date. Changes are request-change only."
      />
      <RefreshBar lastUpdated={lastUpdated} fetchMs={fetchMs} loading={loading} onRefresh={load} />

      {state.status === 'error' ||
      state.status === 'forbidden' ||
      state.status === 'not-found' ||
      state.status === 'unavailable' ||
      state.status === 'not-configured' ? (
        <DataStateView state={state} onRetry={load} />
      ) : !loaded && state.status === 'loading' ? (
        <SkeletonMetrics count={2} />
      ) : state.status === 'empty' && !hasData ? (
        <DataStateView state={state} onRetry={load} />
      ) : null}

      {hasData ? (
        <>
          <Card className="mb-4 border border-line bg-canvas-elevated">
            <Card.Header>
              <Card.Title>Policy rules</Card.Title>
            </Card.Header>
            <Card.Content>
              {rules.length === 0 ? (
                <p className="text-sm text-fg-muted">No policy rules returned.</p>
              ) : (
                <Table aria-label="Policy rules">
                  <Table.Content>
                    <Table.Header>
                      <Table.Column isRowHeader>Rule</Table.Column>
                      <Table.Column>Name</Table.Column>
                      <Table.Column>Description</Table.Column>
                      <Table.Column>Version</Table.Column>
                      <Table.Column>Effective from</Table.Column>
                    </Table.Header>
                    <Table.Body>
                      {rules.map((row) => (
                        <Table.Row key={row.policyId ?? row.ruleId ?? row.name}>
                          <Table.Cell>
                            <span className="font-mono">{row.policyId ?? row.ruleId ?? '—'}</span>
                          </Table.Cell>
                          <Table.Cell>{row.name}</Table.Cell>
                          <Table.Cell>{row.description ?? '—'}</Table.Cell>
                          <Table.Cell>{row.version ?? '—'}</Table.Cell>
                          <Table.Cell>{formatLagosTime(row.effectiveFrom ?? row.effectiveAt) ?? '—'}</Table.Cell>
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
              <Card.Title>Amount / currency / per-institution limits</Card.Title>
            </Card.Header>
            <Card.Content>
              {rules.flatMap((r) => r.limits ?? []).length === 0 && limits.length === 0 ? (
                <p className="text-sm text-fg-muted">
                  No limits returned. Limits are configurable by institution,
                  currency, asset, corridor, transaction type and risk
                  classification (D-13) — there is no universal hard-coded
                  threshold.
                </p>
              ) : (
                <Table aria-label="Policy limits">
                  <Table.Content>
                    <Table.Header>
                      <Table.Column isRowHeader>Scope</Table.Column>
                      <Table.Column>Institution</Table.Column>
                      <Table.Column>Currency</Table.Column>
                      <Table.Column>Max amount</Table.Column>
                      <Table.Column>Min amount</Table.Column>
                    </Table.Header>
                    <Table.Body>
                      {rules.flatMap((r) => (r.limits ?? []).map((limit, index) => (
                        <Table.Row key={`${r.policyId ?? r.ruleId ?? r.name}-limit-${index}`}>
                          <Table.Cell>{limit.scope ?? limit.corridor ?? limit.transactionType ?? '—'}</Table.Cell>
                          <Table.Cell>{limit.institutionId ?? '—'}</Table.Cell>
                          <Table.Cell>{limit.currency ?? '—'}</Table.Cell>
                          <Table.Cell>
                            {limit.maxAmountMinor === null || limit.maxAmountMinor === undefined ? (
                              <span className="text-fg-muted">unavailable</span>
                            ) : (
                              <Money amountMinor={limit.maxAmountMinor} currency={limit.currency ?? 'NGN'} />
                            )}
                          </Table.Cell>
                          <Table.Cell>
                            {limit.minAmountMinor === null || limit.minAmountMinor === undefined ? (
                              <span className="text-fg-muted">unavailable</span>
                            ) : (
                              <Money amountMinor={limit.minAmountMinor} currency={limit.currency ?? 'NGN'} />
                            )}
                          </Table.Cell>
                        </Table.Row>
                      )))}
                      {limits.map((row, index) => (
                        <Table.Row key={row.limitId ?? `risk-limit-${index}`}>
                          <Table.Cell>risk limit</Table.Cell>
                          <Table.Cell>{row.institutionId ?? '—'}</Table.Cell>
                          <Table.Cell>{row.currency ?? '—'}</Table.Cell>
                          <Table.Cell>
                            {row.maxAmountMinor === null || row.maxAmountMinor === undefined ? (
                              <span className="text-fg-muted">unavailable</span>
                            ) : (
                              <Money amountMinor={row.maxAmountMinor} currency={row.currency ?? 'NGN'} />
                            )}
                          </Table.Cell>
                          <Table.Cell>—</Table.Cell>
                        </Table.Row>
                      ))}
                    </Table.Body>
                  </Table.Content>
                </Table>
              )}
            </Card.Content>
          </Card>

          <ChangeRequestForm kinds={['policy', 'limit']} defaultKind="policy" onSubmitted={loadRequests} />

          <Card className="mb-4 border border-line bg-canvas-elevated">
            <Card.Header>
              <Card.Title>Policy / limit change requests</Card.Title>
            </Card.Header>
            <Card.Content>
              {requestsState && requestsState.status !== 'loading' ? (
                <DataStateView state={requestsState} />
              ) : requestsState?.status === 'loading' ? (
                <p className="text-sm text-fg-muted">Loading change requests…</p>
              ) : requests.length === 0 ? (
                <p className="text-sm text-fg-muted">No change requests for policy or limits.</p>
              ) : (
                <>
                  <Table aria-label="Policy change requests">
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
        </>
      ) : null}
    </>
  )
}
