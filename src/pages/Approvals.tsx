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
import { useSessionUser } from '../auth/session-context'
import {
  APPROVAL_ACTIONS,
  fetchApprovals,
  fetchUsers,
  type ApprovalRecord,
  type ListSummary,
  type PageInfo,
} from '../api'
import { formatLagosTime } from '../lib/money'
import { summaryCount } from '../lib/summaryCounts'
import { approvalActionLabel, cleanText, expiryLabel, plainAction, plainActor, shortId, useInstitutionNames } from './wave5-plain'
import { canonicalLabel } from '../lib/labels'

function plainPerson(value: string | null | undefined): string {
  const name = plainActor(value)
  return /^[a-z]+(?:[-_][a-z0-9]+)+$/.test(name) ? canonicalLabel(name) : name
}

/**
 * Backend text in plain words, never raw JSON. A JSON object/array
 * string contributes its human field (message/detail/reason/error/
 * label/name/status) when it has one and is otherwise omitted; a
 * bare code token (rail_unavailable) becomes plain words.
 */
export function plainApprovalText(value: unknown): string | null {
  const text = cleanText(value)
  if (!text) return null
  if (/^[{[]/.test(text)) {
    try {
      const parsed: unknown = JSON.parse(text)
      const record =
        parsed && typeof parsed === 'object' && !Array.isArray(parsed)
          ? (parsed as Record<string, unknown>)
          : null
      if (!record) return null
      for (const field of ['message', 'detail', 'reason', 'error', 'label', 'name', 'status', 'code']) {
        const inner = plainApprovalText(record[field])
        if (inner) return inner
      }
      return null
    } catch {
      return null
    }
  }
  if (/[{}[\]"]/.test(text)) return null
  return /^[a-z]+(?:[_-][a-z0-9]+)+$/i.test(text)
    ? text.replace(/[_-]+/g, ' ')
    : text
}

/** Status token from a plain or JSON-wrapped status value. */
export function approvalStatusToken(value: unknown): string {
  const text = cleanText(value)
  if (!text) return ''
  if (/^[{[]/.test(text)) {
    try {
      const parsed: unknown = JSON.parse(text)
      const record =
        parsed && typeof parsed === 'object' && !Array.isArray(parsed)
          ? (parsed as Record<string, unknown>)
          : null
      return record ? approvalStatusToken(record.status ?? record.code ?? record.state) : ''
    } catch {
      return ''
    }
  }
  return /^[a-z][a-z0-9_-]*$/i.test(text) ? text.toUpperCase().replace(/-/g, '_') : ''
}

const APPROVAL_STATUS_LABELS: Record<string, string> = {
  PENDING: 'Pending',
  APPROVED: 'Approved',
  EXECUTED: 'Executed',
  REJECTED: 'Rejected',
  EXPIRED: 'Expired',
  PARTIALLY_APPROVED: 'Partly approved',
  PARTIAL: 'Partly approved',
  CANCELLED: 'Cancelled',
  CANCELED: 'Cancelled',
  FAILED: 'Failed',
}

/** Plain approval status label; raw JSON never reaches the page. */
export function plainApprovalStatus(value: unknown): string {
  const token = approvalStatusToken(value)
  if (!token) return 'Status not reported'
  return APPROVAL_STATUS_LABELS[token] ?? canonicalLabel(token.toLowerCase(), 'Status not reported')
}

const SIGNOFF_ROLE_NAMES: Record<string, string> = {
  admin: 'Admin',
  super_admin: 'Super admin',
  operator: 'Operator',
  ops: 'Operator',
  auditor: 'Auditor',
  audit: 'Auditor',
  compliance: 'Compliance',
  compliance_officer: 'Compliance officer',
  treasury: 'Treasury',
  read_only: 'Read-only',
  readonly: 'Read-only',
}

/** Plain sign-off role; internal identity roles are hidden (''). */
function plainSignoffRole(role: string | null | undefined): string {
  const key = (cleanText(role) ?? '').toLowerCase().replace(/^role[_:-]/, '').replace(/-/g, '_')
  return SIGNOFF_ROLE_NAMES[key] ?? SIGNOFF_ROLE_NAMES[key.split(/[:/]/)[0]] ?? ''
}

/** Action label, with a JSON-wrapped backend label unwrapped or replaced. */
function plainApprovalAction(row: { action?: string | null; actionLabel?: string | null }): string {
  const label = cleanText(row.actionLabel)
  if (label && /^[{[]/.test(label)) return plainApprovalText(label) ?? plainAction(row.action)
  return approvalActionLabel(row)
}

/** Sign-off progress with plain roles only (no raw/internal tokens). */
function plainSignoffLabel(
  decisions: Array<{ by?: string | null; role?: string | null }>,
  required: number | null | undefined,
  requiredRoles: string[] | null | undefined,
  nameOf: (id?: string | null) => string,
): string {
  const total = typeof required === 'number' && required > 0 ? required : null
  const head = total
    ? `${decisions.length} of ${total} sign-offs`
    : `${decisions.length} sign-off${decisions.length === 1 ? '' : 's'} recorded (total not reported)`
  const roles = [...new Set((requiredRoles ?? []).map(plainSignoffRole).filter(Boolean))]
  const roleText = roles.length ? ` — needs ${roles.join(', ')}` : ''
  const who = decisions.length
    ? ` (${decisions
        .map((d) => {
          const role = plainSignoffRole(d.role)
          return role ? `${nameOf(d.by)} (${role})` : nameOf(d.by)
        })
        .join(', ')})`
    : ' — none yet'
  return `${head}${roleText}${who}`
}

/**
 * Approvals (`/approvals`) — Wave B. Name-first reactive
 * search, status/action filters, row opens the approval
 * detail page. No drawer, no descriptive cards.
 */
export default function Approvals() {
  const sessionUser = useSessionUser()
  const institutionName = useInstitutionNames()
  const [queue, setQueue] = useState<'pending'|'mine'|'all'>('pending')
  const [names, setNames] = useState<Map<string,string>>(new Map())
  const [state, setState] = useState<DataState>({ status: 'loading' })
  const [loading, setLoading] = useState(true)
  const [items, setItems] = useState<ApprovalRecord[]>([])
  const [listSummary, setListSummary] = useState<ListSummary | undefined>(undefined)
  const [page, setPage] = useState<PageInfo>({ page: 1, pageSize: 25, totalItems: 0, totalPages: 0 })
  const [pageNumber, setPageNumber] = useState(1)
  const [pageSize, setPageSize] = useState(25)
  const [loaded, setLoaded] = useState(false)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [query, setQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState('PENDING')
  const [actionFilter, setActionFilter] = useState('')

  const load = useCallback(() => {
    setLoading(true)
    if (!loaded) setState({ status: 'loading' })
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
        setListSummary(result.meta?.summary)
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
  }, [statusFilter, actionFilter, pageNumber, pageSize, loaded])

  useEffect(() => { load() }, [load])
  useEffect(() => { fetchUsers({page:1,pageSize:100}).then((r)=>setNames(new Map(r.items.flatMap((u)=>[[u.id, u.name || u.email || u.subject || u.id],[u.subject ?? u.id, u.name || u.email || u.subject || u.id]] as Array<[string,string]>)))).catch(()=>{}) }, [])
  const actorName = (id?: string|null) => { const clean = cleanText(id); if (!clean) return 'Requester not reported'; if (clean === sessionUser?.sub) return sessionUser.name || 'You'; const named = names.get(clean); const plainNamed = plainApprovalText(named); return plainNamed && !/^[0-9a-f-]{36}$/i.test(plainNamed) ? (plainNamed.includes('@') ? plainPerson(plainNamed) : plainNamed) : plainPerson(plainApprovalText(clean) ?? 'Requester not reported') }

  const filtered = useMemo(
    () =>
      items.filter((row) => {
        if (queue === 'mine' && !(approvalStatusToken(row.status) === 'PENDING' && row.makerId !== sessionUser?.sub)) return false
        const q = query.trim().toLowerCase()
        if (!q) return true
        return `${plainApprovalAction(row)} ${plainApprovalStatus(row.status)} ${plainApprovalText(row.reason) ?? ''} ${plainApprovalText(row.targetType) ?? ''} ${plainPerson(row.makerId)} ${row.approvalId} ${row.targetId}`
          .toLowerCase()
          .includes(q)
      }),
    [items, query, queue, sessionUser],
  )
  const hasData = loaded && items.length > 0

  return (
    <>
      <PageHeader title="Approvals" breadcrumbs={[{ label: 'Identity' }, { label: 'Approvals' }]} />
      <RefreshBar lastUpdated={lastUpdated} fetchMs={null} loading={loading} onRefresh={load} />
      <div className="flex gap-2 py-2" role="group" aria-label="Approval queue">
        {([['pending','Pending queue'],['mine','Waiting for my decision'],['all','All history']] as const).map(([k,label]) => (
          <Button key={k} variant={queue===k?'primary':'secondary'} size="sm" onPress={() => { setQueue(k); setStatusFilter(k==='all'?'':'PENDING'); setPageNumber(1) }}>{label}</Button>
        ))}
      </div>
      {loaded ? (
        <p className="py-2 text-sm text-fg" aria-live="polite">
          {`${summaryCount(listSummary, 'total') ?? page.totalItems} requests matching${
            summaryCount(listSummary, 'pending') !== undefined
              ? ` · ${summaryCount(listSummary, 'pending')} pending`
              : ''
          } · all pages`}
        </p>
      ) : null}
      <FilterBar>
        <FilterField label="Search requests">
          <Input
            aria-label="Search approval requests"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Action, reason, person or reference…"
          />
        </FilterField>
        <FilterField label="Status">
          <Select
            aria-label="Status filter"
            // '__all__' sentinel: an empty-string key is "no
            // selection" to the select, so All must carry a real
            // key to display and to be re-selectable.
            selectedKey={statusFilter || '__all__'}
            onSelectionChange={(key) => {
              setStatusFilter(key == null || String(key) === '__all__' ? '' : String(key))
              setPageNumber(1)
            }}
          >
            <Select.Trigger>
              <Select.Value />
              <Select.Indicator />
            </Select.Trigger>
            <Select.Popover>
              <ListBox>
                {['__all__', 'PENDING', 'APPROVED', 'EXECUTED', 'REJECTED', 'EXPIRED'].map((s) => (
                  <ListBox.Item key={s} id={s} textValue={s === '__all__' ? 'All statuses' : plainApprovalStatus(s)}>
                    {s === '__all__' ? 'All statuses' : plainApprovalStatus(s)}
                  </ListBox.Item>
                ))}
              </ListBox>
            </Select.Popover>
          </Select>
        </FilterField>
        <FilterField label="Action">
          <Select
            aria-label="Action filter"
            selectedKey={actionFilter || '__all__'}
            onSelectionChange={(key) => {
              setActionFilter(key == null || String(key) === '__all__' ? '' : String(key))
              setPageNumber(1)
            }}
          >
            <Select.Trigger>
              <Select.Value />
              <Select.Indicator />
            </Select.Trigger>
            <Select.Popover>
              <ListBox>
                <ListBox.Item key="__all__" id="__all__" textValue="All actions">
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
              setStatusFilter('PENDING'); setQueue('pending')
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
                <th scope="col">Requested</th><th scope="col">Expires</th>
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
                        {plainApprovalAction(row)}
                      </Link>
                      <span className="block text-xs text-fg-muted">
                        {plainApprovalText((row.payload as any)?.name) ?? plainApprovalText((row.payload as any)?.legalName) ?? plainApprovalText((row.payload as any)?.email) ?? (row.targetType === 'institution' ? institutionName(row.targetId) : canonicalLabel(plainApprovalText(row.targetType), 'Target not reported'))}
                        {row.targetId ? <> · Ref <span className="font-mono">{shortId(row.targetId)}</span></> : null}
                        {' '}· Request <span className="font-mono">{shortId(row.approvalId)}</span>
                      </span>
                    </td>
                    <td>{plainApprovalText(row.reason) ?? '—'}</td>
                    <td>{actorName(row.makerId)}</td>
                    <td>{plainSignoffLabel(decisions, row.requiredSignoffs, row.requiredSignoffRoles, actorName)}</td>
                    <td>
                      <StatusBadge status={approvalStatusToken(row.status).toLowerCase() || 'unknown'}>{plainApprovalStatus(row.status)}</StatusBadge>
                      {row.executeError ? (
                        <span className="block text-xs text-danger-text">
                          Running it failed{plainApprovalText(row.executeError) ? `: ${plainApprovalText(row.executeError)}` : '.'}
                        </span>
                      ) : null}
                    </td>
                    <td>{formatLagosTime(row.createdAt) ?? 'Not reported'}</td><td>{expiryLabel(row.expiresAt, approvalStatusToken(row.status))}</td>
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
            {`${filtered.length.toLocaleString('en-GB')} shown of ${page.totalItems.toLocaleString('en-GB')} matching requests`}
          </p>
        </>
      )}
    </>
  )
}
