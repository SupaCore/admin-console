import { useCallback, useEffect, useState } from 'react'
import { Button, Card, Input, Table } from '@heroui/react'
import {
  DataStateView,
  MetricsRow,
  MetricCard,
  PageHeader,
  PaginationControls,
  SkeletonTable,
  StatusBadge,
  stateForError,
  type DataState,
} from '../components/ui'
import RefreshBar from '../components/RefreshBar'
import {
  fetchRailReport,
  fetchReconNetworkSummary,
  fetchReconciliationRuns,
  newIdempotencyKey,
  startReconciliationRun,
  type PageInfo,
  type ReconciliationRun,
  type ReconNetworkSummary,
} from '../api'
import { formatLagosTime } from '../lib/money'

/**
 * A10 Reconciliation — runs & rail reports (`/reconciliation/runs`) — Phase A2.
 *
 * Calls E39 `GET /api/v1/admin/reconciliation/runs` (run history) and E36
 * `GET /api/v1/reconciliation/network/summary` (network summary, proxy,
 * EXISTS). Rail-report ingestion is E34 `POST /rail-report/fetch`: it
 * fetches a real rail report and compares it — the call sends only the
 * rail identifier, never caller-supplied balances (B-14). Starting a run
 * is E33 `POST /reconciliation/run` (reads Idempotency-Key).
 */
export default function ReconciliationRuns() {
  const [state, setState] = useState<DataState>({ status: 'loading' })
  const [items, setItems] = useState<ReconciliationRun[]>([])
  const [loaded, setLoaded] = useState(false)
  const [page, setPage] = useState<PageInfo>({ page: 1, pageSize: 25, totalItems: 0, totalPages: 0 })
  const [pageNumber, setPageNumber] = useState(1)
  const [pageSize, setPageSize] = useState(25)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [fetchMs, setFetchMs] = useState<number | null>(null)
  const [loading, setLoading] = useState(true)

  const [summary, setSummary] = useState<ReconNetworkSummary | null>(null)
  const [summaryState, setSummaryState] = useState<DataState | null>(null)

  const [runRail, setRunRail] = useState('')
  const [runState, setRunState] = useState<DataState | null>(null)
  const [runResult, setRunResult] = useState<string | null>(null)

  const [fetchRail, setFetchRail] = useState('')
  const [fetchState, setFetchState] = useState<DataState | null>(null)
  const [fetchResult, setFetchResult] = useState<string | null>(null)

  const load = useCallback(() => {
    const started = Date.now()
    setLoading(true)
    setState({ status: 'loading' })
    setLoaded(false)
    fetchReconciliationRuns({}, { page: pageNumber, pageSize })
      .then((result) => {
        setItems(result.items)
        setPage(result.page)
        setLoaded(true)
        setLoading(false)
        setLastUpdated(new Date())
        setFetchMs(Date.now() - started)
        if (result.items.length === 0) {
          setState({
            status: 'empty',
            title: 'No reconciliation runs yet',
            description:
              'No runs have been recorded. Start a run below, or fetch a rail report — a run that never happened shows this empty state, never a fabricated history.',
          })
        }
      })
      .catch((error: unknown) => {
        setLoading(false)
        setState(stateForError(error))
      })
  }, [pageNumber, pageSize])

  const loadSummary = useCallback(() => {
    setSummaryState({ status: 'loading' })
    fetchReconNetworkSummary()
      .then((result) => {
        setSummary(result)
        setSummaryState(null)
      })
      .catch((error: unknown) => {
        setSummaryState(stateForError(error))
      })
  }, [])

  useEffect(() => {
    load()
    loadSummary()
  }, [load, loadSummary])

  const submitStartRun = () => {
    setRunState({ status: 'loading' })
    startReconciliationRun({ rail: runRail || undefined }, { idempotencyKey: newIdempotencyKey() })
      .then(() => {
        setRunResult('Reconciliation run started.')
        setRunState(null)
        load()
      })
      .catch((error: unknown) => {
        setRunState(stateForError(error))
      })
  }

  const submitFetchReport = () => {
    if (!fetchRail.trim()) {
      setFetchState({ status: 'error', message: 'Name the rail whose report should be fetched.' })
      return
    }
    setFetchState({ status: 'loading' })
    fetchRailReport(fetchRail, { idempotencyKey: newIdempotencyKey() })
      .then(() => {
        setFetchResult(`Rail report fetched for ${fetchRail} and compared against the ledger.`)
        setFetchState(null)
        load()
      })
      .catch((error: unknown) => {
        setFetchState(stateForError(error))
      })
  }

  const hasData = loaded && items.length > 0

  return (
    <>
      <PageHeader
        title="Reconciliation — runs & rail reports"
        description="Run history, rail-report ingestion status, cross-institution runs, network summary. A rail report is fetched from the rail and compared by the backend — never from caller-supplied balances."
      />
      <RefreshBar lastUpdated={lastUpdated} fetchMs={fetchMs} loading={loading} onRefresh={load} />

      {summaryState ? (
        <DataStateView state={summaryState} />
      ) : summary ? (
        <MetricsRow className="mb-4">
          <MetricCard label="Open breaks" value={summary.openBreaks ?? 'unavailable'} />
          <MetricCard label="Resolved breaks" value={summary.resolvedBreaks ?? 'unavailable'} />
          <MetricCard label="Total runs" value={summary.totalRuns ?? 'unavailable'} />
          <MetricCard label="Last run" value={formatLagosTime(summary.lastRunAt) ?? 'unavailable'} />
        </MetricsRow>
      ) : (
        <p className="mb-4 text-sm text-fg-muted">Network summary unavailable.</p>
      )}

      <div className="mb-4 grid gap-4 md:grid-cols-2">
        <Card className="border border-line bg-canvas-elevated">
          <Card.Header>
            <Card.Title>Start a reconciliation run</Card.Title>
          </Card.Header>
          <Card.Content className="flex flex-col gap-3">
            <label className="flex flex-col gap-1 text-sm text-fg-muted">
              Rail (optional — blank runs all rails)
              <Input aria-label="Rail for run" value={runRail} onChange={(e) => setRunRail(e.target.value)} placeholder="e.g. circle" />
            </label>
            <div>
              <Button variant="primary" size="sm" onPress={submitStartRun}>Start run</Button>
            </div>
            {runState ? <DataStateView state={runState} /> : null}
            {runResult ? <p className="text-sm text-fg">{runResult}</p> : null}
          </Card.Content>
        </Card>
        <Card className="border border-line bg-canvas-elevated">
          <Card.Header>
            <Card.Title>Fetch a rail report</Card.Title>
          </Card.Header>
          <Card.Content className="flex flex-col gap-3">
            <label className="flex flex-col gap-1 text-sm text-fg-muted">
              Rail
              <Input aria-label="Rail for report fetch" value={fetchRail} onChange={(e) => setFetchRail(e.target.value)} placeholder="e.g. circle" />
            </label>
            <div>
              <Button variant="primary" size="sm" onPress={submitFetchReport}>Fetch rail report</Button>
            </div>
            {fetchState ? <DataStateView state={fetchState} /> : null}
            {fetchResult ? <p className="text-sm text-fg">{fetchResult}</p> : null}
            <p className="text-xs text-fg-muted">
              Only the rail identifier is sent. The backend fetches the real
              report and compares it — no caller-supplied balances are accepted.
            </p>
          </Card.Content>
        </Card>
      </div>

      {state.status === 'error' ||
      state.status === 'forbidden' ||
      state.status === 'not-found' ||
      state.status === 'unavailable' ||
      state.status === 'not-configured' ? (
        <DataStateView state={state} onRetry={load} />
      ) : !loaded && state.status === 'loading' ? (
        <SkeletonTable cols={8} />
      ) : !hasData ? (
        <DataStateView state={state} onRetry={load} />
      ) : null}

      {hasData ? (
        <>
          <div className="overflow-hidden rounded-[var(--radius-panel)] border border-line bg-canvas-elevated">
          <Table aria-label="Reconciliation runs">
            <Table.Content>
              <Table.Header>
                <Table.Column isRowHeader>Run</Table.Column>
                <Table.Column>Status</Table.Column>
                <Table.Column>Rail</Table.Column>
                <Table.Column>Batch</Table.Column>
                <Table.Column>Breaks found</Table.Column>
                <Table.Column>Breaks resolved</Table.Column>
                <Table.Column>Started</Table.Column>
                <Table.Column>Completed</Table.Column>
              </Table.Header>
              <Table.Body>
                {items.map((row) => (
                  <Table.Row key={row.id}>
                    <Table.Cell>
                      <span className="font-mono">{row.runId ?? row.id}</span>
                    </Table.Cell>
                    <Table.Cell>
                      {row.status ? <StatusBadge status={row.status} /> : '—'}
                    </Table.Cell>
                    <Table.Cell>{row.rail ?? '—'}</Table.Cell>
                    <Table.Cell>{row.batchId ?? '—'}</Table.Cell>
                    <Table.Cell>{row.breaksFound ?? 'unavailable'}</Table.Cell>
                    <Table.Cell>{row.breaksResolved ?? 'unavailable'}</Table.Cell>
                    <Table.Cell>{formatLagosTime(row.startedAt) ?? '—'}</Table.Cell>
                    <Table.Cell>{formatLagosTime(row.completedAt) ?? '—'}</Table.Cell>
                  </Table.Row>
                ))}
              </Table.Body>
            </Table.Content>
          </Table>
          </div>
          <PaginationControls
            page={page}
            onPageChange={(next) => setPageNumber(next)}
            onPageSizeChange={(size) => {
              setPageSize(size)
              setPageNumber(1)
            }}
          />
        </>
      ) : null}
    </>
  )
}
