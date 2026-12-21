import { useCallback, useEffect, useRef, useState } from 'react'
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
  fetchRevocationApprovals,
  type RevocationApproval,
  type RevocationApprovalStatus,
} from '../api/developerApprover'
import type { PageInfo } from '../api'
import { formatLagosTime } from '../lib/money'
import { ApproverTabs, RoleNotice } from './developerApproverShared'
import { plainActor, useInstitutionNames } from './wave5-plain'

export const REVOCATION_LABELS: Record<RevocationApprovalStatus, string> = {
  pending: 'Waiting for a second person',
  approved: 'Approved — key revoked',
  rejected: 'Rejected — key stays active',
  expired: 'Expired after 24 hours',
  superseded: 'Overtaken by a direct revocation',
}

/**
 * Key revocation approvals (`/developer-go-live/revocation-approvals`).
 *
 * Admin contract: GET /api/v1/admin/developer-revocation-approvals
 * (?status&q&page), admin + MFA. A second person must approve a
 * filed key revocation; the maker cannot approve their own.
 */
export default function DeveloperRevocationApprovals() {
  const institutionName = useInstitutionNames()
  const [status, setStatus] = useState<RevocationApprovalStatus | 'all'>('pending')
  const [query, setQuery] = useState('')
  const [items, setItems] = useState<RevocationApproval[]>([])
  const [page, setPage] = useState<PageInfo>({ page: 1, pageSize: 25, totalItems: 0, totalPages: 0 })
  const [pageNumber, setPageNumber] = useState(1)
  const [pageSize, setPageSize] = useState(25)
  const [loading, setLoading] = useState(true)
  const [loaded, setLoaded] = useState(false)
  const [state, setState] = useState<DataState>({ status: 'loading' })
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const debounce = useRef<number | undefined>(undefined)

  const load = useCallback(() => {
    setLoading(true)
    fetchRevocationApprovals({ status, q: query, page: pageNumber, pageSize })
      .then((result) => {
        setItems(result.items)
        setPage(result.page)
        setLoaded(true)
        setLastUpdated(new Date())
        setState(
          result.items.length === 0
            ? {
                status: 'empty',
                title: 'No revocation approvals',
                description: 'When a developer files a key revocation that needs a second person, it will appear here.',
              }
            : { status: 'loading' },
        )
      })
      .catch((error: unknown) => setState(stateForError(error)))
      .finally(() => setLoading(false))
  }, [status, query, pageNumber, pageSize])

  useEffect(() => {
    window.clearTimeout(debounce.current)
    debounce.current = window.setTimeout(load, query ? 300 : 0)
    return () => window.clearTimeout(debounce.current)
  }, [load, query])

  return (
    <>
      <PageHeader
        title="Key revocation approvals"
        breadcrumbs={[{ label: 'Developer go-live', href: '/developer-go-live' }, { label: 'Key revocation approvals' }]}
      />
      <ApproverTabs active="revocation" />
      <div className="mb-4 flex flex-col gap-3">
        <RoleNotice />
        <p className="text-sm text-fg-muted">
          A filed key revocation needs a second person. Approving kills the key at once;
          rejecting keeps it active. The person who filed it cannot approve their own filing.
        </p>
      </div>
      <RefreshBar lastUpdated={lastUpdated} loading={loading} onRefresh={load} />
      <FilterBar>
        <FilterField label="Search">
          <Input
            aria-label="Search by institution, key or person"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setPageNumber(1)
            }}
            placeholder="Institution, key name or person…"
          />
        </FilterField>
        <FilterField label="Status">
          <Select
            aria-label="Status filter"
            selectedKey={status}
            onSelectionChange={(key) => {
              setStatus((key as RevocationApprovalStatus | 'all') ?? 'pending')
              setPageNumber(1)
            }}
          >
            <Select.Trigger>
              <Select.Value />
              <Select.Indicator />
            </Select.Trigger>
            <Select.Popover>
              <ListBox>
                <ListBox.Item id="pending">Waiting for a second person</ListBox.Item>
                <ListBox.Item id="approved">Approved — key revoked</ListBox.Item>
                <ListBox.Item id="rejected">Rejected — key stays active</ListBox.Item>
                <ListBox.Item id="expired">Expired</ListBox.Item>
                <ListBox.Item id="superseded">Overtaken</ListBox.Item>
                <ListBox.Item id="all">All</ListBox.Item>
              </ListBox>
            </Select.Popover>
          </Select>
        </FilterField>
        <FilterField label=" ">
          <Button variant="secondary" size="sm" onPress={() => { setQuery(''); setStatus('pending') }}>
            Clear filters
          </Button>
        </FilterField>
      </FilterBar>

      {loading && !loaded ? (
        <SkeletonTable cols={5} />
      ) : items.length === 0 ? (
        <DataStateView state={state} onRetry={load} />
      ) : (
        <>
          <LedgerTable label="Key revocation approvals">
            <thead>
              <tr>
                <th scope="col">Key</th>
                <th scope="col">Institution</th>
                <th scope="col">Filed by</th>
                <th scope="col">Status</th>
                <th scope="col">Expires</th>
              </tr>
            </thead>
            <tbody>
              {items.map((row) => (
                <tr key={row.approval_id}>
                  <td>
                    <Link
                      className="font-semibold text-accent-text underline"
                      to={`/developer-go-live/revocation-approvals/${encodeURIComponent(row.approval_id)}`}
                    >
                      {row.key_name || 'Unnamed key'}
                    </Link>
                    <span className="block text-xs text-fg-muted">
                      {row.key_prefix ? `${row.key_prefix}… · ` : ''}{row.key_environment || ''}{row.reason ? ` · ${row.reason}` : ''}
                    </span>
                  </td>
                  <td>{institutionName(row.institution_id)}</td>
                  <td>{plainActor(row.maker_subject)}</td>
                  <td>
                    <StatusBadge status={row.status === 'pending' ? 'pending' : row.status}>
                      {REVOCATION_LABELS[row.status]}
                    </StatusBadge>
                  </td>
                  <td>{formatLagosTime(row.expires_at) ?? row.expires_at}</td>
                </tr>
              ))}
            </tbody>
          </LedgerTable>
          <PaginationControls page={page} onPageChange={setPageNumber} onPageSizeChange={(size) => { setPageSize(size); setPageNumber(1) }} />
        </>
      )}
    </>
  )
}
