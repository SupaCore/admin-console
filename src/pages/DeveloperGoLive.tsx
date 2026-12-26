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
  StatusBadge,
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

/**
 * The backend has sent these states in more than one spelling
 * (`pending_review`, `Pending Review`, `PENDING_REVIEW`). The shared
 * badges only know the canonical spelling, so any other spelling
 * fell through to the raw words on screen and, on the detail page,
 * made a waiting request look already decided. Normalise here —
 * one plain label per state, whatever spelling arrived.
 */
function stateKey(value: string | null | undefined): string {
  return (value ?? '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '')
}
function goLiveStatus(value: string | null | undefined): 'pending_review' | 'approved' | 'rejected' | null {
  const key = stateKey(value)
  if (['pending_review', 'pending', 'in_review', 'under_review', 'awaiting_decision'].includes(key)) return 'pending_review'
  if (key === 'approved') return 'approved'
  if (['rejected', 'declined'].includes(key)) return 'rejected'
  return null
}
function entitlementStatus(value: string | null | undefined): 'none' | 'entitled' | 'revoked' | null {
  const key = stateKey(value)
  if (['none', 'not_entitled', 'locked'].includes(key)) return 'none'
  if (['entitled', 'granted', 'active'].includes(key)) return 'entitled'
  if (key === 'revoked') return 'revoked'
  return null
}
function keysState(value: string | null | undefined): 'locked' | 'unlocked' | null {
  const key = stateKey(value)
  return key === 'locked' || key === 'unlocked' ? key : null
}
function plainStateWords(value: string | null | undefined): string {
  const words = stateKey(value).replace(/_/g, ' ')
  return words ? words[0].toUpperCase() + words.slice(1) : 'Status not reported'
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
              <Select.Value>
                {status === 'approved'
                  ? 'Approved'
                  : status === 'rejected'
                    ? 'Rejected'
                    : status === 'all'
                      ? 'All requests'
                      : 'Waiting for a decision'}
              </Select.Value>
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
              {items.map((row) => {
                const institution = institutionName(row.institution_id)
                const requester = plainName(plainActor(row.requested_by))
                const status = goLiveStatus(row.status)
                const entitlement = entitlementStatus(row.entitlement?.status)
                const keys = keysState(row.production_api_keys)
                // One honest unknown per row: when neither the
                // institution nor the person is named, say it once
                // (in the institution cell) instead of repeating
                // "not reported" across the row.
                const bothUnknown =
                  institution === 'Institution not reported' &&
                  (requester === 'Name not reported' || requester === 'Not reported')
                return (
                <tr key={row.request_id}>
                  <td className="min-w-[12rem]">
                    <Link
                      className="font-semibold break-words text-accent-text underline"
                      to={`/developer-go-live/${encodeURIComponent(row.request_id)}`}
                    >
                      {institution}
                    </Link>
                    {row.support_contact ? (
                      <span className="block text-xs text-fg-muted">
                        Support: {maskPii(row.support_contact)}
                      </span>
                    ) : null}
                  </td>
                  <td>{bothUnknown ? '—' : requester}</td>
                  <td>
                    {status ? (
                      <GoLiveBadge status={status} />
                    ) : (
                      <StatusBadge status="unknown">{plainStateWords(row.status)}</StatusBadge>
                    )}
                  </td>
                  <td>
                    <span className="flex flex-col items-start gap-1">
                      {entitlement ? (
                        <EntitlementBadge status={entitlement} />
                      ) : (
                        <StatusBadge status="unknown">Production access not reported</StatusBadge>
                      )}
                      {keys ? <KeysBadge keys={keys} /> : null}
                    </span>
                  </td>
                  <td className="whitespace-nowrap">{formatLagosTime(row.created_at) ?? 'Date not reported'}</td>
                </tr>
                )
              })}
            </tbody>
          </LedgerTable>
          {/* Disabled Previous/Next must look disabled, not just
              be disabled: the shared disabled wash (subtle bg,
              muted text, full opacity) reads as an enabled
              secondary button. Dashed border + reduced opacity
              + not-allowed cursor make the state visible at a
              glance on this queue's pagination. */}
          <div className="[&_button:disabled]:border-dashed [&_button:disabled]:opacity-60! [&_button:disabled]:cursor-not-allowed!">
            <PaginationControls page={page} onPageChange={setPageNumber} onPageSizeChange={(size) => { setPageSize(size); setPageNumber(1) }} />
          </div>
        </>
      )}
    </>
  )
}
