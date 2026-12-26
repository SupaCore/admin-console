import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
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
  Skeleton,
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
  fetchInstitutions,
  fetchOverview,
  newIdempotencyKey,
  resolveBreak,
  type ListSummary,
  type PageInfo,
  type ReconciliationBreak,
  type InstitutionSummary,
  type ReconciliationBreakDetail,
} from '../api'
import { BreakdownDonut, CountsDonut, ExportShareBar, useLatestRequest } from './waveC'
import { groupCount, isOpenBreak, scopedCount, summaryCount } from '../lib/summaryCounts'
import { useSessionInstitutionId } from './wave5-plain'
import { canonicalLabel } from '../lib/labels'
import { plainStatus } from './wave3-helpers'

const CURRENCY_NAMES: Record<string, string> = {
  NGN: 'Nigerian naira', USD: 'US dollar', EUR: 'Euro', GBP: 'British pound',
  GHS: 'Ghanaian cedi', KES: 'Kenyan shilling', ZAR: 'South African rand',
  AED: 'UAE dirham', TESTUSD: 'Test US dollar', TESTNGN: 'Test Nigerian naira',
  TESTEUR: 'Test euro', TESTZERO: 'Test zero-decimal asset',
}
/** Full currency name + code; never "Unknown" for a sent code. */
export function currencyDisplayLabel(code?: string | null): string {
  const clean = code?.trim().toUpperCase()
  if (!clean || clean === 'XXX') return 'Currency not reported'
  return CURRENCY_NAMES[clean] ? `${CURRENCY_NAMES[clean]} (${clean})` : clean
}
/** Plain difference label: direction in words, amount as money. */
export function varianceLabel(minor: number | null | undefined): string {
  if (minor === null || minor === undefined) return 'Difference not reported'
  if (minor === 0) return 'No difference'
  return minor > 0 ? 'Rail side is higher by' : 'Ledger side is higher by'
}
const SIDE_FIELD_LABELS: Record<string, string> = {
  amountMinor: 'Amount', currency: 'Currency', status: 'Status',
  reference: 'Reference', railReference: 'Rail reference', batchId: 'Batch',
  settlementId: 'Settlement', journalId: 'Journal', createdAt: 'Created',
  valueDate: 'Value date', accountId: 'Account',
}
export function sideFieldLabel(key: string): string {
  return SIDE_FIELD_LABELS[key] ?? canonicalLabel(key)
}
export function sideValueText(key: string, value: unknown): string {
  if (value === null || value === undefined || value === '') return 'Not reported'
  if (typeof value === 'boolean') return value ? 'Yes' : 'No'
  if (key.toLowerCase().includes('currency') && typeof value === 'string') return currencyDisplayLabel(value)
  if (typeof value === 'string') {
    if (isUuidLike(value)) return `Ref ${shortRefText(value)}`
    if (/^[A-Za-z0-9]+(?:[-_][A-Za-z0-9]+)+$/.test(value) || /^[A-Z0-9_]+$/.test(value)) return plainStatus(value.toLowerCase())
    return value
  }
  if (Array.isArray(value)) return value.length ? `${value.length} item${value.length === 1 ? '' : 's'}` : 'None'
  if (typeof value === 'object') return 'See detail in the source record'
  return String(value)
}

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

export const isUuidLike = (value?: string | null): boolean =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test((value ?? '').trim())
export const shortRefText = (value: string): string =>
  value.trim().length > 12 ? `${value.trim().slice(0, 8)}…` : value.trim()
/** A reference cell: short ref for UUIDs, the value itself otherwise. */
export function refDisplay(value?: string | null): string {
  const clean = value?.trim()
  if (!clean) return 'Not reported'
  return isUuidLike(clean) ? shortRefText(clean) : clean
}
/** Duplicate break rows (same reference) render and count once. */
export function dedupeBreaks(rows: ReconciliationBreak[]): ReconciliationBreak[] {
  const seen = new Set<string>()
  return rows.filter((row) => {
    if (!row.breakId) return true
    if (seen.has(row.breakId)) return false
    seen.add(row.breakId)
    return true
  })
}
/**
 * Variance implied by the two sides, when both report an amount.
 * Null when either side is missing — never a guessed difference.
 */
export function sideVarianceMinor(detail: {
  railSide?: Record<string, unknown> | null
  ledgerSide?: Record<string, unknown> | null
}): number | null {
  const rail = detail.railSide?.amountMinor
  const ledger = detail.ledgerSide?.amountMinor
  return typeof rail === 'number' && typeof ledger === 'number' ? rail - ledger : null
}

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
                  <td>{sideFieldLabel(key)}</td>
                  <td>
                    {typeof value === 'number' && key.toLowerCase().includes('minor') ? (
                      typeof side.currency === 'string' && side.currency.trim() ? (
                        <Money amountMinor={value} currency={side.currency} />
                      ) : (
                        <span className="font-mono text-xs">{value.toLocaleString()} minor units (currency not reported)</span>
                      )
                    ) : (
<span>{sideValueText(key, value)}</span>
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
  // Institution directory, tracked to settlement here: the selector
  // must show the institution's name, never "Loading choice…" or a
  // raw reference while the directory is still on its way.
  const [institutions, setInstitutions] = useState<InstitutionSummary[]>([])
  const [directorySettled, setDirectorySettled] = useState(false)
  useEffect(() => {
    let cancelled = false
    fetchInstitutions()
      .then((rows) => { if (!cancelled) setInstitutions(rows) })
      .catch(() => { if (!cancelled) setInstitutions([]) })
      .finally(() => { if (!cancelled) setDirectorySettled(true) })
    return () => { cancelled = true }
  }, [])
  const institutionOptions = useMemo(
    () =>
      institutions
        .map((row) => {
          const id = row.institutionId ?? row.id
          return id && row.name?.trim() ? { id, label: row.name.trim() } : null
        })
        .filter((row): row is { id: string; label: string } => row !== null)
        .sort((a, b) => a.label.localeCompare(b.label)),
    [institutions],
  )
  const institutionName = useCallback(
    (id?: string | null): string => {
      if (!id) return 'No institution chosen'
      const found = institutionOptions.find((option) => option.id === id)
      if (found) return found.label
      return directorySettled ? 'Institution not reported' : 'Institution'
    },
    [institutionOptions, directorySettled],
  )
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
      setPageNumber(1)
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
        setItems(dedupeBreaks(result.items))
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

  const detailSeq = useRef(0)
  const openDetail = (breakId: string) => {
    const seq = ++detailSeq.current
    setSelectedId(breakId)
    setDetail(null)
    if (breakId !== selectedId) setResolveResult(null)
    setResolveState(null)
    setDetailState({ status: 'loading' })
    fetchBreakDetail(breakId)
      .then((result) => {
        if (seq !== detailSeq.current) return
        setDetail(result)
        setDetailState(null)
      })
      .catch((error: unknown) => {
        if (seq !== detailSeq.current) return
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
        setResolveResult(`Break ${shortRefText(selectedId)} resolved as “${plainStatus(resolveResolution)}”.`)
        setResolveState(null)
        load()
        // Refresh the open detail too, so its status cannot keep
        // showing the pre-resolution state beside the receipt.
        openDetail(selectedId)
      })
      .catch((error: unknown) => {
        setResolveState(stateForError(error))
      })
  }

  const [search, setSearch] = useState('')
  const visibleItems = items.filter((row) => !search.trim() || [row.breakId, row.settlementId, row.railReference, row.batchId, row.status, row.currency].filter(Boolean).join(' ').toLowerCase().includes(search.trim().toLowerCase()))
  const hasData = loaded && items.length > 0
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
    listSummary?.byStatus && Object.keys(listSummary.byStatus).length > 0
      ? groupCount(listSummary.byStatus, 'resolved')
      : undefined,
    countOnPage('resolved'),
  )
  const institutionLabel = institutionId ? institutionName(institutionId) : 'No institution chosen'
  // With no institution in the URL the selector falls back to the
  // session institution — say so in the selector itself, so the
  // preselection is never a surprise.
  const institutionSelectorLabel =
    institutionId && institutionId === sessionInstitutionId && !searchParams.get('institutionId')
      ? `${institutionLabel} (your institution)`
      : institutionLabel
  const kpiScope = `${institutionLabel} · current filters`
  const summaryTotal = summaryCount(listSummary, 'total')
  const kpiContradiction =
    loaded && openCount.scope === 'full' && resolvedCount.scope === 'full' &&
    openCount.value + resolvedCount.value > page.totalItems
      ? `Open (${openCount.value}) plus resolved (${resolvedCount.value}) exceeds breaks matching these filters (${page.totalItems}) — the summary and the list appear to cover different scopes, so both are shown as returned.`
      : loaded && summaryTotal !== undefined && summaryTotal !== page.totalItems
        ? `The summary total (${summaryTotal}) differs from breaks matching these filters (${page.totalItems}) — the two appear to cover different scopes, so both are shown as returned.`
        : null

  return (
    <>
      <PageHeader
        title="Reconciliation — breaks"
        actions={<Link className="text-sm font-semibold text-accent-text underline" to="/reconciliation/runs">Runs</Link>}
      />
      <RefreshBar lastUpdated={lastUpdated} fetchMs={fetchMs} loading={loading} onRefresh={load} />
      <MetricsRow className="items-start">
        <MetricCard compact label="Breaks matching" value={loaded ? page.totalItems : '—'} hint={`All pages · ${kpiScope}`} />
        <MetricCard compact
          label="Open breaks"
          value={loaded ? openCount.value : '—'}
          hint={
            openCount.scope === 'full'
              ? `All pages · ${kpiScope} · not resolved (explained still counts)${listSummary?.oldestOpenAgeDays != null ? ` · oldest unresolved ${listSummary.oldestOpenAgeDays} days` : ''}`
              : 'On this page · not resolved (explained still counts)'
          }
        />
        <MetricCard compact
          label="Resolved"
          value={loaded ? resolvedCount.value : '—'}
          hint={resolvedCount.scope === 'full' ? `All pages · ${kpiScope}` : 'On this page'}
        />
        <MetricCard compact
          label="Open breaks (all institutions)"
          value={overviewOpenBreaks ?? 'Not reported'}
          hint="Platform total"
        />
      </MetricsRow>
      {kpiContradiction ? <p className="mb-4 text-sm text-fg-muted">{kpiContradiction}</p> : null}
      <FilterBar>
        <FilterField label="Institution">
          {!directorySettled ? (
            <div role="status" aria-label="Institution filter" className="flex min-h-10 items-center">
              <Skeleton className="h-4 w-40" />
            </div>
          ) : (
            <Select
              aria-label="Institution filter"
              selectedKey={institutionId || null}
              onSelectionChange={(key) => { setFilter('institutionId', key == null ? '' : String(key)); setPageNumber(1) }}
            >
              <Select.Trigger>
                <Select.Value>{institutionSelectorLabel}</Select.Value>
                <Select.Indicator />
              </Select.Trigger>
              <Select.Popover>
                <ListBox>
                  {institutionId && !institutionOptions.some((o) => o.id === institutionId) ? (
                    <ListBox.Item key={institutionId} id={institutionId}>{institutionLabel}</ListBox.Item>
                  ) : null}
                  {!institutionId && institutionOptions.length === 0 ? (
                    <ListBox.Item key="" id="">Choose an institution</ListBox.Item>
                  ) : null}
                  {institutionOptions.map((option) => (
                    <ListBox.Item key={option.id} id={option.id}>{option.label}</ListBox.Item>
                  ))}
                </ListBox>
              </Select.Popover>
            </Select>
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
                    {s === '' ? 'All statuses' : plainStatus(s)}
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

      {hasData && visibleItems.length === 0 ? (
        <div className="mb-4 flex flex-col items-start gap-3" role="status">
          <p className="text-sm text-fg">No breaks on this page match “{search.trim()}”.</p>
          <p className="text-sm text-fg-muted">Search covers the breaks on this page only; the cards above cover all pages under the current filters.</p>
          <Button variant="primary" size="sm" onPress={() => setSearch('')}>Clear search</Button>
        </div>
      ) : null}
      {hasData && visibleItems.length > 0 ? (
        <>
          <div className="mb-4 grid min-w-0 items-start gap-4 lg:grid-cols-3 [&>*]:min-w-0 [&_ul]:max-h-40 [&_ul]:overflow-y-auto">
            {listSummary?.byStatus && Object.values(listSummary.byStatus).some((v) => v > 0) ? (
              <CountsDonut title="Breaks by status (all pages)" counts={listSummary.byStatus} centreLabel="breaks" labelOf={(key) => plainStatus(key)} />
            ) : (
              <BreakdownDonut title="Breaks shown by status" rows={visibleItems} labelOf={(r) => plainStatus(r.status)} centreLabel="shown" />
            )}
            <BreakdownDonut title="Breaks shown by currency" rows={visibleItems} labelOf={(r) => currencyDisplayLabel(r.currency)} centreLabel="shown" />
            <BreakdownDonut title="Breaks shown by age" rows={visibleItems} labelOf={(r) => r.ageDays == null ? 'Age not reported' : r.ageDays === 0 ? 'Today' : r.ageDays <= 7 ? '1–7 days' : r.ageDays <= 30 ? '8–30 days' : 'Over 30 days'} centreLabel="shown" />
          </div>
          <p className="mb-2 text-sm text-fg-muted">
            Showing {visibleItems.length} of {items.length} breaks on this page for {institutionLabel}
            {search.trim() ? ` matching “${search.trim()}” — the cards above cover all pages under the current filters, not this search` : ''}.
          </p>
          <ExportShareBar filename="reconciliation-breaks.csv" headers={['break','settlement','rail reference','batch','variance (minor)','currency','age days','status']} rows={visibleItems.map((r) => [r.breakId, r.settlementId ?? '', r.railReference ?? '', r.batchId ?? '', r.varianceMinor ?? '', r.currency ?? '', r.ageDays ?? '', r.status ?? ''])} />
          <div >
          <LedgerTable label="Reconciliation breaks">
              <thead>
                <tr>
                  <th scope="col">Break</th>
                <th scope="col">Settlement</th>
                <th scope="col">Rail reference</th>
                <th scope="col">Batch</th>
                <th scope="col" className="num">Difference</th>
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
                    <td>{row.railReference ? <span title={row.railReference}>{refDisplay(row.railReference)}</span> : <span className="text-fg-muted">Not reported</span>}</td>
                    <td>{row.batchId ? <span title={row.batchId}>{refDisplay(row.batchId)}</span> : <span className="text-fg-muted">Not reported</span>}</td>
                    <td>
                      {row.varianceMinor === null || row.varianceMinor === undefined ? (
                        <span className="text-fg-muted">Difference not reported</span>
                      ) : row.varianceMinor === 0 ? (
                        <span>No difference</span>
                      ) : (
                        <span>
                          <span className="block text-xs text-fg-muted">{varianceLabel(row.varianceMinor)}</span>
                          {row.currency?.trim() && row.currency.trim().toUpperCase() !== 'XXX' ? (
                            <Money amountMinor={Math.abs(row.varianceMinor)} currency={row.currency} />
                          ) : (
                            <span>{Math.abs(row.varianceMinor).toLocaleString('en-GB')} minor units (currency not reported)</span>
                          )}
                        </span>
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
        <Drawer open title={`Break ${shortRefText(selectedId)} — both sides`} eyebrow="Reconciliation break" onClose={() => setSelectedId(null)}>
<div className="flex flex-col gap-4">
            {detailState ? <DataStateView state={detailState} /> : null}
            {resolveResult ? <p className="text-sm text-fg">{resolveResult}</p> : null}
            {detail ? (
              <>
                <div className="grid gap-4">
                  <SideTable title="Rail side (rail report)" side={detail.railSide} />
                  <SideTable title="Ledger side (ledger / settlement)" side={detail.ledgerSide} />
                </div>
                <p className="text-sm text-fg-muted">
                  Difference:{' '}
                  {detail.varianceMinor === null || detail.varianceMinor === undefined ? (
                    'not reported'
                  ) : detail.varianceMinor === 0 ? (
                    'none'
                  ) : (
                    <>
                      {varianceLabel(detail.varianceMinor)}{' '}
                      {detail.currency?.trim() && detail.currency.trim().toUpperCase() !== 'XXX' ? (
                        <Money amountMinor={Math.abs(detail.varianceMinor)} currency={detail.currency} />
                      ) : (
                        `${Math.abs(detail.varianceMinor).toLocaleString('en-GB')} minor units (currency not reported)`
                      )}
                    </>
                  )}{' '}
                  · Status: {plainStatus(detail.status)}
                  {detail.auditRecordIds && detail.auditRecordIds.length > 0
                    ? ` · Audit records: ${detail.auditRecordIds.map(shortRefText).join(', ')}`
                    : ''}
                </p>
                {(() => {
                  const implied = sideVarianceMinor(detail)
                  return implied !== null && detail.varianceMinor != null && Math.abs(implied) !== Math.abs(detail.varianceMinor) ? (
                    <p className="text-sm text-fg-muted">
                      The reported difference does not match rail side minus ledger side
                      ({implied.toLocaleString()} minor units) — both are shown as returned.
                    </p>
                  ) : null
                })()}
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
                                  {plainStatus(r)}
                                </ListBox.Item>
                              ))}
                            </ListBox>
                          </Select.Popover>
                        </Select>
                      </label>
                      <label className="flex flex-col gap-1 text-sm text-fg-muted">
                        Note
                        <Input aria-label="Resolution note" value={resolveNote} onChange={(e) => setResolveNote(e.target.value)} placeholder="What explains this difference?" />
                      </label>
                    </div>
                    <div>
                      <Button variant="primary" size="sm" onPress={submitResolve}>Resolve break</Button>
                    </div>
                    {resolveState ? <DataStateView state={resolveState} /> : null}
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
