import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Button, Input } from '@heroui/react'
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
  Drawer,
  LedgerDl,
  LedgerSection,
  LedgerTable,
  MetricCard,
  MetricsRow,
} from '../components/ui'
import RefreshBar from '../components/RefreshBar'
import {
  downloadAuditExport,
  fetchAudit,
  type AuditExportFormat,
  type AuditRecord,
  type ListSummary,
  type PageInfo,
} from '../api'
import { formatLagosTime } from '../lib/money'
import { groupCount, scopedCount } from '../lib/summaryCounts'
import { cleanText, plainAction, plainActor, shortId, useInstitutionNames } from './wave5-plain'
import { canonicalLabel } from '../lib/labels'

/** Person/role/target in plain words — never a raw snake_case token. */
function plainPerson(value: string | null | undefined): string {
  const name = plainActor(value)
  return /^[a-z]+(?:[-_][a-z0-9]+)+$/.test(name) ? canonicalLabel(name) : name
}
function plainWords(value: string | null | undefined, fallback: string): string {
  const text = cleanText(value)
  if (!text || text === 'undefined') return fallback
  return canonicalLabel(/^[A-Z0-9_\s-]+$/.test(text) ? text.toLowerCase() : text, fallback)
}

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
  const [listSummary, setListSummary] = useState<ListSummary | undefined>(undefined)
  const [page, setPage] = useState<PageInfo>({ page: 1, pageSize: 25, totalItems: 0, totalPages: 0 })
  const [pageNumber, setPageNumber] = useState(1)
  const [pageSize, setPageSize] = useState(25)
  const [loaded, setLoaded] = useState(false)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [fetchMs, setFetchMs] = useState<number | null>(null)
  const [actorFilter, setActorFilter] = useState('')
  const [unavailable, setUnavailable] = useState<string[]>([])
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
        setListSummary(result.meta?.summary)
        setUnavailable(result.meta?.unavailable ?? [])
        setLoaded(true)
        setLoading(false)
        setLastUpdated(new Date())
        setFetchMs(Date.now() - started)
        if (result.items.length === 0) {
          setState({
            status: 'empty',
            title: 'No audit records',
            description: 'No records match these filters.',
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
          `Export downloaded (${filename}).`,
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
      />
      <RefreshBar lastUpdated={lastUpdated} fetchMs={fetchMs} loading={loading} onRefresh={load} />
      {loaded ? (
        <MetricsRow>
          <MetricCard label="Records matching filters" value={unavailable.some((u) => u.includes('truncated')) ? `${page.totalItems.toLocaleString()}+` : page.totalItems} hint={unavailable.some((u) => u.includes('truncated')) ? 'Most recent window' : 'All pages'} />
          {(() => {
            const denied = scopedCount(
              groupCount(listSummary?.byOutcome, 'denied'),
              items.filter((r) => (r.result ?? '').toLowerCase() === 'denied').length,
            )
            const failed = scopedCount(
              groupCount(listSummary?.byOutcome, 'failed'),
              items.filter((r) => (r.result ?? '').toLowerCase() === 'failed').length,
            )
            const windowHint = listSummary?.truncated ? 'Most recent window' : 'All pages'
            return (
              <>
                <MetricCard label="Denied outcomes" value={denied.value} hint={denied.scope === 'full' ? windowHint : 'On this page'} />
                <MetricCard label="Failed outcomes" value={failed.value} hint={failed.scope === 'full' ? windowHint : 'On this page'} />
              </>
            )
          })()}
          <MetricCard label="On this page" value={items.length} />
        </MetricsRow>
      ) : null}

      {unavailable.length > 0 ? (
        <p className="mb-3 text-sm text-fg-muted" role="note">
          {unavailable.some((u) => u.toLowerCase().includes('truncated'))
            ? 'Only the most recent records are shown — narrow the dates or filters for older records.'
            : 'Some records could not be read — this list may be incomplete.'}
        </p>
      ) : null}
      <FilterBar>
        <FilterField label="Actor (name or email)">
          <Input aria-label="Actor name or email filter" value={actorFilter} onChange={(e) => setActorFilter(e.target.value)} placeholder="Name or email" />
        </FilterField>
        <FilterField label="Action">
          <Input aria-label="Action filter" value={actionFilter} onChange={(e) => setActionFilter(e.target.value)} placeholder="e.g. Settlement initiated" />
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
                    {s === '' ? 'All results' : s.charAt(0).toUpperCase() + s.slice(1)}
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

      <LedgerSection title={<>Export records</>}>
<div className="flex flex-col gap-3">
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
        </div>
      </LedgerSection>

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
          <LedgerSection title={<>Records</>}>
          <LedgerTable label="Audit trail">
            <thead>
<tr>
              <th scope="col">Who</th>
              <th scope="col">What</th>
              <th scope="col">Institution</th>
              <th scope="col">Target</th>
              <th scope="col">Outcome</th>
              <th scope="col">When</th>
              <th scope="col">Detail</th>
            </tr>
</thead>
            <tbody>
              {items.map((row) => (
                <tr key={row.recordId}>
                  <td>
                    {row.actorName?.trim() || plainPerson(row.actorId)}
                    <span className="block text-xs text-fg-muted">
                      {plainWords(row.actorRole, 'No role recorded')}
                      {row.actorEmail ? ` · ${row.actorEmail}` : row.actorId && row.actorId.includes('@') ? ` · ${row.actorId}` : ''}
                    </span>
                  </td>
                  <td>
                    {plainAction(row.action)}
                    {cleanText(row.reason) ? (
                      <details>
                        <summary className="cursor-pointer text-xs text-fg-muted">
                          {row.reason!.length > 120 ? `${row.reason!.slice(0, 120)}… Show full reason` : row.reason}
                        </summary>
                        {row.reason!.length > 120 ? <span className="block whitespace-pre-wrap break-words text-xs text-fg-muted">{row.reason}</span> : null}
                      </details>
                    ) : null}
                  </td>
                  <td>{institutionName(row.institutionId)}</td>
                  <td>
                    {plainWords(row.targetType, 'Target not reported')}
                    {row.targetId && row.targetId !== 'undefined' ? (
                      <span className="block text-xs text-fg-muted" title={row.targetId}>
                        Ref <span className="font-mono">{shortId(row.targetId)}</span>
                      </span>
                    ) : null}
                  </td>
                  <td>
                    {row.outcome || row.result ? (
                      <StatusBadge status={row.outcome ?? row.result} />
                    ) : (
                      '—'
                    )}
                  </td>
                  <td>{formatLagosTime(row.createdAt) ?? '—'}</td>
                  <td>
                    <Button variant="secondary" size="sm" onPress={() => setSelected(row)}>
                      View
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </LedgerTable>
          </LedgerSection>
          {selected ? (
            <Drawer open title={`${plainAction(selected.action)} — detail`} eyebrow="Audit record" onClose={() => setSelected(null)}>
<div className="flex flex-col gap-4 text-sm">
                <LedgerDl
                  rows={[
                    { term: 'Who', value: `${selected.actorName?.trim() || plainPerson(selected.actorId)} (${plainWords(selected.actorRole, 'no role recorded')})` },
                    { term: 'Institution', value: institutionName(selected.institutionId) },
                    { term: 'Outcome', value: selected.outcome || selected.result ? <StatusBadge status={selected.outcome ?? selected.result} /> : '—' },
                    { term: 'When', value: formatLagosTime(selected.createdAt) ?? '—' },
                    { term: 'Reason', value: selected.reason ?? '—' },
                    { term: 'Target', value: plainWords(selected.targetType, 'Target not reported') },
                    ...(selected.targetId && selected.targetId !== 'undefined'
                      ? [{ term: 'Target reference', value: <span className="font-mono text-xs">{shortId(selected.targetId)}</span> }]
                      : []),
                    { term: 'Record reference', value: <span className="font-mono text-xs">{shortId(selected.recordId)}</span> },
                  ]}
                />
              </div>
            </Drawer>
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
