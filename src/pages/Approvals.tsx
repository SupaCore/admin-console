import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button, Input } from '@heroui/react'
import { ListBox, Select } from '../components/ui/Select'
import {
  DataStateView,
  FilterBar,
  FilterField,
  LedgerTable,
  PageHeader,
  PaginationControls,
  SkeletonTable,
  StatusBadge,
  stateForError,
  type DataState,
} from '../components/ui'
import RefreshBar from '../components/RefreshBar'
import {
  APPROVAL_ACTIONS,
  fetchApprovals,
  type ApprovalRecord,
  type PageInfo,
} from '../api'
import { formatLagosTime } from '../lib/money'
import { plainAction, plainActor, shortId } from './wave5-plain'

/**
 * Approvals (`/approvals`) — Wave B. Name-first reactive
 * search, status/action filters, row opens the approval
 * detail page. No drawer, no descriptive cards.
 */
export default function Approvals() {
  const [state, setState] = useState<DataState>({ status: 'loading' })
  const [loading, setLoading] = useState(true)
  const [items, setItems] = useState<ApprovalRecord[]>([])
  const [page, setPage] = useState<PageInfo>({ page: 1, pageSize: 25, totalItems: 0, totalPages: 0 })
  const [pageNumber, setPageNumber] = useState(1)
  const [pageSize, setPageSize] = useState(25)
  const [loaded, setLoaded] = useState(false)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [query, setQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [actionFilter, setActionFilter] = useState('')

  const load = useCallback(() => {
    setLoading(true)
    setState({ status: 'loading' })
    setLoaded(false)
    fetchApprovals(
      {
        status: statusFilter || undefined,
        action: actionFilter || undefined,
      },
      { page: pageNumber, pageSize },
    )
      .then((result) => {
        setItems(result.items)
        setPage(result.page)
        setLoaded(true)
        setLoading(false)
        setLastUpdated(new Date())
        if (result.items.length === 0) {
          setState({ status: 'empty', title: 'No approval requests', description: '' })
        }
      })
      .catch((error: unknown) => {
        setLoading(false)
        setState(stateForError(error))
      })
  }, [statusFilter, actionFilter, pageNumber, pageSize])

  useEffect(() => {
    load()
  }, [load])

  const filtered = useMemo(
    () =>
      items.filter((row) => {
        const q = query.trim().toLowerCase()
        if (!q) return true
        return `${plainAction(row.action)} ${row.reason} ${row.targetType} ${plainActor(row.makerId)} ${row.approvalId} ${row.targetId}`
          .toLowerCase()
          .includes(q)
      }),
    [items, query],
  )
  const hasData = loaded && items.length > 0

  return (
    <>
      <PageHeader title="Approvals" breadcrumbs={[{ label: 'Identity' }, { label: 'Approvals' }]} />
      <RefreshBar lastUpdated={lastUpdated} fetchMs={null} loading={loading} onRefresh={load} />
      <FilterBar>
        <FilterField label="Search by name">
          <Input
            aria-label="Search approvals by name"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Action, reason or person…"
          />
        </FilterField>
        <FilterField label="Status">
          <Select
            aria-label="Status filter"
            selectedKey={statusFilter}
            onSelectionChange={(key) => {
              setStatusFilter(key == null ? '' : String(key))
              setPageNumber(1)
            }}
          >
            <Select.Trigger>
              <Select.Value />
              <Select.Indicator />
            </Select.Trigger>
            <Select.Popover>
              <ListBox>
                {['', 'PENDING', 'APPROVED', 'EXECUTED', 'REJECTED', 'EXPIRED'].map((s) => (
                  <ListBox.Item key={s} id={s}>
                    {s === '' ? 'All statuses' : s}
                  </ListBox.Item>
                ))}
              </ListBox>
            </Select.Popover>
          </Select>
        </FilterField>
        <FilterField label="Action">
          <Select
            aria-label="Action filter"
            selectedKey={actionFilter}
            onSelectionChange={(key) => {
              setActionFilter(key == null ? '' : String(key))
              setPageNumber(1)
            }}
          >
            <Select.Trigger>
              <Select.Value />
              <Select.Indicator />
            </Select.Trigger>
            <Select.Popover>
              <ListBox>
                <ListBox.Item key="" id="">
                  All actions
                </ListBox.Item>
                {APPROVAL_ACTIONS.map((action) => (
                  <ListBox.Item key={action} id={action}>
                    {plainAction(action)}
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
              setQuery('')
              setStatusFilter('')
              setActionFilter('')
              setPageNumber(1)
            }}
          >
            Clear filters
          </Button>
        </FilterField>
      </FilterBar>

      {state.status !== 'loading' && state.status !== 'empty' ? (
        <DataStateView state={state} onRetry={load} />
      ) : loading && !loaded ? (
        <SkeletonTable cols={6} />
      ) : !hasData ? (
        <DataStateView state={state} onRetry={load} />
      ) : filtered.length === 0 ? (
        <p className="text-sm text-fg-muted">No requests match that search.</p>
      ) : (
        <>
          <LedgerTable label="Approval requests">
            <thead>
              <tr>
                <th scope="col">What</th>
                <th scope="col">Reason</th>
                <th scope="col">Requested by</th>
                <th scope="col">Sign-offs</th>
                <th scope="col">Status</th>
                <th scope="col">Expires</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((row) => {
                const decisions = row.decisions ?? []
                return (
                  <tr key={row.approvalId}>
                    <td>
                      <Link
                        className="font-semibold text-accent-text underline"
                        to={`/approvals/${row.approvalId}`}
                      >
                        {plainAction(row.action)}
                      </Link>
                      <span className="block text-xs text-fg-muted">
                        {row.targetType.replace(/[-_]+/g, ' ')}{' '}
                        <span className="font-mono">{shortId(row.targetId)}</span> · Request{' '}
                        <span className="font-mono">{shortId(row.approvalId)}</span>
                      </span>
                    </td>
                    <td>{row.reason || '—'}</td>
                    <td>{plainActor(row.makerId)}</td>
                    <td>
                      {decisions.length} / {row.requiredSignoffs ?? 0}
                      {decisions.length > 0
                        ? ` (${decisions.map((d) => `${plainActor(d.by)} (${d.role})`).join(', ')})`
                        : ''}
                    </td>
                    <td>
                      <StatusBadge status={row.status.toLowerCase()}>{row.status}</StatusBadge>
                      {row.executeError ? (
                        <span className="block text-xs text-danger-text">
                          Running it failed: {row.executeError}
                        </span>
                      ) : null}
                    </td>
                    <td>{formatLagosTime(row.expiresAt) ?? '—'}</td>
                  </tr>
                )
              })}
            </tbody>
          </LedgerTable>
          <PaginationControls
            page={page}
            onPageChange={(next) => setPageNumber(next)}
            onPageSizeChange={(size) => {
              setPageSize(size)
              setPageNumber(1)
            }}
          />
          <p className="py-2 text-xs text-fg-muted" aria-live="polite">
            {filtered.length} of {page.totalItems} requests
          </p>
        </>
      )}
    </>
  )
}
