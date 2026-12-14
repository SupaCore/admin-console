import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Alert, Button, Card, Input, Table } from '@heroui/react'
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
} from '../components/ui'
import RefreshBar from '../components/RefreshBar'
import {
  fetchBreakDetail,
  fetchBreaks,
  newIdempotencyKey,
  resolveBreak,
  type PageInfo,
  type ReconciliationBreak,
  type ReconciliationBreakDetail,
} from '../api'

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
        <Table aria-label={title}>
          <Table.Content>
            <Table.Header>
              <Table.Column isRowHeader>Field</Table.Column>
              <Table.Column>Value</Table.Column>
            </Table.Header>
            <Table.Body>
              {entries.map(([key, value]) => (
                <Table.Row key={key}>
                  <Table.Cell>{key}</Table.Cell>
                  <Table.Cell>
                    {typeof value === 'number' && key.toLowerCase().includes('minor') ? (
                      <Money amountMinor={value} currency={(side.currency as string) ?? 'NGN'} />
                    ) : (
                      <span className="font-mono text-xs">{String(value ?? '—')}</span>
                    )}
                  </Table.Cell>
                </Table.Row>
              ))}
            </Table.Body>
          </Table.Content>
        </Table>
      )}
    </div>
  )
}

export default function Reconciliation() {
  const [searchParams, setSearchParams] = useSearchParams()
  const [state, setState] = useState<DataState>({ status: 'loading' })
  const [items, setItems] = useState<ReconciliationBreak[]>([])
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

  const filters = useMemo(
    () => ({
      status: searchParams.get('status') ?? undefined,
      rail: searchParams.get('rail') ?? undefined,
      batchId: searchParams.get('batchId') ?? undefined,
      settlementId: searchParams.get('settlementId') ?? undefined,
    }),
    [searchParams],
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

  const load = useCallback(() => {
    const started = Date.now()
    setLoading(true)
    setState({ status: 'loading' })
    setLoaded(false)
    fetchBreaks(filters, { page: pageNumber, pageSize })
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
            title: 'No reconciliation breaks match',
            description:
              'No breaks match these filters. An empty list means nothing is currently unreconciled under these filters — it is not a claim that all money reconciles.',
          })
        }
      })
      .catch((error: unknown) => {
        setLoading(false)
        setState(stateForError(error))
      })
  }, [filters, pageNumber, pageSize])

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

  const hasData = loaded && items.length > 0

  return (
    <>
      <PageHeader
        title="Reconciliation — breaks"
        description="Breaks list: internal ID ↔ rail reference ↔ batch, variance amount, age, status. The detail shows both sides compared — rail report vs ledger/settlement — not a caller-supplied diff."
      />
      <RefreshBar lastUpdated={lastUpdated} fetchMs={fetchMs} loading={loading} onRefresh={load} />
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
        <FilterField label="Batch ID">
          <Input aria-label="Batch ID filter" value={filters.batchId ?? ''} onChange={(e) => setFilter('batchId', e.target.value)} />
        </FilterField>
        <FilterField label="Settlement ID">
          <Input aria-label="Settlement ID filter" value={filters.settlementId ?? ''} onChange={(e) => setFilter('settlementId', e.target.value)} />
        </FilterField>
      </FilterBar>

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
          <Table aria-label="Reconciliation breaks">
            <Table.Content>
              <Table.Header>
                <Table.Column isRowHeader>Break ID</Table.Column>
                <Table.Column>Settlement</Table.Column>
                <Table.Column>Rail reference</Table.Column>
                <Table.Column>Batch</Table.Column>
                <Table.Column>Variance</Table.Column>
                <Table.Column>Age (days)</Table.Column>
                <Table.Column>Status</Table.Column>
                <Table.Column>Detail</Table.Column>
              </Table.Header>
              <Table.Body>
                {items.map((row) => (
                  <Table.Row key={row.breakId}>
                    <Table.Cell>
                      <span className="font-mono">{row.breakId}</span>
                    </Table.Cell>
                    <Table.Cell>
                      {row.settlementId ? (
                        <Link className="font-mono text-accent underline" to={`/settlements/${encodeURIComponent(row.settlementId)}`}>
                          {row.settlementId}
                        </Link>
                      ) : (
                        '—'
                      )}
                    </Table.Cell>
                    <Table.Cell>{row.railReference ?? '—'}</Table.Cell>
                    <Table.Cell>{row.batchId ?? '—'}</Table.Cell>
                    <Table.Cell>
                      {row.varianceMinor === null || row.varianceMinor === undefined ? (
                        <span className="text-fg-muted">unavailable</span>
                      ) : (
                        <Money amountMinor={row.varianceMinor} currency={row.currency ?? 'NGN'} />
                      )}
                    </Table.Cell>
                    <Table.Cell>{row.ageDays ?? '—'}</Table.Cell>
                    <Table.Cell>
                      {row.status ? <StatusBadge status={row.status} /> : '—'}
                    </Table.Cell>
                    <Table.Cell>
                      <Button variant="secondary" size="sm" onPress={() => openDetail(row.breakId)}>
                        Compare sides
                      </Button>
                    </Table.Cell>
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

      {selectedId ? (
        <Card className="mt-4 border border-line bg-canvas-elevated">
          <Card.Header>
            <Card.Title>Break {selectedId} — both sides</Card.Title>
          </Card.Header>
          <Card.Content className="flex flex-col gap-4">
            {detailState ? <DataStateView state={detailState} /> : null}
            {detail ? (
              <>
                <div className="grid gap-4 md:grid-cols-2">
                  <SideTable title="Rail side (rail report)" side={detail.railSide} />
                  <SideTable title="Ledger side (ledger / settlement)" side={detail.ledgerSide} />
                </div>
                <p className="text-sm text-fg-muted">
                  Variance:{' '}
                  {detail.varianceMinor === null || detail.varianceMinor === undefined ? (
                    'unavailable'
                  ) : (
                    <Money amountMinor={detail.varianceMinor} currency={detail.currency ?? 'NGN'} />
                  )}{' '}
                  · Status: {detail.status}
                  {detail.auditRecordIds && detail.auditRecordIds.length > 0
                    ? ` · Audit records: ${detail.auditRecordIds.join(', ')}`
                    : ''}
                </p>
                {detail.status !== 'resolved' ? (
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
                          Resolving writes an audit record (E30). It does not edit
                          the rail report or the ledger — a real difference is
                          explained here, never overwritten.
                        </Alert.Description>
                      </Alert.Content>
                    </Alert>
                  </div>
                ) : null}
              </>
            ) : null}
          </Card.Content>
        </Card>
      ) : null}
    </>
  )
}
