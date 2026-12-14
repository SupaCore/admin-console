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

/**
 * A18 Audit trail (`/audit`) — Phase A4.
 *
 * Append-only list: actor, institution, action, target, timestamp, result.
 * Filter, export. No delete, no edit — there is no delete/edit UI and no
 * endpoint is called for one. Denied (403) attempts appear as denied
 * attempts in the trail.
 *
 * Endpoint status: E88 (list) is MISSING (B-24) — the page calls it and
 * renders the backend's honest 404 until it lands. E90 (export) EXISTS:
 * deterministic CSV + regulator JSON, backend-generated, sorted timestamp
 * ascending then recordId, so the export matches the list exactly for the
 * same filters. The export itself is audited (`admin.audit.exported`).
 */
export default function Audit() {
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
          `Export downloaded (${filename}, ${exportFormat}). The export itself is audited (admin.audit.exported).`,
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
        description="Append-only list: actor, institution, action, target, timestamp, result. Filter, export. No delete, no edit. Denied (403) attempts appear as denied attempts."
      />
      <RefreshBar lastUpdated={lastUpdated} fetchMs={fetchMs} loading={loading} onRefresh={load} />

      <FilterBar>
        <FilterField label="Actor ID">
          <Input aria-label="Actor ID filter" value={actorFilter} onChange={(e) => setActorFilter(e.target.value)} placeholder="actor id" />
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
          <Card.Title>Export (E90 — backend-generated)</Card.Title>
        </Card.Header>
        <Card.Content className="flex flex-col gap-3">
          <p className="text-sm text-fg-muted">
            Deterministic export for the filters above: CSV (fixed columns) or regulator JSON (same
            rows + export metadata). Sorted timestamp ascending, then recordId — the export matches
            the list exactly for the same filters.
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
              <Table.Column isRowHeader>Record</Table.Column>
              <Table.Column>Actor</Table.Column>
              <Table.Column>Role</Table.Column>
              <Table.Column>Institution</Table.Column>
              <Table.Column>Action</Table.Column>
              <Table.Column>Target</Table.Column>
              <Table.Column>Result</Table.Column>
              <Table.Column>Request</Table.Column>
              <Table.Column>Created</Table.Column>
            </Table.Header>
            <Table.Body>
              {items.map((row) => (
                <Table.Row key={row.recordId}>
                  <Table.Cell>
                    <span className="font-mono">{row.recordId}</span>
                  </Table.Cell>
                  <Table.Cell>{row.actorId}</Table.Cell>
                  <Table.Cell>{row.actorRole ?? '—'}</Table.Cell>
                  <Table.Cell>{row.institutionId ?? '—'}</Table.Cell>
                  <Table.Cell>
                    <span className="font-mono">{row.action}</span>
                  </Table.Cell>
                  <Table.Cell>
                    <span className="font-mono">
                      {row.targetType ?? '—'}
                      {row.targetId ? `:${row.targetId}` : ''}
                    </span>
                  </Table.Cell>
                  <Table.Cell>
                    {row.result ? <StatusBadge status={row.result} /> : '—'}
                  </Table.Cell>
                  <Table.Cell>
                    <span className="font-mono">{row.requestId ?? '—'}</span>
                  </Table.Cell>
                  <Table.Cell>{formatLagosTime(row.createdAt) ?? '—'}</Table.Cell>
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
    </>
  )
}
