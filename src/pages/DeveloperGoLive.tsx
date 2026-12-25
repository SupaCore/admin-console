import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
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
  stateForError,
  type DataState,
} from '../components/ui'
import RefreshBar from '../components/RefreshBar'
import {
  fetchGoLiveQueue,
  type GoLiveRequest,
  type GoLiveStatusFilter,
} from '../api/developerApprover'
import type { PageInfo } from '../api'
import { formatLagosTime } from '../lib/money'
import { ApproverTabs, EntitlementBadge, GoLiveBadge, KeysBadge, RoleNotice } from './developerApproverShared'
import { maskPii, plainActor, useInstitutionNames } from './wave5-plain'

/**
 * Developer go-live queue (`/developer-go-live`) — institutions asking
 * to create production API keys, across all institutions, newest
 * first. Search by institution / requester / support contact (the
 * backend `q` matches those plus the request id), filter by status.
 * Row opens the nested detail page where the decision happens.
 */
/** Plain label with no truncated raw ID: "Institution not reported". */
function plainName(label: string): string {
  return label.replace(/\s*\(ref [^)]+\)$/, '')
}

export default function DeveloperGoLive() {
  const resolveInstitutionName = useInstitutionNames()
  const institutionName = (id: string | null | undefined) =>
    plainName(resolveInstitutionName(id))
  const [searchParams, setSearchParams] = useSearchParams()
  const status = (searchParams.get('status') as GoLiveStatusFilter | null) ?? 'pending_review'
  const [query, setQuery] = useState(searchParams.get('q') ?? '')
  const [items, setItems] = useState<GoLiveRequest[]>([])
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
    fetchGoLiveQueue({ status, q: query, page: pageNumber, pageSize })
      .then((result) => {
        setItems(result.items)
        setPage(result.page)
        setLoaded(true)
        setLastUpdated(new Date())
        setState(
          result.items.length === 0
            ? {
                status: 'empty',
                title: status === 'pending_review' ? 'Nothing waiting for a decision' : 'No go-live requests',
                description: query
                  ? 'No request matches that search. Try the institution, the person who asked, or the support contact.'
                  : 'When an institution asks to go live, it will appear here.',
              }
            : { status: 'loading' },
        )
      })
      .catch((error: unknown) => setState(stateForError(error)))
      .finally(() => setLoading(false))
  }, [status, query, pageNumber, pageSize])

  // Reactive: typing searches (debounced), filters refetch at once.
  useEffect(() => {
    window.clearTimeout(debounce.current)
    debounce.current = window.setTimeout(load, query ? 300 : 0)
    return () => window.clearTimeout(debounce.current)
  }, [load, query])

  const setStatus = (next: GoLiveStatusFilter) => {
    setPageNumber(1)
    setSearchParams((prev) => {
      const params = new URLSearchParams(prev)
      params.set('status', next)
      return params
    })
  }

  return (
    <>
      <PageHeader
        title="Developer go-live"
        breadcrumbs={[{ label: 'Identity' }, { label: 'Developer go-live' }]}
      />
      <ApproverTabs active="go-live" />
      <div className="mb-4">
        <RoleNotice />
      </div>
      <RefreshBar lastUpdated={lastUpdated} loading={loading} onRefresh={load} />
      <FilterBar>
        <FilterField label="Search">
          <Input
            aria-label="Search by institution, requester or support contact"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setPageNumber(1)
            }}
            placeholder="Institution, person or support contact…"
          />
        </FilterField>
        <FilterField label="Status">
          <Select
            aria-label="Status filter"
            selectedKey={status}
            onSelectionChange={(key) => setStatus((key as GoLiveStatusFilter) ?? 'pending_review')}
          >
            <Select.Trigger>
              <Select.Value />
              <Select.Indicator />
            </Select.Trigger>
            <Select.Popover>
              <ListBox>
                <ListBox.Item id="pending_review">Waiting for a decision</ListBox.Item>
                <ListBox.Item id="approved">Approved</ListBox.Item>
                <ListBox.Item id="rejected">Rejected</ListBox.Item>
                <ListBox.Item id="all">All requests</ListBox.Item>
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
              setStatus('pending_review')
            }}
          >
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
          <LedgerTable label="Developer go-live requests">
            <thead>
              <tr>
                <th scope="col">Institution</th>
                <th scope="col">Asked by</th>
                <th scope="col">Status</th>
                <th scope="col">Production access</th>
                <th scope="col">Asked</th>
              </tr>
            </thead>
            <tbody>
              {items.map((row) => (
                <tr key={row.request_id}>
                  <td>
                    <Link
                      className="font-semibold text-accent-text underline"
                      to={`/developer-go-live/${encodeURIComponent(row.request_id)}`}
                    >
                      {institutionName(row.institution_id)}
                    </Link>
                    {row.support_contact ? (
                      <span className="block text-xs text-fg-muted">
                        Support: {maskPii(row.support_contact)}
                      </span>
                    ) : null}
                  </td>
                  <td>{plainName(plainActor(row.requested_by))}</td>
                  <td><GoLiveBadge status={row.status} /></td>
                  <td>
                    <span className="flex flex-col items-start gap-1">
                      <EntitlementBadge status={row.entitlement.status} />
                      <KeysBadge keys={row.production_api_keys} />
                    </span>
                  </td>
                  <td>{formatLagosTime(row.created_at) ?? row.created_at}</td>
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
