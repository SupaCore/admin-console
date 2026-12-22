import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Alert, Button, Input } from '@heroui/react'
import { ListBox, Select } from '../components/ui/Select'
import {
  DataStateView,
  FilterBar,
  FilterField,
  Money,
  PageHeader,
  PaginationControls,
  SkeletonTable,
  StatusBadge,
  stateForError,
  type DataState,
  Drawer,
  LedgerTable,
  MetricCard,
  MetricsRow,
  CopyableRef,
} from '../components/ui'
import { RoleGate } from '../auth/session-context'
import RefreshBar from '../components/RefreshBar'
import {
  fetchBreakDetail,
  fetchBreaks,
  fetchOverview,
  newIdempotencyKey,
  resolveBreak,
  type ListSummary,
  type PageInfo,
  type ReconciliationBreak,
  type ReconciliationBreakDetail,
} from '../api'
import { BreakdownDonut, CountsDonut, ExportShareBar, useLatestRequest } from './waveC'
import { groupCount, isOpenBreak, scopedCount, summaryCount } from '../lib/summaryCounts'
import { useInstitutionNames, useInstitutionOptions, useSessionInstitutionId } from './wave5-plain'

/**
 * A9 Reconciliation — breaks (`/reconciliation`) — Phase A2.
 *
 * Calls E29 `GET /api/v1/admin/reconciliation/breaks` (filters: status,
 * rail, batch, settlement) and E31 for one break. The detail shows both
 * sides being compared (rail report vs ledger/settlement) — not a
 * caller-supplied diff. Resolve (E30) is a confirm-gated action with a
 * resolution + note; it writes an audit record.
 */
const STATUS_OPTIONS = ['', 'open', 'explained', 'resolved']

function SideTable({ title, side }: { title: string; side: Record<string, unknown> | null | undefined }) {
  if (!side) return <p className="text-sm text-fg-muted">{title}: unavailable</p>
  const entries = Object.entries(side)
  return (
    <div>
      <h3 className="mb-2 text-sm font-semibold">{title}</h3>
      {entries.length === 0 ? (
        <p className="text-sm text-fg-muted">No fields returned.</p>
      ) : (
        <LedgerTable label={title}>
            <thead>
              <tr>
                <th scope="col">Field</th>
              <th scope="col">Value</th>
              </tr>
            </thead>
            <tbody>
              {entries.map(([key, value]) => (
                <tr key={key}>
                  <td>{key}</td>
                  <td>
                    {typeof value === 'number' && key.toLowerCase().includes('minor') ? (
                      typeof side.currency === 'string' && side.currency.trim() ? (
                        <Money amountMinor={value} currency={side.currency} />
                      ) : (
                        <span className="font-mono text-xs">{value.toLocaleString()} minor units (currency not reported)</span>
                      )
                    ) : (
                      <span className="font-mono text-xs">{String(value ?? '—')}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
        </LedgerTable>
      )}
    </div>
  )
}

export default function Reconciliation() {
  const [searchParams, setSearchParams] = useSearchParams()
  const [state, setState] = useState<DataState>({ status: 'loading' })
  const [items, setItems] = useState<ReconciliationBreak[]>([])
  const [listSummary, setListSummary] = useState<ListSummary | undefined>(undefined)
  const [loaded, setLoaded] = useState(false)
  const [page, setPage] = useState<PageInfo>({ page: 1, pageSize: 25, totalItems: 0, totalPages: 0 })
  const [pageNumber, setPageNumber] = useState(1)
  const [pageSize, setPageSize] = useState(25)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [fetchMs, setFetchMs] = useState<number | null>(null)
  const [loading, setLoading] = useState(true)

  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [detail, setDetail] = useState<ReconciliationBreakDetail | null>(null)
  const [detailState, setDetailState] = useState<DataState | null>(null)
  const [resolveNote, setResolveNote] = useState('')
  const [resolveResolution, setResolveResolution] = useState('explained')
  const [resolveState, setResolveState] = useState<DataState | null>(null)
  const [resolveResult, setResolveResult] = useState<string | null>(null)

  // Overview open-break count covers ALL institutions; this page is
  // scoped to one. Joining it here makes the two scopes explicit
  // instead of looking like a contradiction.
  const [overviewOpenBreaks, setOverviewOpenBreaks] = useState<number | null>(null)

  const sessionInstitutionId = useSessionInstitutionId()
  const institutionOptions = useInstitutionOptions()
  const institutionName = useInstitutionNames()
  const institutionId = searchParams.get('institutionId') ?? sessionInstitutionId ?? ''
  const filters = useMemo(
    () => ({
      institutionId: institutionId || undefined,
      status: searchParams.get('status') ?? undefined,
      rail: searchParams.get('rail') ?? undefined,
      batchId: searchParams.get('batchId') ?? undefined,
      settlementId: searchParams.get('settlementId') ?? undefined,
    }),
    [searchParams, institutionId],
  )
  const setFilter = useCallback(
    (key: string, value: string) => {
      const next = new URLSearchParams(searchParams)
      if (value) next.set(key, value)
      else next.delete(key)
      setSearchParams(next)
    },
    [searchParams, setSearchParams],
  )

  const latest = useLatestRequest()
  const load = useCallback(() => {
    const requestId = latest.begin()
    const started = Date.now()
    fetchOverview()
      .then((overview) => {
        if (latest.isLatest(requestId)) setOverviewOpenBreaks(overview.openBreaks?.count ?? null)
      })
      .catch(() => {
        if (latest.isLatest(requestId)) setOverviewOpenBreaks(null)
      })
    if (!institutionId) {
      // institutionId is required live — never call without it.
      setLoading(false)
      setLoaded(false)
      setItems([])
      setState({ status: 'empty', title: 'Choose an institution', description: 'Reconciliation breaks are per institution. Pick one above to see its breaks.' })
      return
    }
    setLoading(true)
    fetchBreaks(filters, { page: pageNumber, pageSize })
      .then((result) => {
        if (!latest.isLatest(requestId)) return
        setItems(result.items)
        setPage(result.page)
        setListSummary(result.meta?.summary)
        setLoaded(true)
        setLoading(false)
        setLastUpdated(new Date())
        setFetchMs(Date.now() - started)
        if (result.items.length === 0) {
          setState({
            status: 'empty',
            title: 'No reconciliation breaks match',
            description:
              'No breaks match these filters. An empty list means nothing is currently unreconciled under these filters — it is not a claim that all money reconciles.',
          })
        }
      })
      .catch((error: unknown) => {
        if (!latest.isLatest(requestId)) return
        setLoading(false)
        setState(stateForError(error))
      })
  }, [filters, pageNumber, pageSize, latest, institutionId])

  useEffect(() => {
    load()
  }, [load])

  const openDetail = (breakId: string) => {
    setSelectedId(breakId)
    setDetail(null)
    setResolveResult(null)
    setResolveState(null)
    setDetailState({ status: 'loading' })
    fetchBreakDetail(breakId)
      .then((result) => {
        setDetail(result)
        setDetailState(null)
      })
      .catch((error: unknown) => {
        setDetailState(stateForError(error))
      })
  }

  const submitResolve = () => {
    if (!selectedId) return
    if (!resolveResolution.trim()) {
      setResolveState({ status: 'error', message: 'A resolution is required. The resolution and note are written to the audit trail.' })
      return
    }
    setResolveState({ status: 'loading' })
    resolveBreak(
      selectedId,
      { resolution: resolveResolution, note: resolveNote || undefined },
      { idempotencyKey: newIdempotencyKey() },
    )
      .then(() => {
        setResolveResult(`Break ${selectedId} resolved as “${resolveResolution}”.`)
        setResolveState(null)
        load()
      })
      .catch((error: unknown) => {
        setResolveState(stateForError(error))
      })
  }

  const [search, setSearch] = useState('')
  const visibleItems = items.filter((row) => !search.trim() || [row.breakId, row.settlementId, row.railReference, row.batchId, row.status, row.currency].filter(Boolean).join(' ').toLowerCase().includes(search.trim().toLowerCase()))
  const hasData = loaded && items.length > 0
  const scopeName = institutionId
    ? (institutionOptions.find((option) => option.id === institutionId)?.label ?? institutionName(institutionId))
    : null
  const isSessionScope = Boolean(institutionId) && institutionId === sessionInstitutionId
  const countOnPage = (status: string) =>
    items.filter((row) => (row.status ?? '').toLowerCase() === status).length
  // Full-set status counts from meta.summary (this institution,
  // current status filter, all pages); page count only as fallback.
  // Open = summary.open (not resolved — explained breaks still
  // count); the page fallback uses the same definition.
  const openCount = scopedCount(
    summaryCount(listSummary, 'open'),
    items.filter((row) => isOpenBreak(row.status)).length,
  )
  const resolvedCount = scopedCount(
    groupCount(listSummary?.byStatus, 'resolved'),
    countOnPage('resolved'),
  )

  return (
    <>
      <PageHeader
        title="Reconciliation — breaks"
        actions={<Link className="text-sm font-semibold text-accent-text underline" to="/reconciliation/runs">Runs</Link>}
      />
      <RefreshBar lastUpdated={lastUpdated} fetchMs={fetchMs} loading={loading} onRefresh={load} />
      <Alert className="mb-4">
        <Alert.Indicator />
        <Alert.Content>
          <Alert.Title>
            {scopeName ? `Scope: ${scopeName} only` : 'Scope: choose an institution'}
          </Alert.Title>
          <Alert.Description>
            {scopeName
              ? `Breaks below are for ${scopeName}${isSessionScope ? ' — your session institution, which is why this page opens pre-filtered to it' : ' — the institution selected in the picker'}. The breaks endpoint requires one institution, so there is no all-institutions list here; use the picker to change institution. Overview's open-break count covers all institutions, so it can differ from the open count for this institution.`
              : 'Breaks are per institution and the endpoint requires one institution. Pick an institution below; there is no all-institutions list here.'}
          </Alert.Description>
        </Alert.Content>
      </Alert>
      <MetricsRow>
        <MetricCard label="Breaks matching — this institution" value={loaded ? page.totalItems : '—'} hint="All pages" />
        <MetricCard
          label="Open — this institution"
          value={loaded ? openCount.value : '—'}
          hint={
            openCount.scope === 'full'
              ? listSummary?.oldestOpenAgeDays
                ? `All pages · oldest unresolved ${listSummary.oldestOpenAgeDays} days`
                : 'All pages'
              : 'On this page'
          }
        />
        <MetricCard
          label="Resolved — this institution"
          value={loaded ? resolvedCount.value : '—'}
          hint={resolvedCount.scope === 'full' ? 'All pages' : 'On this page'}
        />
        <MetricCard
          label="Open breaks — all institutions (Overview)"
          value={overviewOpenBreaks ?? 'Not reported'}
          hint="All-institution scope, unlike the cards beside it"
        />
      </MetricsRow>
      <FilterBar>
        <FilterField label="Institution scope (by name)">
          {institutionOptions.length > 0 ? (
            <Select
              aria-label="Institution filter"
              selectedKey={institutionId || null}
              onSelectionChange={(key) => { setFilter('institutionId', key == null ? '' : String(key)); setPageNumber(1) }}
            >
              <Select.Trigger><Select.Value /><Select.Indicator /></Select.Trigger>
              <Select.Popover>
                <ListBox>
                  {institutionId && !institutionOptions.some((o) => o.id === institutionId) ? (
                    <ListBox.Item key={institutionId} id={institutionId}>{institutionName(institutionId)}</ListBox.Item>
                  ) : null}
                  {institutionOptions.map((option) => (
                    <ListBox.Item key={option.id} id={option.id}>{option.label}</ListBox.Item>
                  ))}
                </ListBox>
              </Select.Popover>
            </Select>
          ) : (
            <Input aria-label="Institution ID filter" placeholder="Institution reference" value={institutionId} onChange={(e) => setFilter('institutionId', e.target.value)} />
          )}
        </FilterField>
        <FilterField label="Search breaks">
          <Input aria-label="Search breaks" placeholder="Reference, rail or status" value={search} onChange={(e) => setSearch(e.target.value)} />
        </FilterField>
        <FilterField label="Status">
          <Select
            aria-label="Status filter"
            selectedKey={filters.status ?? ''}
            onSelectionChange={(key) => setFilter('status', key == null ? '' : String(key))}
          >
            <Select.Trigger>
              <Select.Value />
              <Select.Indicator />
            </Select.Trigger>
            <Select.Popover>
              <ListBox>
                {STATUS_OPTIONS.map((s) => (
                  <ListBox.Item key={s} id={s}>
                    {s === '' ? 'All statuses' : s}
                  </ListBox.Item>
                ))}
              </ListBox>
            </Select.Popover>
          </Select>
        </FilterField>
        <FilterField label="Rail">
          <Input aria-label="Rail filter" value={filters.rail ?? ''} onChange={(e) => setFilter('rail', e.target.value)} />
        </FilterField>
        <FilterField label="Batch reference">
          <Input aria-label="Batch ID filter" value={filters.batchId ?? ''} onChange={(e) => setFilter('batchId', e.target.value)} />
        </FilterField>
        <FilterField label="Settlement reference">
          <Input aria-label="Settlement ID filter" value={filters.settlementId ?? ''} onChange={(e) => setFilter('settlementId', e.target.value)} />
        </FilterField>
      </FilterBar>

      {state.status === 'error' ||
      state.status === 'forbidden' ||
      state.status === 'not-found' ||
      state.status === 'unavailable' ||
      state.status === 'not-configured' ? (
        <DataStateView state={state} onRetry={load} />
      ) : !hasData && state.status === 'loading' ? (
        <SkeletonTable cols={8} />
      ) : !hasData ? (
        <DataStateView state={state} onRetry={load} />
      ) : null}

      {hasData ? (
        <>
          <div className="mb-4 grid gap-4 lg:grid-cols-3">
            {listSummary?.byStatus ? (
              <CountsDonut title="Breaks by status (all pages)" counts={listSummary.byStatus} centreLabel="breaks" />
            ) : (
              <BreakdownDonut title="Breaks shown by status" rows={visibleItems} labelOf={(r) => (r.status ?? 'unknown').toLowerCase()} centreLabel="shown" />
            )}
            <BreakdownDonut title="Breaks shown by currency" rows={visibleItems} labelOf={(r) => r.currency?.trim() || 'Not reported'} centreLabel="shown" />
            <BreakdownDonut title="Breaks shown by age" rows={visibleItems} labelOf={(r) => (r.ageDays ?? 0) === 0 ? 'today' : (r.ageDays ?? 0) <= 7 ? '1–7 days' : (r.ageDays ?? 0) <= 30 ? '8–30 days' : 'over 30 days'} centreLabel="shown" />
          </div>
          <ExportShareBar filename="reconciliation-breaks.csv" headers={['break','settlement','rail reference','batch','variance (minor)','currency','age days','status']} rows={visibleItems.map((r) => [r.breakId, r.settlementId ?? '', r.railReference ?? '', r.batchId ?? '', r.varianceMinor ?? '', r.currency ?? '', r.ageDays ?? '', r.status ?? ''])} />
          <div >
          <LedgerTable label="Reconciliation breaks">
              <thead>
                <tr>
                  <th scope="col">Break</th>
                <th scope="col">Settlement</th>
                <th scope="col">Rail reference</th>
                <th scope="col">Batch</th>
                <th scope="col" className="num">Variance</th>
                <th scope="col">Age (days)</th>
                <th scope="col">Status</th>
                <th scope="col">Detail</th>
                </tr>
              </thead>
              <tbody>
                {visibleItems.map((row) => (
                  <tr key={row.breakId}>
                    <td>
                      <CopyableRef id={row.breakId} label="break reference" />
                    </td>
                    <td>
                      {row.settlementId ? (
                        <Link className="font-mono text-accent underline" title={row.settlementId} to={`/settlements/${encodeURIComponent(row.settlementId)}`}>
                          {row.settlementId.length > 12 ? `${row.settlementId.slice(0, 8)}…` : row.settlementId}
                        </Link>
                      ) : (
                        <span className="text-fg-muted">Not reported</span>
                      )}
                    </td>
                    <td>{row.railReference ?? <span className="text-fg-muted">Not reported</span>}</td>
                    <td>{row.batchId ?? <span className="text-fg-muted">Not reported</span>}</td>
                    <td>
                      {row.varianceMinor === null || row.varianceMinor === undefined ? (
                        <span className="text-fg-muted">unavailable</span>
                      ) : row.currency?.trim() ? (
                        <Money amountMinor={row.varianceMinor} currency={row.currency} />
                      ) : (
                        <span className="font-mono">{row.varianceMinor.toLocaleString()} minor units (currency not reported)</span>
                      )}
                    </td>
                    <td>{row.ageDays ?? '—'}</td>
                    <td>
                      {row.status ? <StatusBadge status={row.status} /> : '—'}
                    </td>
                    <td>
                      <Button variant="secondary" size="sm" onPress={() => openDetail(row.breakId)}>
                        Compare sides
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
          </LedgerTable>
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

      {selectedId ? (
        <Drawer open title={`Break ${selectedId} — both sides`} eyebrow="Reconciliation break" onClose={() => setSelectedId(null)}>
<div className="flex flex-col gap-4">
            {detailState ? <DataStateView state={detailState} /> : null}
            {detail ? (
              <>
                <div className="grid gap-4">
                  <SideTable title="Rail side (rail report)" side={detail.railSide} />
                  <SideTable title="Ledger side (ledger / settlement)" side={detail.ledgerSide} />
                </div>
                <p className="text-sm text-fg-muted">
                  Variance:{' '}
                  {detail.varianceMinor === null || detail.varianceMinor === undefined ? (
                    'unavailable'
                  ) : detail.currency?.trim() ? (
                    <Money amountMinor={detail.varianceMinor} currency={detail.currency} />
                  ) : (
                    `${detail.varianceMinor.toLocaleString()} minor units (currency not reported)`
                  )}{' '}
                  · Status: {detail.status}
                  {detail.auditRecordIds && detail.auditRecordIds.length > 0
                    ? ` · Audit records: ${detail.auditRecordIds.join(', ')}`
                    : ''}
                </p>
                {detail.status !== 'resolved' ? (
                  <RoleGate action="mutate">
                  <div className="flex flex-col gap-3 border-t border-line pt-4">
                    <h3 className="text-sm font-semibold">Resolve this break</h3>
                    <div className="grid gap-3 md:grid-cols-2">
                      <label className="flex flex-col gap-1 text-sm text-fg-muted">
                        Resolution
                        <Select
                          aria-label="Resolution"
                          selectedKey={resolveResolution}
                          onSelectionChange={(key) => setResolveResolution(key == null ? 'explained' : String(key))}
                        >
                          <Select.Trigger>
                            <Select.Value />
                            <Select.Indicator />
                          </Select.Trigger>
                          <Select.Popover>
                            <ListBox>
                              {['explained', 'resolved', 'timing-difference', 'fee-difference', 'duplicate'].map((r) => (
                                <ListBox.Item key={r} id={r}>
                                  {r}
                                </ListBox.Item>
                              ))}
                            </ListBox>
                          </Select.Popover>
                        </Select>
                      </label>
                      <label className="flex flex-col gap-1 text-sm text-fg-muted">
                        Note
                        <Input aria-label="Resolution note" value={resolveNote} onChange={(e) => setResolveNote(e.target.value)} placeholder="What explains this variance?" />
                      </label>
                    </div>
                    <div>
                      <Button variant="primary" size="sm" onPress={submitResolve}>Resolve break</Button>
                    </div>
                    {resolveState ? <DataStateView state={resolveState} /> : null}
                    {resolveResult ? <p className="text-sm text-fg">{resolveResult}</p> : null}
                    <Alert>
                      <Alert.Indicator />
                      <Alert.Content>
                        <Alert.Description>
                          Resolving writes an audit record. It does not edit
                          the rail report or the ledger — a real difference is
                          explained here, never overwritten.
                        </Alert.Description>
                      </Alert.Content>
                    </Alert>
                  </div>
                  </RoleGate>
                ) : null}
              </>
            ) : null}
          </div>
        </Drawer>
      ) : null}
    </>
  )
}
