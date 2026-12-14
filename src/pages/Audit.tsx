import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Button, Card, Input, Table } from '@heroui/react'
import { ListBox, Select } from '../components/ui/Select'
import {
  DataStateView,
  FilterBar,
  FilterField,
  PageHeader,
  PaginationControls,
  SkeletonTable,
  StatusBadge,
  stateForError,
  type DataState,
} from '../components/ui'
import RefreshBar from '../components/RefreshBar'
import {
  downloadAuditExport,
  fetchAudit,
  type AuditExportFormat,
  type AuditRecord,
  type PageInfo,
} from '../api'
import { formatLagosTime } from '../lib/money'
import { plainAction, plainActor, shortId, useInstitutionNames } from './wave5-plain'

/**
 * Audit trail (`/audit`) — Wave 5.
 *
 * Who did what, name first, in plain language. Append-only: nothing
 * here can be edited or deleted, and denied attempts are recorded
 * too. IDs live in the row detail. Export (CSV or regulator JSON)
 * matches the filtered list exactly and is itself audited.
 */
export default function Audit() {
  const institutionName = useInstitutionNames()
  const [selected, setSelected] = useState<AuditRecord | null>(null)
  const [state, setState] = useState<DataState>({ status: 'loading' })
  const [loading, setLoading] = useState(true)
  const [items, setItems] = useState<AuditRecord[]>([])
  const [page, setPage] = useState<PageInfo>({ page: 1, pageSize: 25, totalItems: 0, totalPages: 0 })
  const [pageNumber, setPageNumber] = useState(1)
  const [pageSize, setPageSize] = useState(25)
  const [loaded, setLoaded] = useState(false)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [fetchMs, setFetchMs] = useState<number | null>(null)
  const [actorFilter, setActorFilter] = useState('')
  // Deep links (e.g. Treasury audit history ?action=treasury.fund) seed
  // the action filter; the operator can still change it.
  const [searchParams] = useSearchParams()
  const [actionFilter, setActionFilter] = useState(searchParams.get('action') ?? '')
  const [resultFilter, setResultFilter] = useState('')
  const [fromFilter, setFromFilter] = useState('')
  const [toFilter, setToFilter] = useState('')

  const load = useCallback(() => {
    const started = Date.now()
    setLoading(true)
    setState({ status: 'loading' })
    setLoaded(false)
    fetchAudit(
      {
        actorId: actorFilter || undefined,
        action: actionFilter || undefined,
        result: resultFilter || undefined,
        from: fromFilter || undefined,
        to: toFilter || undefined,
      },
      { page: pageNumber, pageSize },
    )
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
            title: 'No audit records',
            description: 'No records match these filters. The trail is append-only — nothing is deleted or edited here.',
          })
        }
      })
      .catch((error: unknown) => {
        setLoading(false)
        setState(stateForError(error))
      })
  }, [actorFilter, actionFilter, resultFilter, fromFilter, toFilter, pageNumber, pageSize])

  useEffect(() => {
    load()
  }, [load])

  // E90 export — backend-generated, deterministic.
  const [exportFormat, setExportFormat] = useState<AuditExportFormat>('csv')
  const [exportState, setExportState] = useState<DataState | null>(null)
  const [exportResult, setExportResult] = useState<string | null>(null)

  const runExport = () => {
    setExportState({ status: 'loading' })
    setExportResult(null)
    downloadAuditExport(exportFormat, {
      actorId: actorFilter || undefined,
      action: actionFilter || undefined,
      result: resultFilter || undefined,
      from: fromFilter || undefined,
      to: toFilter || undefined,
    })
      .then(({ blob, filename }) => {
        const url = URL.createObjectURL(blob)
        const anchor = document.createElement('a')
        anchor.href = url
        anchor.download = filename
        anchor.click()
        URL.revokeObjectURL(url)
        setExportState(null)
        setExportResult(
          `Export downloaded (${filename}). The export itself has been recorded in the trail.`,
        )
      })
      .catch((error: unknown) => {
        setExportState(stateForError(error))
      })
  }

  const hasData = loaded && items.length > 0

  return (
    <>
      <PageHeader
        title="Audit trail"
        description="Who did what, and whether it was allowed. This record cannot be edited or deleted — denied attempts are recorded too."
      />
      <RefreshBar lastUpdated={lastUpdated} fetchMs={fetchMs} loading={loading} onRefresh={load} />

      <FilterBar>
        <FilterField label="Actor">
          <Input aria-label="Actor ID filter" value={actorFilter} onChange={(e) => setActorFilter(e.target.value)} placeholder="Actor ID or email" />
        </FilterField>
        <FilterField label="Action">
          <Input aria-label="Action filter" value={actionFilter} onChange={(e) => setActionFilter(e.target.value)} placeholder="e.g. settlement.initiated" />
        </FilterField>
        <FilterField label="Result">
          <Select
            aria-label="Result filter"
            selectedKey={resultFilter}
            onSelectionChange={(key) => setResultFilter(key == null ? '' : String(key))}
          >
            <Select.Trigger>
              <Select.Value />
              <Select.Indicator />
            </Select.Trigger>
            <Select.Popover>
              <ListBox>
                {['', 'success', 'denied', 'failed'].map((s) => (
                  <ListBox.Item key={s} id={s}>
                    {s === '' ? 'All results' : s}
                  </ListBox.Item>
                ))}
              </ListBox>
            </Select.Popover>
          </Select>
        </FilterField>
        <FilterField label="From (date)">
          <Input aria-label="From date filter" type="date" value={fromFilter} onChange={(e) => setFromFilter(e.target.value)} />
        </FilterField>
        <FilterField label="To (date)">
          <Input aria-label="To date filter" type="date" value={toFilter} onChange={(e) => setToFilter(e.target.value)} />
        </FilterField>
      </FilterBar>

      <Card className="mb-4 border border-line bg-canvas-elevated">
        <Card.Header>
          <Card.Title>Export</Card.Title>
        </Card.Header>
        <Card.Content className="flex flex-col gap-3">
          <p className="text-sm text-fg-muted">
            Download exactly the records matching the filters above, as CSV or regulator JSON.
            The export itself is recorded in the trail.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex flex-col gap-1 text-sm text-fg-muted">
              Format
              <Select
                aria-label="Export format"
                selectedKey={exportFormat}
                onSelectionChange={(key) => setExportFormat((key == null ? 'csv' : String(key)) as AuditExportFormat)}
              >
                <Select.Trigger>
                  <Select.Value />
                  <Select.Indicator />
                </Select.Trigger>
                <Select.Popover>
                  <ListBox>
                    <ListBox.Item key="csv" id="csv">
                      CSV
                    </ListBox.Item>
                    <ListBox.Item key="regulator" id="regulator">
                      Regulator JSON
                    </ListBox.Item>
                  </ListBox>
                </Select.Popover>
              </Select>
            </label>
            <Button variant="primary" size="sm" onPress={runExport}>
              Download export
            </Button>
          </div>
          {exportState ? <DataStateView state={exportState} /> : null}
          {exportResult ? <p className="text-sm text-fg">{exportResult}</p> : null}
        </Card.Content>
      </Card>

      {state.status === 'error' ||
      state.status === 'forbidden' ||
      state.status === 'not-found' ||
      state.status === 'unavailable' ||
      state.status === 'not-configured' ? (
        <DataStateView state={state} onRetry={load} />
      ) : loading && !loaded ? (
        <SkeletonTable cols={9} />
      ) : !hasData ? (
        <DataStateView state={state} onRetry={load} />
      ) : null}

      {hasData ? (
        <>
          <div className="overflow-hidden rounded-[var(--radius-panel)] border border-line bg-canvas-elevated">
          <Table aria-label="Audit trail">
            <Table.Content>
            <Table.Header>
              <Table.Column isRowHeader>Who</Table.Column>
              <Table.Column>What</Table.Column>
              <Table.Column>Institution</Table.Column>
              <Table.Column>Target</Table.Column>
              <Table.Column>Result</Table.Column>
              <Table.Column>When</Table.Column>
              <Table.Column>Detail</Table.Column>
            </Table.Header>
            <Table.Body>
              {items.map((row) => (
                <Table.Row key={row.recordId}>
                  <Table.Cell>
                    {plainActor(row.actorId)}
                    <span className="block text-xs text-fg-muted">
                      {row.actorRole ?? 'no role recorded'}
                      {row.actorId && row.actorId.includes('@') ? ` · ${row.actorId}` : ''}
                    </span>
                  </Table.Cell>
                  <Table.Cell>
                    {plainAction(row.action)}
                    {row.reason ? (
                      <span className="block text-xs text-fg-muted">{row.reason}</span>
                    ) : null}
                  </Table.Cell>
                  <Table.Cell>{institutionName(row.institutionId)}</Table.Cell>
                  <Table.Cell>
                    {row.targetType ? row.targetType.replace(/[-_]+/g, ' ') : '—'}
                    {row.targetId ? (
                      <span className="font-mono" title={row.targetId}> {shortId(row.targetId)}</span>
                    ) : null}
                  </Table.Cell>
                  <Table.Cell>
                    {row.result ? <StatusBadge status={row.result} /> : '—'}
                  </Table.Cell>
                  <Table.Cell>{formatLagosTime(row.createdAt) ?? '—'}</Table.Cell>
                  <Table.Cell>
                    <Button variant="secondary" size="sm" onPress={() => setSelected(row)}>
                      View
                    </Button>
                  </Table.Cell>
                </Table.Row>
              ))}
            </Table.Body>
            </Table.Content>
          </Table>
          </div>
          {selected ? (
            <Card className="mt-4 border border-line bg-canvas-elevated">
              <Card.Header>
                <Card.Title>{plainAction(selected.action)} — detail</Card.Title>
              </Card.Header>
              <Card.Content className="flex flex-col gap-1 text-sm">
                <p>Who: {plainActor(selected.actorId)} ({selected.actorRole ?? 'no role recorded'})</p>
                <p>Actor ID: <span className="font-mono">{selected.actorId ?? '—'}</span></p>
                <p>Action code: <span className="font-mono">{selected.action}</span></p>
                <p>
                  Target: {selected.targetType ?? '—'}{' '}
                  <span className="font-mono">{selected.targetId ?? ''}</span>
                </p>
                <p>Result: {selected.result}</p>
                {selected.reason ? <p>Reason: {selected.reason}</p> : null}
                <p>Record ID: <span className="font-mono">{selected.recordId}</span></p>
                <p>Request ID: <span className="font-mono">{selected.requestId ?? '—'}</span></p>
                <p>When: {formatLagosTime(selected.createdAt) ?? '—'}</p>
                <div>
                  <Button variant="secondary" size="sm" onPress={() => setSelected(null)}>
                    Close detail
                  </Button>
                </div>
              </Card.Content>
            </Card>
          ) : null}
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
