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
  StatusBadge,
  stateForError,
  type DataState,
  LedgerTable,
  MetricCard,
  MetricsRow,
  Modal,
  SkeletonTable,
} from '../components/ui'
import { MoneyInput } from '../components/forms/MoneyInput'
import { RoleGate } from '../auth/session-context'
import RefreshBar from '../components/RefreshBar'
import {
  fetchCorridors,
  fetchRails,
  feeAbsenceLabel,
  fetchSettlements,
  fxAbsenceLabel,
  initiateSettlement,
  isInternalSettlement,
  isUuid,
  newIdempotencyKey,
  type SettlementFilters,
  type SettlementSummary,
} from '../api'
import { formatLagosTime, minorDigitsFor } from '../lib/money'
import { railLabel as canonicalRailLabel } from '../lib/labels'
import { shortId, useInstitutionNames, useInstitutionOptions } from './wave5-plain'
import type { ListSummary, PageInfo } from '../api'
import { BreakdownDonut, CountsDonut, ExportShareBar, useLatestRequest } from './waveC'
import { ChartCard } from '../components/charts/ChartCard'

/** One plain label per settlement status, whatever spelling arrived. */
function plainStatusLabel(status: string | null | undefined): string {
  const key = (status ?? '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '_')
  const labels: Record<string, string> = {
    confirmed: 'Completed', completed: 'Completed', pending: 'Pending',
    accepted: 'Accepted', failed: 'Failed', reversed: 'Reversed',
    cancelled: 'Cancelled', canceled: 'Cancelled',
  }
  if (labels[key]) return labels[key]
  const words = key.replace(/_/g, ' ').trim()
  return words ? words[0].toUpperCase() + words.slice(1) : 'Status not reported'
}

/**
 * Settlements list (`/settlements`) — Wave 5.
 *
 * Name-first table (institution name, short reference), URL-synced
 * filters (search, status, institution, rail, corridor, date range)
 * with clear-all and a result count. FX/fee breakdowns render exactly
 * as the backend returns them — the frontend never calculates FX,
 * fees or totals. Overview links (`/settlements?status=failed`) land
 * on the filtered list.
 *
 * Initiate (sandbox only) is confirm-gated; the amount is entered in
 * major units (10.50) and converted to minor units behind the scenes
 * using the currency's decimal places (JPY 0, USD 2, KWD 3).
 */
// One Completed option only (re-walk 26 Dec 2026): 'completed' is
// the status live rows carry; Overview deep links may still land
// as ?status=confirmed, normalised to completed in filtersFromParams
// so the dropdown never shows two indistinguishable Completed rows.
const STATUS_OPTIONS = ['', 'pending', 'accepted', 'completed', 'failed', 'reversed', 'cancelled']

function railLabel(rail: string): string {
  return canonicalRailLabel(rail)
}
const SORT_OPTIONS = [
  { value: 'createdAt:desc', label: 'Newest first' },
  { value: 'createdAt:asc', label: 'Oldest first' },
]

function filtersFromParams(params: URLSearchParams): SettlementFilters {
  const pick = (key: string) => params.get(key) ?? undefined
  return {
    status: pick('status') === 'confirmed' ? 'completed' : pick('status'),
    rail: pick('rail'),
    corridor: pick('corridor'),
    institutionId: pick('institutionId'),
    from: pick('from'),
    to: pick('to'),
    q: pick('q'),
  }
}

export default function Settlements() {
  const [searchParams, setSearchParams] = useSearchParams()
  const [state, setState] = useState<DataState>({ status: 'loading' })
  const [items, setItems] = useState<SettlementSummary[]>([])
  const [listSummary, setListSummary] = useState<ListSummary | undefined>(undefined)
  const [loaded, setLoaded] = useState(false)
  const [page, setPage] = useState<PageInfo>({ page: 1, pageSize: 25, totalItems: 0, totalPages: 0 })
  const [pageNumber, setPageNumber] = useState(1)
  const [pageSize, setPageSize] = useState(25)
  const [sort, setSort] = useState(searchParams.get('sort') ?? 'createdAt:desc')
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [fetchMs, setFetchMs] = useState<number | null>(null)
  const [loading, setLoading] = useState(true)

  const institutionName = useInstitutionNames()
  const institutionOptions = useInstitutionOptions()
  const filters = useMemo(() => filtersFromParams(searchParams), [searchParams])
  const setFilter = useCallback(
    (key: string, value: string) => {
      const next = new URLSearchParams(searchParams)
      if (value) next.set(key, value)
      else next.delete(key)
      setSearchParams(next)
    },
    [searchParams, setSearchParams],
  )

  // Rail / corridor filter options come from the known rails and
  // corridors endpoints (plus any distinct values on the shown page
  // and the current URL value, so a deep link never loses its
  // selection) — never free text the operator has to guess. A failed
  // options read leaves the distinct/current values; it never blocks
  // the list itself.
  const [knownRails, setKnownRails] = useState<string[]>([])
  const [knownCorridors, setKnownCorridors] = useState<string[]>([])
  useEffect(() => {
    let cancelled = false
    fetchRails()
      .then((rails) => {
        if (cancelled) return
        const names = rails.map((r) => r.rail).filter((v): v is string => Boolean(v?.trim()))
        const corridors = rails.flatMap((r) =>
          (r.corridors ?? []).map((c) => c.corridor).filter((v): v is string => Boolean(v?.trim())),
        )
        setKnownRails(names)
        setKnownCorridors((prev) => [...new Set([...prev, ...corridors])])
      })
      .catch(() => {})
    fetchCorridors({}, { page: 1, pageSize: 100 })
      .then((result) => {
        if (cancelled) return
        const corridors = result.items
          .map((c) => c.corridorId)
          .filter((v): v is string => Boolean(v?.trim()))
        setKnownCorridors((prev) => [...new Set([...prev, ...corridors])])
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])

  // All-matching failed/completed counts (all pages, same filters
  // with the status filter replaced), read from the list endpoint's
  // own totalItems — the summary cards are not limited to this page.
  // Null until read or if the count read fails; the cards then fall
  // back to this-page counts, labelled as such.
  const [statusCounts, setStatusCounts] = useState<{ failed: number; completed: number } | null>(null)
  useEffect(() => {
    let cancelled = false
    // Never show the previous filters' counts as this filter set's.
    setStatusCounts(null)
    const timer = window.setTimeout(() => {
      const countFor = (status: string) =>
        fetchSettlements({ ...filters, status }, { page: 1, pageSize: 1 }).then(
          (result) => result.page.totalItems,
        )
      Promise.all([countFor('failed'), countFor('completed'), countFor('confirmed')])
        .then(([failed, completed, confirmed]) => {
          if (!cancelled) setStatusCounts({ failed, completed: completed + confirmed })
        })
        .catch(() => {
          if (!cancelled) setStatusCounts(null)
        })
    }, 250)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [filters])

  const latest = useLatestRequest()
  const load = useCallback(() => {
    const requestId = latest.begin()
    const started = Date.now()
    setLoading(true)
    // Root fix (Wave C): filtering/refreshing used to blank the table
    // (setLoaded(false)) and every keystroke raced the previous fetch,
    // so a slow earlier response — or its error — overwrote newer data
    // and the page showed a loading/error state for a query the operator
    // had already replaced. Keep shown rows, guard by request sequence.
    setState((prev) => (prev.status === 'empty' && prev.title ? prev : { status: 'loading' }))
    fetchSettlements(filters, { page: pageNumber, pageSize, sort })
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
            title: 'No settlements match',
            description: 'Clear a filter or widen the date range.',
          })
        }
      })
      .catch((error: unknown) => {
        if (!latest.isLatest(requestId)) return
        setLoading(false)
        setState(stateForError(error))
      })
  }, [filters, pageNumber, pageSize, sort, latest])

  useEffect(() => {
    // Text filters update the URL per keystroke; debounce the fetch so
    // typing a rail/corridor/reference is one request, not one per letter.
    const timer = window.setTimeout(load, 250)
    return () => window.clearTimeout(timer)
  }, [load])

  // Initiate form (sandbox only, E08) — confirm-gated, a fresh idempotency key per submission.
  const [showInitiate, setShowInitiate] = useState(false)
  const [initForm, setInitForm] = useState({ institutionId: '', amount: '', currency: '', assetClass: '', assetId: '', fromAccountId: '', toAccountId: '' })
  const [initConfirm, setInitConfirm] = useState(false)
  const [initState, setInitState] = useState<DataState | null>(null)
  const [initResult, setInitResult] = useState<string | null>(null)

  // Shared by the Review step and the Confirm submit: the institution
  // field used to accept any non-empty string, so an operator could type
  // the institution NAME ("harness") and only learn server-side that the
  // backend needs the institution UUID (walkthrough Step 10). The UUID
  // check runs here, before anything is sent — and before the confirm
  // panel opens, so the error surfaces at Review, not only at Confirm.
  // Major units in, minor units out: "10.50" NGN -> 1050, "500" JPY
  // -> 500, "1.234" KWD -> 1234. Null when the text is not a valid
  // amount for the currency's decimal places.
  const amountMinor = (): number | null => {
    const text = initForm.amount.trim()
    if (!/^\d+(\.\d+)?$/.test(text)) return null
    const digits = minorDigitsFor(initForm.currency.trim().toUpperCase())
    const [major, minor = ''] = text.split('.')
    if (minor.length > digits) return null
    const value = Number(major) * 10 ** digits + Number(minor.padEnd(digits, '0') || '0')
    return Number.isSafeInteger(value) && value > 0 ? value : null
  }

  const validateInitiate = (): string | null => {
    if (!initForm.institutionId || amountMinor() === null || !initForm.currency.trim() || !initForm.assetClass.trim()) {
      return 'Institution, currency, asset class and a positive amount (e.g. 1,250.00 without the comma) are required.'
    }
    if (!isUuid(initForm.institutionId)) {
      return 'Institution ID must be a valid UUID — an institution name such as "harness" is not an institution ID. Copy the UUID from the Institutions page.'
    }
    // The engine does not default accounts: an account-less request is
    // accepted, stored with empty account IDs, and fails later at
    // compliance ("institutionId and counterparty are required") — see
    // GAP-1 re-record, settlement 3ebc7f73. Both accounts are required
    // here, as UUIDs, before anything is sent.
    if (!isUuid(initForm.fromAccountId) || !isUuid(initForm.toAccountId)) {
      return 'From Account ID and To Account ID are required and must be valid UUIDs.'
    }
    return null
  }

  const reviewInitiate = () => {
    const error = validateInitiate()
    if (error) {
      setInitState({ status: 'error', message: error })
      return
    }
    setInitState(null)
    setInitConfirm(true)
  }

  const submitInitiate = () => {
    const minor = amountMinor() ?? 0
    const error = validateInitiate()
    if (error) {
      setInitState({ status: 'error', message: error })
      return
    }
    setInitState({ status: 'loading' })
    initiateSettlement(
      {
        institutionId: initForm.institutionId,
        // Wire field is `amount`: the settlement service reads only JSON
        // field `amount` (store.go:20). `amountMinor` here is the form's
        // local name for the same minor-unit integer — see GAP-1.
        amount: minor,
        currency: initForm.currency.trim().toUpperCase(),
        assetClass: initForm.assetClass,
        assetId: initForm.assetId || undefined,
        fromAccountId: initForm.fromAccountId,
        toAccountId: initForm.toAccountId,
      },
      // A fresh key per submission: the key used to be generated once per
      // component mount and reused for every later submission, so a second
      // distinct initiation could be deduped to the first result.
      { idempotencyKey: newIdempotencyKey() },
    )
      .then((data) => {
        setInitResult(data.id ? `Settlement submitted (sandbox). ID: ${data.id}` : 'Settlement submitted (sandbox).')
        setInitState(null)
        setInitConfirm(false)
        setShowInitiate(false)
        load()
      })
      .catch((error: unknown) => {
        setInitState(stateForError(error))
      })
  }

  const hasData = loaded && items.length > 0

  const railOptions = [
    ...new Set(
      [...knownRails, ...items.map((r) => r.rail), filters.rail ?? '']
        .map((v) => v?.trim())
        .filter((v): v is string => Boolean(v)),
    ),
  ].sort((a, b) => railLabel(a).localeCompare(railLabel(b)))
  const corridorOptions = [
    ...new Set(
      [...knownCorridors, ...items.map((r) => r.corridor), filters.corridor ?? '']
        .map((v) => v?.trim())
        .filter((v): v is string => Boolean(v)),
    ),
  ].sort()

  // Prefer the list endpoint's own grouped counts: they are the
  // same population as the By status donut and the Settlements
  // total. The per-status count queries are only the fallback —
  // summing `completed` + `confirmed` query totals can double-count
  // when the backend treats the two spellings as one state.
  const summaryCounts = (() => {
    const byStatus = listSummary?.byStatus
    if (!byStatus) return null
    let failed = 0
    let completed = 0
    for (const [key, value] of Object.entries(byStatus)) {
      if (typeof value !== 'number') continue
      const status = key.trim().toLowerCase()
      if (status === 'failed') failed += value
      if (status === 'completed' || status === 'confirmed') completed += value
    }
    return { failed, completed }
  })()
  const shownStatusCounts = summaryCounts ?? statusCounts
  const namedRailRows = items.filter((r) => r.rail?.trim())
  const unnamedRailCount = items.length - namedRailRows.length
  const failedOnPage = items.filter((r) => (r.status ?? '').toLowerCase() === 'failed').length
  const completedOnPage = items.filter((r) =>
    ['completed', 'confirmed'].includes((r.status ?? '').toLowerCase()),
  ).length

  return (
    <>
      <PageHeader
        title="Settlements"
        actions={
          <RoleGate action="mutate">
            <Button variant="primary" size="sm" onPress={() => setShowInitiate((v) => !v)}>
              {showInitiate ? 'Close initiate form' : 'Initiate settlement (sandbox)'}
            </Button>
          </RoleGate>
        }
      />
      <RefreshBar lastUpdated={lastUpdated} fetchMs={fetchMs} loading={loading} onRefresh={load} />
      {showInitiate ? (
        <Modal open={showInitiate} title="Initiate settlement — sandbox only" eyebrow="Sandbox filing" onClose={() => setShowInitiate(false)}>
<div className="flex flex-col gap-3">
            <Alert>
              <Alert.Indicator />
              <Alert.Content>
                <Alert.Title>Sandbox only</Alert.Title>
                <Alert.Description>
                  No production money moves through Admin.
                </Alert.Description>
              </Alert.Content>
            </Alert>
            <div className="grid gap-3 md:grid-cols-2">
              <FilterField label="Institution">
                {institutionOptions.length > 0 ? (
                  <Select
                    aria-label="Institution"
                    selectedKey={initForm.institutionId || null}
                    onSelectionChange={(key) => setInitForm({ ...initForm, institutionId: key == null ? '' : String(key) })}
                  >
                    <Select.Trigger>
                      <Select.Value>
                        {institutionOptions.find((o) => o.id === initForm.institutionId)?.label ?? 'Choose an institution'}
                      </Select.Value>
                      <Select.Indicator />
                    </Select.Trigger>
                    <Select.Popover>
                      <ListBox>
                        {institutionOptions.map((option) => (
                          <ListBox.Item key={option.id} id={option.id}>
                            {option.label}
                          </ListBox.Item>
                        ))}
                      </ListBox>
                    </Select.Popover>
                  </Select>
                ) : (
                  <Input aria-label="Institution ID" value={initForm.institutionId} onChange={(e) => setInitForm({ ...initForm, institutionId: e.target.value })} placeholder="Institution ID" />
                )}
              </FilterField>
              <MoneyInput
                label="Amount"
                ariaLabel="Amount"
                value={initForm.amount}
                currency={initForm.currency.trim().toUpperCase()}
                onChange={(amount) => setInitForm({ ...initForm, amount })}
              />
              <FilterField label="Currency">
                <Input aria-label="Currency" value={initForm.currency} onChange={(e) => setInitForm({ ...initForm, currency: e.target.value })} />
              </FilterField>
              <FilterField label="Asset class">
                <Input aria-label="Asset class" value={initForm.assetClass} onChange={(e) => setInitForm({ ...initForm, assetClass: e.target.value })} />
              </FilterField>
              <FilterField label="Asset ID (optional)">
                <Input aria-label="Asset ID (optional)" value={initForm.assetId} onChange={(e) => setInitForm({ ...initForm, assetId: e.target.value })} />
              </FilterField>
              <FilterField label="From Account ID">
                <Input aria-label="From Account ID" value={initForm.fromAccountId} onChange={(e) => setInitForm({ ...initForm, fromAccountId: e.target.value })} placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx" />
              </FilterField>
              <FilterField label="To Account ID">
                <Input aria-label="To Account ID" value={initForm.toAccountId} onChange={(e) => setInitForm({ ...initForm, toAccountId: e.target.value })} placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx" />
              </FilterField>
            </div>
            {initConfirm ? (
              <div className="flex flex-col gap-2">
                <p className="text-sm">
                  Confirm sandbox initiation: <span className="font-mono">{initForm.institutionId}</span> —{' '}
                  <Money amountMinor={amountMinor() ?? 0} currency={initForm.currency.trim().toUpperCase()} /> —{' '}
                  {initForm.assetClass}
                  {initForm.assetId ? ` (${initForm.assetId})` : ''}.
                </p>
                <p className="text-sm">
                  From account: <span className="font-mono">{initForm.fromAccountId}</span> → To account:{' '}
                  <span className="font-mono">{initForm.toAccountId}</span>.
                </p>
                <div className="flex gap-2">
                  <Button variant="primary" size="sm" onPress={submitInitiate}>Confirm initiation</Button>
                  <Button variant="secondary" size="sm" onPress={() => setInitConfirm(false)}>Back</Button>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap gap-2">
                <Button variant="primary" size="sm" onPress={reviewInitiate}>Review &amp; confirm</Button>
                <Button variant="secondary" size="sm" onPress={() => { setShowInitiate(false); setInitConfirm(false); setInitState(null); setInitForm({ institutionId: '', amount: '', currency: '', assetClass: '', assetId: '', fromAccountId: '', toAccountId: '' }) }}>Cancel</Button>
                              </div>
            )}
            {initState ? <DataStateView state={initState} /> : null}
          </div>
        </Modal>
      ) : null}
      {initResult ? <p className="mb-4 text-sm text-fg">{initResult}</p> : null}

      <FilterBar>
        <FilterField label="Status">
          <Select
            aria-label="Status filter"
            selectedKey={filters.status ?? ''}
            onSelectionChange={(key) => setFilter('status', key == null ? '' : String(key))}
          >
            <Select.Trigger>
              <Select.Value>
                {filters.status ? plainStatusLabel(filters.status) : 'All statuses'}
              </Select.Value>
              <Select.Indicator />
            </Select.Trigger>
            <Select.Popover>
              <ListBox>
                {STATUS_OPTIONS.map((s) => (
                  <ListBox.Item key={s} id={s}>
                    {s === '' ? 'All statuses' : plainStatusLabel(s)}
                  </ListBox.Item>
                ))}
              </ListBox>
            </Select.Popover>
          </Select>
        </FilterField>
        <FilterField label="Rail">
          <Select
            aria-label="Rail filter"
            selectedKey={filters.rail ?? ''}
            onSelectionChange={(key) => setFilter('rail', key == null ? '' : String(key))}
          >
            <Select.Trigger>
              <Select.Value>
                {filters.rail ? railLabel(filters.rail) : 'All rails'}
              </Select.Value>
              <Select.Indicator />
            </Select.Trigger>
            <Select.Popover>
              <ListBox>
                <ListBox.Item key="" id="">
                  All rails
                </ListBox.Item>
                {railOptions.map((rail) => (
                  <ListBox.Item key={rail} id={rail}>
                    {railLabel(rail)}
                  </ListBox.Item>
                ))}
              </ListBox>
            </Select.Popover>
          </Select>
        </FilterField>
        <FilterField label="Corridor">
          <Select
            aria-label="Corridor filter"
            selectedKey={filters.corridor ?? ''}
            onSelectionChange={(key) => setFilter('corridor', key == null ? '' : String(key))}
          >
            <Select.Trigger>
              <Select.Value />
              <Select.Indicator />
            </Select.Trigger>
            <Select.Popover>
              <ListBox>
                <ListBox.Item key="" id="">
                  All corridors
                </ListBox.Item>
                {corridorOptions.map((corridor) => (
                  <ListBox.Item key={corridor} id={corridor}>
                    {corridor}
                  </ListBox.Item>
                ))}
              </ListBox>
            </Select.Popover>
          </Select>
        </FilterField>
        <FilterField label="Institution (by name)">
          {institutionOptions.length > 0 ? (
            <Select
              aria-label="Institution filter"
              selectedKey={filters.institutionId ?? ''}
              onSelectionChange={(key) => setFilter('institutionId', key == null ? '' : String(key))}
            >
              <Select.Trigger>
                <Select.Value>
                  {institutionOptions.find((o) => o.id === filters.institutionId)?.label ?? 'All institutions'}
                </Select.Value>
                <Select.Indicator />
              </Select.Trigger>
              <Select.Popover>
                <ListBox>
                  <ListBox.Item key="" id="">
                    All institutions
                  </ListBox.Item>
                  {institutionOptions.map((option) => (
                    <ListBox.Item key={option.id} id={option.id}>
                      {option.label}
                    </ListBox.Item>
                  ))}
                </ListBox>
              </Select.Popover>
            </Select>
          ) : (
            <Input aria-label="Institution ID filter" placeholder="Institution reference" value={filters.institutionId ?? ''} onChange={(e) => setFilter('institutionId', e.target.value)} />
          )}
        </FilterField>
        <FilterField label="From date">
          <Input aria-label="From date filter" type="date" max={filters.to || undefined} aria-invalid={filters.from && filters.to && filters.from > filters.to ? true : undefined} value={filters.from ?? ''} onChange={(e) => setFilter('from', e.target.value)} />
        </FilterField>
        <FilterField label="To date">
          <Input aria-label="To date filter" type="date" min={filters.from || undefined} aria-invalid={filters.from && filters.to && filters.from > filters.to ? true : undefined} value={filters.to ?? ''} onChange={(e) => setFilter('to', e.target.value)} />
          {filters.from && filters.to && filters.from > filters.to ? (
            <span className="text-xs font-medium text-danger-text" role="alert">
              From date is after To date — swap them to see results.
            </span>
          ) : null}
        </FilterField>
        <FilterField label="Search reference or ID">
          <Input aria-label="Search settlements by reference or ID" placeholder="Reference or ID…" value={filters.q ?? ''} onChange={(e) => setFilter('q', e.target.value)} />
        </FilterField>
        <FilterField label="Sort">
          <Select
            aria-label="Sort order"
            selectedKey={sort}
            onSelectionChange={(key) => setSort(key == null ? 'createdAt:desc' : String(key))}
          >
            <Select.Trigger>
              <Select.Value>{SORT_OPTIONS.find((o) => o.value === sort)?.label ?? 'Newest first'}</Select.Value>
              <Select.Indicator />
            </Select.Trigger>
            <Select.Popover>
              <ListBox>
                {SORT_OPTIONS.map((o) => (
                  <ListBox.Item key={o.value} id={o.value}>
                    {o.label}
                  </ListBox.Item>
                ))}
              </ListBox>
            </Select.Popover>
          </Select>
        </FilterField>
        <FilterField label=" ">
          <Button
            variant="secondary"
            size="sm"
            onPress={() => {
              setSearchParams(new URLSearchParams())
              setPageNumber(1)
            }}
          >
            Clear filters
          </Button>
        </FilterField>
      </FilterBar>
      {loaded ? (
        <MetricsRow>
          <MetricCard label="Settlements" value={page.totalItems.toLocaleString('en-US')} />
          <MetricCard label="On this page" value={items.length} />
          <MetricCard
            label="Failed"
            value={shownStatusCounts ? shownStatusCounts.failed.toLocaleString('en-GB') : '—'}
            hint={
              shownStatusCounts
                ? `${!filters.status ? `of ${page.totalItems.toLocaleString('en-US')} settlements` : 'with these filters'}${failedOnPage > 0 ? ` · ${failedOnPage} on this page` : ''}`
                : undefined
            }
          />
          <MetricCard
            label="Completed"
            value={shownStatusCounts ? shownStatusCounts.completed.toLocaleString('en-GB') : '—'}
            hint={
              shownStatusCounts
                ? `${!filters.status ? `of ${page.totalItems.toLocaleString('en-US')} settlements` : 'with these filters'}${completedOnPage > 0 ? ` · ${completedOnPage} on this page` : ''}`
                : undefined
            }
          />
        </MetricsRow>
      ) : null}

      {hasData ? (
        <div className="mb-4 grid gap-4 lg:grid-cols-2">
          {listSummary?.byStatus ? (
            <CountsDonut
              title="By status"
              counts={listSummary.byStatus}
              centreLabel="settlements"
              labelOf={(key) => plainStatusLabel(key)}
              hrefFor={(label) => `/settlements?status=${encodeURIComponent(label)}`}
            />
          ) : (
            <BreakdownDonut
              title="By status (this page)"
              rows={items}
              labelOf={(r) => plainStatusLabel(r.status)}
              centreLabel="on this page"
              hrefFor={(label) =>
                `/settlements?status=${encodeURIComponent(items.find((r) => plainStatusLabel(r.status) === label)?.status ?? label)}`
              }
            />
          )}
          {namedRailRows.length > 0 ? (
            <div>
              <BreakdownDonut
                title="By rail (this page)"
                rows={namedRailRows}
                labelOf={(r) => railLabel(r.rail)}
                centreLabel="on this page"
                hrefFor={(label) =>
                  `/settlements?rail=${encodeURIComponent(namedRailRows.find((r) => railLabel(r.rail) === label)?.rail ?? label)}`
                }
              />
              {unnamedRailCount > 0 ? (
                <p className="mt-2 text-xs text-fg-muted">
                  Rail not reported for {unnamedRailCount} on this page.
                </p>
              ) : null}
            </div>
          ) : (
            <ChartCard title="By rail (this page)">
              <p className="py-3 text-sm text-fg-muted">
                Rail not reported for the settlements on this page.
              </p>
            </ChartCard>
          )}
        </div>
      ) : null}
      {hasData && state.status !== 'loading' && state.status !== 'empty' ? (
        <div className="mb-3"><DataStateView state={state} onRetry={load} /></div>
      ) : null}
      {state.status === 'loading' && !hasData ? (
        <SkeletonTable cols={8} />
      ) : !hasData ? (
        <DataStateView state={state} onRetry={load} />
      ) : null}

      {hasData ? (
        <>
          <ExportShareBar filename="settlements.csv" headers={['reference','institution','rail','corridor','amount (minor)','currency','status','created']} rows={items.map((r) => [r.id, institutionName(r.institutionId), r.rail || 'Not reported', r.corridor || 'Not reported', r.amountMinor, r.currency, r.status, r.createdAt ?? ''])} />
          <div >
          <LedgerTable label="Settlements">
            <thead>
              <tr>
                <th scope="col">Reference</th>
              <th scope="col">Institution</th>
              <th scope="col">Rail</th>
              <th scope="col">Corridor</th>
              <th scope="col" className="num">Amount</th>
              <th scope="col">FX / fees</th>
              <th scope="col">Status</th>
              <th scope="col">Created</th>
              </tr>
            </thead>
            <tbody>
              {items.map((row) => (
                <tr key={row.id}>
                  <td>
                    <Link className="font-mono text-accent-text underline" to={`/settlements/${encodeURIComponent(row.id)}`} title={row.id}>
                      {shortId(row.id)}
                    </Link>
                  </td>
                  <td>{institutionName(row.institutionId)}</td>
                  <td>{row.rail ? railLabel(row.rail) : <span className="text-fg-muted">{isInternalSettlement(row) ? 'No rail — internal' : 'Not reported'}</span>}</td>
                  <td>{row.corridor || <span className="text-fg-muted">{isInternalSettlement(row) ? 'No corridor — internal' : 'Not reported'}</span>}</td>
                  <td>
                    <Money amountMinor={row.amountMinor} currency={row.currency} />
                  </td>
                  <td>
                    {row.fx && (row.fx.fromCurrency || row.fx.toCurrency || row.fx.rate || row.fx.quoteId) ? (
                      <span className="block text-xs">
                        FX
                        {row.fx.fromCurrency || row.fx.toCurrency
                          ? ` ${row.fx.fromCurrency ?? '?'}→${row.fx.toCurrency ?? '?'}`
                          : ''}
                        {row.fx.rate ? ` @ ${row.fx.rate}` : ''}
                        {row.fx.quoteId ? ` (quote ${shortId(row.fx.quoteId)})` : ''}
                      </span>
                    ) : (
                      <span className="block text-xs text-fg-muted">{fxAbsenceLabel(row)}</span>
                    )}
                    {row.fees && row.fees.amountMinor != null ? (
                      <span className="block text-xs">
                        Fee <Money amountMinor={row.fees.amountMinor} currency={row.fees.currency ?? row.currency} />
                        {row.fees.scheduleId ? ` (schedule ${shortId(row.fees.scheduleId)})` : ''}
                      </span>
                    ) : (
                      <span className="block text-xs text-fg-muted">{feeAbsenceLabel(row)}</span>
                    )}
                  </td>
                  <td>
                    {row.status ? <StatusBadge status={row.status}>{plainStatusLabel(row.status)}</StatusBadge> : '—'}
                  </td>
                  <td>{formatLagosTime(row.createdAt) ?? '—'}</td>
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
    </>
  )
}
