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
  fetchSettlements,
  initiateSettlement,
  isUuid,
  newIdempotencyKey,
  type SettlementFilters,
  type SettlementSummary,
} from '../api'
import { formatLagosTime, minorDigitsFor } from '../lib/money'
import { shortId, useInstitutionNames, useInstitutionOptions } from './wave5-plain'
import type { PageInfo } from '../api'
import { BreakdownDonut, ExportShareBar, useLatestRequest } from './waveC'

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
const STATUS_OPTIONS = ['', 'pending', 'accepted', 'confirmed', 'failed', 'reversed', 'cancelled']
const SORT_OPTIONS = [
  { value: 'createdAt:desc', label: 'Created — newest first' },
  { value: 'createdAt:asc', label: 'Created — oldest first' },
]

function filtersFromParams(params: URLSearchParams): SettlementFilters {
  const pick = (key: string) => params.get(key) ?? undefined
  return {
    status: pick('status'),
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
        setLoaded(true)
        setLoading(false)
        setLastUpdated(new Date())
        setFetchMs(Date.now() - started)
        if (result.items.length === 0) {
          setState({
            status: 'empty',
            title: 'No settlements match',
            description: 'No settlements match these filters. Clear a filter or widen the date range.',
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
  const [initForm, setInitForm] = useState({ institutionId: '', amount: '', currency: 'NGN', assetClass: 'fiat', assetId: '', fromAccountId: '', toAccountId: '' })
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
    const digits = minorDigitsFor(initForm.currency || 'NGN')
    const [major, minor = ''] = text.split('.')
    if (minor.length > digits) return null
    const value = Number(major) * 10 ** digits + Number(minor.padEnd(digits, '0') || '0')
    return Number.isSafeInteger(value) && value > 0 ? value : null
  }

  const validateInitiate = (): string | null => {
    if (!initForm.institutionId || amountMinor() === null || !initForm.currency) {
      return `Institution, a positive amount (in ${initForm.currency || 'NGN'}, e.g. 1,250.00 without the comma), and a currency are required.`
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
        currency: initForm.currency,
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
                  Sandbox only — no production money moves through Admin. You will review the exact
                  values before anything is submitted.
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
                      <Select.Value />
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
                currency={initForm.currency || 'NGN'}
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
                  <Money amountMinor={amountMinor() ?? 0} currency={initForm.currency || 'NGN'} /> —{' '}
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
              <div>
                <Button variant="primary" size="sm" onPress={reviewInitiate}>Review &amp; confirm</Button>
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
        <FilterField label="Corridor">
          <Input aria-label="Corridor filter" value={filters.corridor ?? ''} onChange={(e) => setFilter('corridor', e.target.value)} />
        </FilterField>
        <FilterField label="Institution (by name)">
          {institutionOptions.length > 0 ? (
            <Select
              aria-label="Institution filter"
              selectedKey={filters.institutionId ?? ''}
              onSelectionChange={(key) => setFilter('institutionId', key == null ? '' : String(key))}
            >
              <Select.Trigger>
                <Select.Value />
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
        <FilterField label="From (date)">
          <Input aria-label="From date filter" type="date" value={filters.from ?? ''} onChange={(e) => setFilter('from', e.target.value)} />
        </FilterField>
        <FilterField label="To (date)">
          <Input aria-label="To date filter" type="date" value={filters.to ?? ''} onChange={(e) => setFilter('to', e.target.value)} />
        </FilterField>
        <FilterField label="Search reference or ID">
          <Input aria-label="Idempotency key or ID filter" value={filters.q ?? ''} onChange={(e) => setFilter('q', e.target.value)} />
        </FilterField>
        <FilterField label="Sort">
          <Select
            aria-label="Sort order"
            selectedKey={sort}
            onSelectionChange={(key) => setSort(key == null ? 'createdAt:desc' : String(key))}
          >
            <Select.Trigger>
              <Select.Value />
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
          <MetricCard label="Matching settlements" value={page.totalItems} hint="Across all pages" />
          <MetricCard label="On this page" value={items.length} />
          <MetricCard label="Failed on this page" value={items.filter((r) => (r.status ?? '').toLowerCase() === 'failed').length} hint="Need action" />
          <MetricCard label="Completed on this page" value={items.filter((r) => ['completed','confirmed'].includes((r.status ?? '').toLowerCase())).length} />
        </MetricsRow>
      ) : null}
      {loaded ? (
        <p className="mb-3 text-sm text-fg-muted">
          {page.totalItems} settlement{page.totalItems === 1 ? '' : 's'} match these filters.
        </p>
      ) : null}

      {hasData ? (
        <div className="mb-4 grid gap-4 lg:grid-cols-2">
          <BreakdownDonut title="Settlements shown by status" rows={items} labelOf={(r) => (r.status ?? 'unknown').toLowerCase()} centreLabel="shown" hrefFor={(label) => `/settlements?status=${encodeURIComponent(label)}`} />
          <BreakdownDonut title="Settlements shown by rail" rows={items} labelOf={(r) => r.rail || 'no rail'} centreLabel="shown" />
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
          <ExportShareBar filename="settlements.csv" headers={['reference','institution','rail','corridor','amount (minor)','currency','status','created']} rows={items.map((r) => [r.id, institutionName(r.institutionId), r.rail, r.corridor, r.amountMinor, r.currency, r.status, r.createdAt ?? ''])} />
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
                  <td>{row.rail}</td>
                  <td>{row.corridor}</td>
                  <td>
                    <Money amountMinor={row.amountMinor} currency={row.currency} />
                  </td>
                  <td>
                    {row.fx ? (
                      <span className="block text-xs">
                        FX {row.fx.fromCurrency}→{row.fx.toCurrency}
                        {row.fx.rate ? ` @ ${row.fx.rate}` : ''}
                        {row.fx.quoteId ? ` (${row.fx.quoteId})` : ''}
                      </span>
                    ) : (
                      <span className="text-xs text-fg-muted">no FX</span>
                    )}
                    {row.fees ? (
                      <span className="block text-xs">
                        Fee <Money amountMinor={row.fees.amountMinor} currency={row.fees.currency ?? row.currency} />
                        {row.fees.scheduleId ? ` (${row.fees.scheduleId})` : ''}
                      </span>
                    ) : (
                      <span className="block text-xs text-fg-muted">no fees</span>
                    )}
                  </td>
                  <td>
                    {row.status ? <StatusBadge status={row.status} /> : '—'}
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
