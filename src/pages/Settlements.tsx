import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {Alert, Button, Card, Input, Table} from '@heroui/react'
import { ListBox, Select } from '../components/ui/Select'
import {
  DataStateView,
  Money,
  PageHeader,
  PaginationControls,
  stateForError,
  type DataState,
} from '../components/ui'
import {
  fetchSettlements,
  initiateSettlement,
  isUuid,
  newIdempotencyKey,
  type SettlementFilters,
  type SettlementSummary,
} from '../api'
import { formatLagosTime } from '../lib/money'
import type { PageInfo } from '../api'

/**
 * A2 Settlements list (`/settlements`) — Phase A1.
 *
 * Calls E04 `GET /api/v1/admin/settlements` with filters (status, rail,
 * corridor, institution, date, idempotency key `q`), pagination (pageSize
 * 25 default, max 100) and sorting. FX/fee breakdowns render exactly as the
 * backend returns them — the frontend never calculates FX, fees or totals.
 * Filters live in the URL so Overview links (`/settlements?status=failed`)
 * land on the filtered list.
 *
 * Initiate (sandbox only, E08) lives here as a confirm-gated form: the
 * operator fills the form, reviews the exact values, then confirms. A fresh
 * `Idempotency-Key` is generated for each submission, so two distinct
 * submissions never share a key.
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

function FilterField({ label, ariaLabel, value, onChange, placeholder }: {
  label: string
  ariaLabel?: string
  value: string
  onChange: (value: string) => void
  placeholder?: string
}) {
  return (
    <label className="flex flex-col gap-1 text-sm text-fg-muted">
      {label}
      <Input
        aria-label={ariaLabel ?? label}
        value={value}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  )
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

  const load = useCallback(() => {
    setState({ status: 'loading' })
    setLoaded(false)
    fetchSettlements(filters, { page: pageNumber, pageSize, sort })
      .then((result) => {
        setItems(result.items)
        setPage(result.page)
        setLoaded(true)
        if (result.items.length === 0) {
          setState({
            status: 'empty',
            title: 'No settlements match',
            description: 'No settlements match these filters. Clear a filter or widen the date range.',
          })
        }
      })
      .catch((error: unknown) => {
        setState(stateForError(error))
      })
  }, [filters, pageNumber, pageSize, sort])

  useEffect(() => {
    load()
  }, [load])

  // Initiate form (sandbox only, E08) — confirm-gated, a fresh idempotency key per submission.
  const [showInitiate, setShowInitiate] = useState(false)
  const [initForm, setInitForm] = useState({ institutionId: '', amountMinor: '', currency: 'NGN', assetClass: 'fiat', assetId: '', fromAccountId: '', toAccountId: '' })
  const [initConfirm, setInitConfirm] = useState(false)
  const [initState, setInitState] = useState<DataState | null>(null)
  const [initResult, setInitResult] = useState<string | null>(null)

  // Shared by the Review step and the Confirm submit: the institution
  // field used to accept any non-empty string, so an operator could type
  // the institution NAME ("harness") and only learn server-side that the
  // backend needs the institution UUID (walkthrough Step 10). The UUID
  // check runs here, before anything is sent — and before the confirm
  // panel opens, so the error surfaces at Review, not only at Confirm.
  const validateInitiate = (): string | null => {
    const amountMinor = Number(initForm.amountMinor)
    if (!initForm.institutionId || !Number.isInteger(amountMinor) || amountMinor <= 0 || !initForm.currency) {
      return 'Institution, a positive whole minor-unit amount, and a currency are required.'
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
    const amountMinor = Number(initForm.amountMinor)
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
        amount: amountMinor,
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
        description="Filterable list: status, rail, corridor, institution, date, idempotency key. Amounts are exact minor units; FX/fee breakdowns are shown exactly as the backend returns them."
        actions={
          <Button variant="primary" size="sm" onPress={() => setShowInitiate((v) => !v)}>
            {showInitiate ? 'Close initiate form' : 'Initiate settlement (sandbox)'}
          </Button>
        }
      />
      {showInitiate ? (
        <Card className="mb-4 border border-line bg-canvas-elevated">
          <Card.Header>
            <Card.Title>Initiate settlement — sandbox only</Card.Title>
          </Card.Header>
          <Card.Content className="flex flex-col gap-3">
            <Alert>
              <Alert.Indicator />
              <Alert.Content>
                <Alert.Title>Sandbox only</Alert.Title>
                <Alert.Description>
                  This submits through E08 (`POST /api/v1/settlements`) against the sandbox. No
                  production money moves through Admin in v1. A fresh Idempotency-Key is generated
                  for each submission, so two distinct submissions never share a key.
                </Alert.Description>
              </Alert.Content>
            </Alert>
            <div className="grid gap-3 md:grid-cols-2">
              <FilterField label="Institution ID" value={initForm.institutionId} onChange={(v) => setInitForm({ ...initForm, institutionId: v })} placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx" />
              <FilterField label="Amount (minor units, whole number)" value={initForm.amountMinor} onChange={(v) => setInitForm({ ...initForm, amountMinor: v })} placeholder="e.g. 125000 (= NGN 1,250.00)" />
              <FilterField label="Currency" value={initForm.currency} onChange={(v) => setInitForm({ ...initForm, currency: v })} />
              <FilterField label="Asset class" value={initForm.assetClass} onChange={(v) => setInitForm({ ...initForm, assetClass: v })} />
              <FilterField label="Asset ID (optional)" value={initForm.assetId} onChange={(v) => setInitForm({ ...initForm, assetId: v })} />
              <FilterField label="From Account ID" value={initForm.fromAccountId} onChange={(v) => setInitForm({ ...initForm, fromAccountId: v })} placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx" />
              <FilterField label="To Account ID" value={initForm.toAccountId} onChange={(v) => setInitForm({ ...initForm, toAccountId: v })} placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx" />
            </div>
            {initConfirm ? (
              <div className="flex flex-col gap-2">
                <p className="text-sm">
                  Confirm sandbox initiation: <span className="font-mono">{initForm.institutionId}</span> —{' '}
                  <Money amountMinor={Number(initForm.amountMinor)} currency={initForm.currency || 'NGN'} /> —{' '}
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
          </Card.Content>
        </Card>
      ) : null}
      {initResult ? <p className="mb-4 text-sm text-fg">{initResult}</p> : null}

      <Card className="mb-4 border border-line bg-canvas-elevated">
        <Card.Content className="grid gap-3 md:grid-cols-3">
          <label className="flex flex-col gap-1 text-sm text-fg-muted">
            Status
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
          </label>
          <FilterField label="Rail" value={filters.rail ?? ''} onChange={(v) => setFilter('rail', v)} />
          <FilterField label="Corridor" value={filters.corridor ?? ''} onChange={(v) => setFilter('corridor', v)} />
          <FilterField label="Institution ID" ariaLabel="Institution ID filter" value={filters.institutionId ?? ''} onChange={(v) => setFilter('institutionId', v)} />
          <FilterField label="From (date)" value={filters.from ?? ''} onChange={(v) => setFilter('from', v)} placeholder="2026-11-01" />
          <FilterField label="To (date)" value={filters.to ?? ''} onChange={(v) => setFilter('to', v)} placeholder="2026-11-27" />
          <FilterField label="Idempotency key / ID (q)" value={filters.q ?? ''} onChange={(v) => setFilter('q', v)} />
          <label className="flex flex-col gap-1 text-sm text-fg-muted">
            Sort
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
          </label>
        </Card.Content>
      </Card>

      {state.status === 'loading' ? (
        <DataStateView state={state} />
      ) : !hasData ? (
        <DataStateView state={state} onRetry={load} />
      ) : null}

      {hasData ? (
        <>
          <Table aria-label="Settlements">
            <Table.Content>
            <Table.Header>
              <Table.Column isRowHeader>ID</Table.Column>
              <Table.Column>Institution</Table.Column>
              <Table.Column>Rail</Table.Column>
              <Table.Column>Corridor</Table.Column>
              <Table.Column>Amount</Table.Column>
              <Table.Column>FX / fees</Table.Column>
              <Table.Column>Status</Table.Column>
              <Table.Column>Updated</Table.Column>
            </Table.Header>
            <Table.Body>
              {items.map((row) => (
                <Table.Row key={row.id}>
                  <Table.Cell>
                    <Link className="font-mono text-accent-text underline" to={`/settlements/${encodeURIComponent(row.id)}`}>
                      {row.id}
                    </Link>
                  </Table.Cell>
                  <Table.Cell>{row.institutionId}</Table.Cell>
                  <Table.Cell>{row.rail}</Table.Cell>
                  <Table.Cell>{row.corridor}</Table.Cell>
                  <Table.Cell>
                    <Money amountMinor={row.amountMinor} currency={row.currency} />
                  </Table.Cell>
                  <Table.Cell>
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
                  </Table.Cell>
                  <Table.Cell>{row.status}</Table.Cell>
                  <Table.Cell>{formatLagosTime(row.updatedAt) ?? '—'}</Table.Cell>
                </Table.Row>
              ))}
            </Table.Body>
            </Table.Content>
          </Table>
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
