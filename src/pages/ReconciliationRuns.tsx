import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Button, Input } from '@heroui/react'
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
  CopyableRef,
} from '../components/ui'
import RefreshBar from '../components/RefreshBar'
import { RoleGate } from '../auth/session-context'
import {
  fetchBreaks,
  fetchInstitutions,
  fetchRailReport,
  fetchReconciliationRuns,
  newIdempotencyKey,
  type InstitutionSummary,
  type PageInfo,
  type ReconciliationRun,
} from '../api'
import { formatLagosTime, minorDigitsFor } from '../lib/money'
import { NameCell } from './wave3'
import { BreakdownDonut, ExportShareBar, useLatestRequest } from './waveC'
import { useSessionInstitutionId } from './wave5-plain'
import { plainStatus, statusFilterOptions } from './wave3-helpers'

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
/** URL sentinel for the all-institutions scope (absent param = session institution). */
const ALL_INSTITUTIONS = 'all'

/**
 * Run balances are major-unit amounts as returned (a difference of 1
 * is the NGN 1.00 break). Format with the run's currency when the
 * record states one, else the scoped institution's break currency,
 * else say the currency was not reported — never invent one.
 */
const CURRENCY_NAMES: Record<string, string> = {
  NGN: 'Nigerian naira', USD: 'US dollar', EUR: 'Euro', GBP: 'British pound',
  GHS: 'Ghanaian cedi', KES: 'Kenyan shilling', ZAR: 'South African rand',
  AED: 'UAE dirham', TESTUSD: 'Test US dollar', TESTNGN: 'Test Nigerian naira',
}
export function currencyDisplayLabel(code?: string | null): string {
  const clean = code?.trim().toUpperCase()
  if (!clean || clean === 'XXX') return 'Currency not reported'
  return CURRENCY_NAMES[clean] ? `${CURRENCY_NAMES[clean]} (${clean})` : clean
}
export function formatRunBalance(value: number | undefined, currency: string | undefined): string {
  if (value === undefined || value === null || Number.isNaN(value)) return 'unavailable'
  if (!currency?.trim()) {
    return `${value.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (currency not reported)`
  }
  const digits = minorDigitsFor(currency)
  return `${currency.trim().toUpperCase()} ${value.toLocaleString('en-GB', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })}`
}

/**
 * Duplicate run rows (same reference) render and count once. Rows
 * with no reference at all are kept — collapsing them on an
 * undefined key would silently drop real runs.
 */
export function dedupeRuns(rows: ReconciliationRun[]): ReconciliationRun[] {
  const seen = new Set<string>()
  return rows.filter((row) => {
    const key = row.runId ?? row.id
    if (!key) return true
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

/**
 * Where a run's status, reported difference and balances disagree.
 * The KPI cards count by status; this note stops a "Matched" badge
 * sitting silently beside a non-zero difference (or vice versa).
 */
export function runContradiction(row: ReconciliationRun): string | null {
  const status = (row.status ?? '').trim().toLowerCase()
  const openBreaks =
    row.breaksFound != null ? Math.max(row.breaksFound - (row.breaksResolved ?? 0), 0) : null
  if (['matched', 'completed'].includes(status) && row.variance != null && row.variance !== 0) {
    return 'Status says matched, but a difference is reported — both shown as returned.'
  }
  if (['matched', 'completed'].includes(status) && openBreaks != null && openBreaks > 0) {
    return `Status says matched, but ${openBreaks} break(s) are still open — both shown as returned.`
  }
  if (['variance', 'failed'].includes(status) && row.variance === 0 && (openBreaks === null || openBreaks === 0)) {
    return 'Status says differences, but the reported difference is none — both shown as returned.'
  }
  if (
    row.variance != null && row.ledgerBalance != null && row.externalBalance != null &&
    Math.abs(Math.abs(row.variance) - Math.abs(row.ledgerBalance - row.externalBalance)) > 0.01
  ) {
    return 'Reported difference does not match ledger balance minus outside balance — all shown as returned.'
  }
  return null
}

export type RunGroup = 'matched' | 'differences' | 'other'

/**
 * The one grouping the cards, chart and rows all read: a run counts
 * as "with differences" when its status says so, its reported
 * difference is non-zero, or it still has open breaks — so the
 * "Runs with differences" card always agrees with the variance
 * rows under it. Matched is the converse with nothing open.
 */
export function runGroup(row: ReconciliationRun): RunGroup {
  const status = (row.status ?? '').trim().toLowerCase()
  const openBreaks =
    row.breaksFound != null ? Math.max(row.breaksFound - (row.breaksResolved ?? 0), 0) : null
  if (
    ['variance', 'failed'].includes(status) ||
    (row.variance != null && row.variance !== 0) ||
    (openBreaks != null && openBreaks > 0)
  ) {
    return 'differences'
  }
  if (['matched', 'completed'].includes(status)) return 'matched'
  return 'other'
}

export const RUN_GROUP_LABEL: Record<RunGroup, string> = {
  matched: 'Matched',
  differences: 'Runs with differences',
  other: 'Other runs',
}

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
  // Currency joined from the scoped institution's breaks, used only
  // when a run record states no currency of its own.
  const [breakCurrency, setBreakCurrency] = useState<string | undefined>(undefined)
  const [institutions, setInstitutions] = useState<InstitutionSummary[]>([])
  const [directorySettled, setDirectorySettled] = useState(false)
  const [search, setSearch] = useState('')
  const [fetchRail, setFetchRail] = useState('')
  const [fetchPending, setFetchPending] = useState(false)
  const [fetchState, setFetchState] = useState<DataState | null>(null)
  const [fetchResult, setFetchResult] = useState<string | null>(null)
  const [fetchOpen, setFetchOpen] = useState(false)
  const [selectedRun, setSelectedRun] = useState<ReconciliationRun | null>(null)

  const sessionInstitutionId = useSessionInstitutionId()
  const institutionParam = searchParams.get('institutionId')
  const isAllInstitutions = institutionParam === ALL_INSTITUTIONS || (!institutionParam && !sessionInstitutionId)
  const institutionId = isAllInstitutions ? '' : (institutionParam ?? sessionInstitutionId ?? '')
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
      if (found?.name?.trim()) return found.name.trim()
      return directorySettled ? 'Institution not reported' : 'Institution'
    },
    [institutions, directorySettled],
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
      // Break currency for the scoped institution (breaks require an
      // institution, so this join only runs in single-institution scope).
      institutionId
        ? fetchBreaks({ institutionId }, { page: 1, pageSize: 25 })
        : Promise.reject(new Error('all-institutions scope')),
      fetchInstitutions().catch(() => [] as InstitutionSummary[]),
    ]).then(([runs, breaksResult, institutionResult]) => {
      if (!latest.isLatest(requestId)) return
      setLoading(false)
      setLastUpdated(new Date())
      setFetchMs(Date.now() - started)
      if (institutionResult.status === 'fulfilled') setInstitutions(institutionResult.value)
      setDirectorySettled(true)
      setBreakCurrency(
        breaksResult.status === 'fulfilled'
          ? breaksResult.value.items.find((row) => row.currency?.trim())?.currency?.trim()
          : undefined,
      )
      if (runs.status === 'fulfilled') {
        setItems(dedupeRuns(runs.value.items))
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


  // Cards and chart count the same visible rows the table shows,
  // grouped by runGroup — never a backend summary over a different
  // set, so "Runs with differences" agrees with the variance rows.
  const matchedShown = visible.filter((row) => runGroup(row) === 'matched').length
  const varianceShown = visible.filter((row) => runGroup(row) === 'differences').length
  const otherShown = visible.length - matchedShown - varianceShown
  // Open differences is a break count only when every shown run
  // reports its break counts; with partial reporting, summing the
  // known rows would understate it, so fall back to the count of
  // shown runs with differences and say so in the hint.
  const breaksFullyReported =
    visible.length > 0 && visible.every((row) => row.breaksFound !== null && row.breaksFound !== undefined)
  const openDifferencesShown = breaksFullyReported
    ? visible.reduce(
        (total, row) => total + Math.max((row.breaksFound ?? 0) - (row.breaksResolved ?? 0), 0),
        0,
      )
    : varianceShown
  const currencyFor = (row: ReconciliationRun): string | undefined =>
    row.currency?.trim() ||
    (!isAllInstitutions && (!row.institutionId || row.institutionId === institutionId) ? breakCurrency : undefined)

  const hasData = loaded && items.length > 0

  return (
    <>
      <PageHeader
        title="Reconciliation runs"
        actions={<Link className="text-sm font-semibold text-accent-text underline" to="/reconciliation">Breaks</Link>}
      />
      <RefreshBar lastUpdated={lastUpdated} fetchMs={fetchMs} loading={loading} onRefresh={load} />

      {/* Cards, chart and table all read the same visible runs, so
          they can never disagree. */}
      <div className="mb-4 grid items-start gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <MetricsRow className="items-start">
            <MetricCard compact label="Runs shown" value={loaded ? visible.length : '—'} />
            <MetricCard compact label="Matched runs" value={loaded ? matchedShown : '—'} />
            <MetricCard compact label="Runs with differences" value={loaded ? varianceShown : '—'} />
            <MetricCard compact label="Open differences" value={loaded ? openDifferencesShown : '—'} />
          </MetricsRow>
          {loaded && otherShown > 0 ? (
            <p className="mt-2 text-sm text-fg-muted">Other runs: {otherShown}</p>
          ) : null}
        </div>
        {visible.length > 0 ? (
          <div className="min-w-0 [&_ul]:max-h-40 [&_ul]:overflow-y-auto">
            <BreakdownDonut title="Runs shown by status" rows={visible} labelOf={(r) => RUN_GROUP_LABEL[runGroup(r)]} centreLabel="shown" />
          </div>
        ) : null}
      </div>

      <RoleGate action="mutate">
        <div className="mb-4">
          <Button variant="primary" size="sm" onPress={() => setFetchOpen(true)}>Fetch a rail report</Button>
        </div>
        {fetchOpen ? (
        <Modal open title="Fetch a rail report" eyebrow="Reconciliation" onClose={() => setFetchOpen(false)}>
<div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-end gap-3">
              <label className="flex flex-col gap-1 text-sm text-fg-muted">
                Rail *
                <Input aria-label="Rail for report fetch" value={fetchRail} onChange={(e) => setFetchRail(e.target.value)} placeholder="e.g. stellar" />
              </label>
              <Button variant="primary" size="sm" isDisabled={fetchPending || !fetchRail.trim()} onPress={submitFetchReport}>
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
            {sessionInstitutionId ? 'Clear filters (back to your institution)' : 'Clear all filters'}
          </Button>
        }
      >
        <FilterField label="Search runs">
          <Input aria-label="Search runs" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Institution, type or reference" />
        </FilterField>
        <FilterField label="Institution">
          <Select
            aria-label="Institution filter"
            selectedKey={isAllInstitutions ? ALL_INSTITUTIONS : institutionId || null}
            onSelectionChange={(key) => setParam('institutionId', key == null ? ALL_INSTITUTIONS : String(key))}
          >
            <Select.Trigger>
              <Select.Value>{isAllInstitutions ? 'All institutions' : !institutionParam && institutionId === sessionInstitutionId ? `${institutionName(institutionId)} (your institution)` : institutionName(institutionId)}</Select.Value>
              <Select.Indicator />
            </Select.Trigger>
            <Select.Popover>
              <ListBox>
                <ListBox.Item key={ALL_INSTITUTIONS} id={ALL_INSTITUTIONS}>All institutions</ListBox.Item>
                {institutionId && !institutions.some((i) => (i.institutionId ?? i.id) === institutionId) ? (
                  <ListBox.Item key={institutionId} id={institutionId}>{institutionName(institutionId)}</ListBox.Item>
                ) : null}
                {institutions.map((inst) => {
                  const id = inst.institutionId ?? inst.id
                  return (
                    <ListBox.Item key={id} id={id}>{inst.name?.trim() || 'Institution not reported'}</ListBox.Item>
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
                {statusFilterOptions(STATUS_OPTIONS).map(({ value: s, label }) => (
                  <ListBox.Item key={s} id={s}>{label}</ListBox.Item>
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

      {hasData && visible.length === 0 ? (
        <div className="mb-4 flex flex-col items-start gap-3" role="status">
          <p className="text-sm text-fg">No runs on this page match “{search.trim()}”.</p>
          <p className="text-sm text-fg-muted">Search covers the runs on this page only.</p>
          <Button variant="primary" size="sm" onPress={() => setSearch('')}>Clear search</Button>
        </div>
      ) : null}
      {hasData && visible.length > 0 ? (
        <>
          <ExportShareBar filename="reconciliation-runs.csv" headers={['institution','type','status','currency','ledger balance','outside balance','difference','started','reference']} rows={visible.map((r) => [institutionName(r.institutionId), r.type ?? '', r.status ?? '', currencyFor(r) ?? '', r.ledgerBalance ?? '', r.externalBalance ?? '', r.variance ?? '', r.startedAt ?? '', r.runId ?? r.id])} />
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
                        <NameCell name={institutionName(row.institutionId)} />
                      </td>
                      <td>{row.type ? plainStatus(row.type) : '—'}</td>
                      <td>
                        {row.status ? <StatusBadge status={row.status}>{plainStatus(row.status)}</StatusBadge> : '—'}
                        {runContradiction(row) ? <span className="block text-xs text-fg-muted">{runContradiction(row)}</span> : null}
                      </td>
                      <td>{formatRunBalance(row.ledgerBalance, currencyFor(row))}</td>
                      <td>{formatRunBalance(row.externalBalance, currencyFor(row))}</td>
                      <td>
                        {row.variance === undefined ? 'unavailable' : row.variance === 0 ? 'None — matched' : formatRunBalance(row.variance, currencyFor(row))}
                      </td>
                      <td>{formatLagosTime(row.startedAt) ?? '—'}</td>
                      <td><CopyableRef id={row.runId ?? row.id} label="run reference" /></td>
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
              { term: 'Rail', value: selectedRun.rail ? plainStatus(selectedRun.rail) : 'Not reported' },
              { term: 'Batch', value: selectedRun.batchId ? `Ref ${selectedRun.batchId.length > 12 ? `${selectedRun.batchId.slice(0, 8)}…` : selectedRun.batchId}` : 'Not reported' },
              {
                term: 'Currency',
                value: currencyFor(selectedRun)
                  ? `${currencyDisplayLabel(currencyFor(selectedRun))}${selectedRun.currency?.trim() ? ' (run record)' : " (from this institution's reconciliation breaks; the run record states none)"}`
                  : 'Not reported',
              },
              { term: 'Ledger balance', value: formatRunBalance(selectedRun.ledgerBalance, currencyFor(selectedRun)) },
              { term: 'Outside balance', value: formatRunBalance(selectedRun.externalBalance, currencyFor(selectedRun)) },
              { term: 'Difference', value: selectedRun.variance === undefined ? 'unavailable' : selectedRun.variance === 0 ? 'None — matched' : formatRunBalance(selectedRun.variance, currencyFor(selectedRun)) },
              { term: 'Breaks found', value: selectedRun.breaksFound ?? '—' },
              { term: 'Breaks resolved', value: selectedRun.breaksResolved ?? '—' },
              { term: 'Started', value: formatLagosTime(selectedRun.startedAt) ?? '—' },
              { term: 'Completed', value: formatLagosTime(selectedRun.completedAt) ?? '—' },
              ...(runContradiction(selectedRun)
                ? [{ term: 'Check', value: runContradiction(selectedRun) as string }]
                : []),
              { term: 'Reference', value: <span className="font-mono text-xs">{(selectedRun.runId ?? selectedRun.id).length > 12 ? `${(selectedRun.runId ?? selectedRun.id).slice(0, 8)}…` : (selectedRun.runId ?? selectedRun.id)}</span> },
            ]}
          />
        </Drawer>
      ) : null}
    </>
  )
}
