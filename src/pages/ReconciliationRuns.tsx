import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Alert, Button, Input } from '@heroui/react'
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
  Drawer,
  LedgerDl,
  LedgerTable,
  Modal,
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
import { NameCell } from './wave3'
import { BreakdownDonut, ExportShareBar, useLatestRequest } from './waveC'
import { useSessionInstitutionId } from './wave5-plain'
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
  const [fetchOpen, setFetchOpen] = useState(false)
  const [selectedRun, setSelectedRun] = useState<ReconciliationRun | null>(null)

  const sessionInstitutionId = useSessionInstitutionId()
  const institutionId = searchParams.get('institutionId') ?? sessionInstitutionId ?? ''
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

  const latest = useLatestRequest()
  const load = useCallback(() => {
    const requestId = latest.begin()
    const started = Date.now()
    setLoading(true)
    Promise.allSettled([
      fetchReconciliationRuns(
        { institutionId: institutionId || undefined, status: status || undefined },
        { page: pageNumber, pageSize },
      ),
      fetchReconNetworkSummary(),
      fetchInstitutions().catch(() => [] as InstitutionSummary[]),
    ]).then(([runs, summaryResult, institutionResult]) => {
      if (!latest.isLatest(requestId)) return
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
  }, [institutionId, status, pageNumber, pageSize, latest])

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


  const hasData = loaded && items.length > 0

  return (
    <>
      <PageHeader
        title="Reconciliation runs"
        actions={<Link className="text-sm font-semibold text-accent-text underline" to="/reconciliation">Breaks</Link>}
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
          <BreakdownDonut title="Runs shown by status" rows={visible} labelOf={(r) => plainStatus(r.status)} centreLabel="shown" />
        </div>
      ) : null}

      <RoleGate action="mutate">
        <div className="mb-4">
          <Button variant="primary" size="sm" onPress={() => setFetchOpen(true)}>Fetch a rail report</Button>
        </div>
        {fetchOpen ? (
        <Modal open title="Fetch a rail report" eyebrow="Reconciliation" onClose={() => setFetchOpen(false)}>
<div className="flex flex-col gap-3">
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
          </div>
        </Modal>
        ) : null}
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
            selectedKey={institutionId || null}
            onSelectionChange={(key) => setParam('institutionId', key == null ? '' : String(key))}
          >
            <Select.Trigger><Select.Value /><Select.Indicator /></Select.Trigger>
            <Select.Popover>
              <ListBox>
                {institutionId && !institutions.some((i) => (i.institutionId ?? i.id) === institutionId) ? (
                  <ListBox.Item key={institutionId} id={institutionId}>{institutionName(institutionId)}</ListBox.Item>
                ) : null}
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
          <ExportShareBar filename="reconciliation-runs.csv" headers={['institution','type','status','ledger balance','outside balance','difference','started','reference']} rows={visible.map((r) => [institutionName(r.institutionId), r.type ?? '', r.status ?? '', r.ledgerBalance ?? '', r.externalBalance ?? '', r.variance ?? '', r.startedAt ?? '', r.runId ?? r.id])} />
          <p className="mb-2 text-sm text-fg-muted">Showing {visible.length} of {items.length} runs on this page.</p>
          <div >
            <LedgerTable label="Reconciliation runs">
                <thead>
                  <tr>
                    <th scope="col">Institution</th>
                  <th scope="col">Type</th>
                  <th scope="col">Status</th>
                  <th scope="col" className="num">Ledger balance</th>
                  <th scope="col" className="num">Outside balance</th>
                  <th scope="col" className="num">Difference</th>
                  <th scope="col">Started</th>
                  <th scope="col">Reference</th>
                  <th scope="col">Detail</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((row) => (
                    <tr key={row.id}>
                      <td>
                        <NameCell name={institutionName(row.institutionId)} code={row.institutionId} />
                      </td>
                      <td>{row.type ? plainStatus(row.type) : '—'}</td>
                      <td>{row.status ? <StatusBadge status={row.status}>{plainStatus(row.status)}</StatusBadge> : '—'}</td>
                      <td>{row.ledgerBalance === undefined ? 'unavailable' : row.ledgerBalance.toLocaleString()}</td>
                      <td>{row.externalBalance === undefined ? 'unavailable' : row.externalBalance.toLocaleString()}</td>
                      <td>
                        {row.variance === undefined ? 'unavailable' : row.variance === 0 ? 'None — matched' : row.variance.toLocaleString()}
                      </td>
                      <td>{formatLagosTime(row.startedAt) ?? '—'}</td>
                      <td><span className="font-mono text-xs">{row.runId ?? row.id}</span></td>
                      <td><Button variant="secondary" size="sm" onPress={() => setSelectedRun(row)}>Detail</Button></td>
                    </tr>
                  ))}
                </tbody>
            </LedgerTable>
          </div>
          <PaginationControls
            page={page}
            onPageChange={(next) => setPageNumber(next)}
            onPageSizeChange={(size) => { setPageSize(size); setPageNumber(1) }}
          />
        </>
      ) : null}
      {selectedRun ? (
        <Drawer open title={`${institutionName(selectedRun.institutionId)} — run`} eyebrow="Reconciliation run" onClose={() => setSelectedRun(null)}>
          <LedgerDl
            rows={[
              { term: 'Institution', value: institutionName(selectedRun.institutionId) },
              { term: 'Type', value: selectedRun.type ? plainStatus(selectedRun.type) : '—' },
              { term: 'Status', value: selectedRun.status ? <StatusBadge status={selectedRun.status}>{plainStatus(selectedRun.status)}</StatusBadge> : '—' },
              { term: 'Rail', value: selectedRun.rail ?? '—' },
              { term: 'Ledger balance (as returned)', value: selectedRun.ledgerBalance?.toLocaleString() ?? 'unavailable' },
              { term: 'Outside balance (as returned)', value: selectedRun.externalBalance?.toLocaleString() ?? 'unavailable' },
              { term: 'Difference (as returned)', value: selectedRun.variance === undefined ? 'unavailable' : selectedRun.variance === 0 ? 'None — matched' : selectedRun.variance.toLocaleString() },
              { term: 'Breaks found', value: selectedRun.breaksFound ?? '—' },
              { term: 'Breaks resolved', value: selectedRun.breaksResolved ?? '—' },
              { term: 'Started', value: formatLagosTime(selectedRun.startedAt) ?? '—' },
              { term: 'Completed', value: formatLagosTime(selectedRun.completedAt) ?? '—' },
              { term: 'Reference', value: <span className="font-mono text-xs">{selectedRun.runId ?? selectedRun.id}</span> },
            ]}
          />
          <p className="mt-3 text-sm text-fg-muted">
            Balances are shown exactly as returned; the run record states no currency, so no
            denomination is invented here.
          </p>
        </Drawer>
      ) : null}
    </>
  )
}
