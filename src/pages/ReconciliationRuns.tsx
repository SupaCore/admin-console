import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Alert, Button, Card, Input, Table } from '@heroui/react'
import { ListBox, Select } from '../components/ui/Select'
import {
  DataStateView,
  FilterBar,
  FilterField,
  MetricCard,
  MetricsRow,
  PageHeader,
  PaginationControls,
  SkeletonTable,
  StatusBadge,
  stateForError,
  type DataState,
} from '../components/ui'
import RefreshBar from '../components/RefreshBar'
import { RoleGate } from '../auth/session-context'
import {
  fetchInstitutions,
  fetchRailReport,
  fetchReconNetworkSummary,
  fetchReconciliationRuns,
  newIdempotencyKey,
  type InstitutionSummary,
  type PageInfo,
  type ReconciliationRun,
  type ReconNetworkSummary,
} from '../api'
import { formatLagosTime } from '../lib/money'
import { CountsChart, NameCell } from './wave3'
import { plainStatus } from './wave3-helpers'

/**
 * Reconciliation runs — Wave 3 fix for the hung page.
 * Root causes fixed: the summary fields the page read did not exist
 * (real engine shape now), the "start run" form sent a rail where the
 * backend requires an institution and caller-supplied balances (removed
 * — balances are never typed in), and a failed summary left a spinner.
 * Runs list through the BFF with institution/status filters; rail
 * reports are fetched from the rail itself.
 */
const STATUS_OPTIONS = ['', 'matched', 'variance', 'pending', 'failed', 'completed']

export default function ReconciliationRuns() {
  const [searchParams, setSearchParams] = useSearchParams()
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
  const [summaryError, setSummaryError] = useState<string | null>(null)
  const [institutions, setInstitutions] = useState<InstitutionSummary[]>([])
  const [search, setSearch] = useState('')
  const [fetchRail, setFetchRail] = useState('')
  const [fetchPending, setFetchPending] = useState(false)
  const [fetchState, setFetchState] = useState<DataState | null>(null)
  const [fetchResult, setFetchResult] = useState<string | null>(null)

  const institutionId = searchParams.get('institutionId') ?? ''
  const status = searchParams.get('status') ?? ''
  const setParam = (key: string, value: string) => {
    const next = new URLSearchParams(searchParams)
    if (value) next.set(key, value)
    else next.delete(key)
    setSearchParams(next)
    setPageNumber(1)
  }

  const institutionName = useCallback(
    (id?: string) => {
      if (!id) return '—'
      const found = institutions.find((i) => (i.institutionId ?? i.id) === id)
      return found?.name ?? id
    },
    [institutions],
  )

  const load = useCallback(() => {
    const started = Date.now()
    setLoading(true)
    setState({ status: 'loading' })
    setLoaded(false)
    Promise.allSettled([
      fetchReconciliationRuns(
        { institutionId: institutionId || undefined, status: status || undefined },
        { page: pageNumber, pageSize },
      ),
      fetchReconNetworkSummary(),
      fetchInstitutions().catch(() => [] as InstitutionSummary[]),
    ]).then(([runs, summaryResult, institutionResult]) => {
      setLoading(false)
      setLastUpdated(new Date())
      setFetchMs(Date.now() - started)
      if (institutionResult.status === 'fulfilled') setInstitutions(institutionResult.value)
      if (summaryResult.status === 'fulfilled') {
        setSummary(summaryResult.value)
        setSummaryError(null)
      } else {
        setSummary(null)
        setSummaryError('Network summary is unavailable right now. The run list below is unaffected.')
      }
      if (runs.status === 'fulfilled') {
        setItems(runs.value.items)
        setPage(runs.value.page)
        setLoaded(true)
        setState(
          runs.value.items.length === 0
            ? {
                status: 'empty',
                title: 'No reconciliation runs match',
                description:
                  'No runs have been recorded for these filters. A run that never happened shows this — never a made-up history.',
              }
            : { status: 'empty', title: '', description: '' },
        )
      } else {
        setItems([])
        setLoaded(false)
        setState(stateForError(runs.reason))
      }
    })
  }, [institutionId, status, pageNumber, pageSize])

  useEffect(() => {
    load()
  }, [load])

  const submitFetchReport = () => {
    if (!fetchRail.trim()) {
      setFetchState({ status: 'error', message: 'Name the rail whose report should be fetched.' })
      return
    }
    setFetchPending(true)
    setFetchState(null)
    setFetchResult(null)
    fetchRailReport(fetchRail.trim(), { idempotencyKey: newIdempotencyKey() })
      .then(() => {
        setFetchResult(`Report fetched from ${fetchRail.trim()} and compared against the ledger. Any differences appear as breaks.`)
        load()
      })
      .catch((error: unknown) => setFetchState(stateForError(error)))
      .finally(() => setFetchPending(false))
  }

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return items
    return items.filter((row) =>
      [row.runId ?? row.id, institutionName(row.institutionId), row.institutionId, row.type, row.status]
        .filter(Boolean).join(' ').toLowerCase().includes(q),
    )
  }, [items, search, institutionName])

  const statusCounts = useMemo(() => {
    const counts: Record<string, number> = {}
    for (const row of items) {
      const key = plainStatus(row.status)
      counts[key] = (counts[key] ?? 0) + 1
    }
    return counts
  }, [items])

  const hasData = loaded && items.length > 0

  return (
    <>
      <PageHeader
        title="Reconciliation runs"
        description="Checks that our ledger matches the outside world: run history, differences found, and rail reports fetched from the rail itself — never from typed-in balances."
      />
      <RefreshBar lastUpdated={lastUpdated} fetchMs={fetchMs} loading={loading} onRefresh={load} />

      {summaryError ? (
        <Alert className="mb-4 max-w-2xl">
          <Alert.Indicator />
          <Alert.Content>
            <Alert.Title>Summary unavailable</Alert.Title>
            <Alert.Description>{summaryError}</Alert.Description>
          </Alert.Content>
        </Alert>
      ) : summary ? (
        <div className="mb-4 grid gap-4 lg:grid-cols-3">
          <MetricsRow className="lg:col-span-2">
            <MetricCard label="Open differences" value={summary.openVariances ?? 'unavailable'} />
            <MetricCard label="Cross-institution runs" value={summary.totalCrossRuns ?? 'unavailable'} />
            <MetricCard label="Matched runs" value={summary.matchedRuns ?? 'unavailable'} />
            <MetricCard label="Runs with differences" value={summary.varianceRuns ?? 'unavailable'} />
          </MetricsRow>
          <CountsChart title="Runs on this page by status" counts={hasData ? statusCounts : null} />
        </div>
      ) : null}

      <RoleGate action="mutate">
        <Card className="mb-4 border border-line bg-canvas-elevated">
          <Card.Header><Card.Title>Fetch a rail report</Card.Title></Card.Header>
          <Card.Content className="flex flex-col gap-3">
            <p className="text-sm text-fg-muted">
              The backend fetches the real report from the rail and compares it. Only the rail
              name is sent — no balances are typed in here.
            </p>
            <div className="flex flex-wrap items-end gap-3">
              <label className="flex flex-col gap-1 text-sm text-fg-muted">
                Rail
                <Input aria-label="Rail for report fetch" value={fetchRail} onChange={(e) => setFetchRail(e.target.value)} placeholder="e.g. stellar" />
              </label>
              <Button variant="primary" size="sm" isDisabled={fetchPending} onPress={submitFetchReport}>
                {fetchPending ? 'Fetching…' : 'Fetch rail report'}
              </Button>
            </div>
            {fetchState ? <DataStateView state={fetchState} /> : null}
            {fetchResult ? <p className="text-sm text-fg">{fetchResult}</p> : null}
          </Card.Content>
        </Card>
      </RoleGate>

      <FilterBar
        actions={
          <Button variant="secondary" size="sm" onPress={() => { setSearch(''); setSearchParams(new URLSearchParams()); setPageNumber(1) }}>
            Clear all filters
          </Button>
        }
      >
        <FilterField label="Search runs">
          <Input aria-label="Search runs" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Institution, type or reference" />
        </FilterField>
        <FilterField label="Institution">
          <Select
            aria-label="Institution filter"
            selectedKey={institutionId}
            onSelectionChange={(key) => setParam('institutionId', key == null ? '' : String(key))}
          >
            <Select.Trigger><Select.Value /><Select.Indicator /></Select.Trigger>
            <Select.Popover>
              <ListBox>
                <ListBox.Item key="" id="">All institutions</ListBox.Item>
                {institutions.map((inst) => {
                  const id = inst.institutionId ?? inst.id
                  return (
                    <ListBox.Item key={id} id={id}>{inst.name ?? id}</ListBox.Item>
                  )
                })}
              </ListBox>
            </Select.Popover>
          </Select>
        </FilterField>
        <FilterField label="Status">
          <Select aria-label="Status filter" selectedKey={status} onSelectionChange={(key) => setParam('status', key == null ? '' : String(key))}>
            <Select.Trigger><Select.Value /><Select.Indicator /></Select.Trigger>
            <Select.Popover>
              <ListBox>
                {STATUS_OPTIONS.map((s) => (
                  <ListBox.Item key={s} id={s}>{s === '' ? 'All statuses' : plainStatus(s)}</ListBox.Item>
                ))}
              </ListBox>
            </Select.Popover>
          </Select>
        </FilterField>
      </FilterBar>

      {state.status === 'error' || state.status === 'forbidden' || state.status === 'not-found' ||
      state.status === 'unavailable' || state.status === 'not-configured' ? (
        <DataStateView state={state} onRetry={load} />
      ) : loading && !loaded ? (
        <SkeletonTable cols={7} />
      ) : !hasData && state.status === 'empty' && state.title ? (
        <DataStateView state={state} onRetry={load} />
      ) : null}

      {hasData ? (
        <>
          <p className="mb-2 text-sm text-fg-muted">Showing {visible.length} of {items.length} runs on this page.</p>
          <div className="overflow-hidden rounded-[var(--radius-panel)] border border-line bg-canvas-elevated">
            <Table aria-label="Reconciliation runs">
              <Table.Content>
                <Table.Header>
                  <Table.Column isRowHeader>Institution</Table.Column>
                  <Table.Column>Type</Table.Column>
                  <Table.Column>Status</Table.Column>
                  <Table.Column>Ledger balance</Table.Column>
                  <Table.Column>Outside balance</Table.Column>
                  <Table.Column>Difference</Table.Column>
                  <Table.Column>Started</Table.Column>
                  <Table.Column>Reference</Table.Column>
                </Table.Header>
                <Table.Body>
                  {visible.map((row) => (
                    <Table.Row key={row.id}>
                      <Table.Cell>
                        <NameCell name={institutionName(row.institutionId)} code={row.institutionId} />
                      </Table.Cell>
                      <Table.Cell>{row.type ? plainStatus(row.type) : '—'}</Table.Cell>
                      <Table.Cell>{row.status ? <StatusBadge status={row.status}>{plainStatus(row.status)}</StatusBadge> : '—'}</Table.Cell>
                      <Table.Cell>{row.ledgerBalance === undefined ? 'unavailable' : row.ledgerBalance.toLocaleString()}</Table.Cell>
                      <Table.Cell>{row.externalBalance === undefined ? 'unavailable' : row.externalBalance.toLocaleString()}</Table.Cell>
                      <Table.Cell>
                        {row.variance === undefined ? 'unavailable' : row.variance === 0 ? 'None — matched' : row.variance.toLocaleString()}
                      </Table.Cell>
                      <Table.Cell>{formatLagosTime(row.startedAt) ?? '—'}</Table.Cell>
                      <Table.Cell><span className="font-mono text-xs">{row.runId ?? row.id}</span></Table.Cell>
                    </Table.Row>
                  ))}
                </Table.Body>
              </Table.Content>
            </Table>
          </div>
          <PaginationControls
            page={page}
            onPageChange={(next) => setPageNumber(next)}
            onPageSizeChange={(size) => { setPageSize(size); setPageNumber(1) }}
          />
        </>
      ) : null}
    </>
  )
}
