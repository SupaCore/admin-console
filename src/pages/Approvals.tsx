import { useCallback, useEffect, useState } from 'react'
import { Button, Input } from '@heroui/react'
import { ListBox, Select } from '../components/ui/Select'
import {
  DataStateView,
  DiffView,
  Drawer,
  FilterBar,
  FilterField,
  LedgerDl,
  LedgerTable,
  PageHeader,
  PaginationControls,
  SkeletonTable,
  StatusBadge,
  drawerButtonClass,
  stateForError,
  type DataState,
} from '../components/ui'
import { diffFields, type DiffRow } from '../lib/diff'
import { formatMinor } from '../lib/money'
import { useSessionUser } from '../auth/session-context'
import RefreshBar from '../components/RefreshBar'
import {
  APPROVAL_ACTIONS,
  decideApproval,
  fetchApprovals,
  newIdempotencyKey,
  type ApprovalRecord,
  type PageInfo,
} from '../api'
import { formatLagosTime } from '../lib/money'
import { RoleGate } from '../auth/session-context'
import { plainAction, plainActor, shortId } from './wave5-plain'

/** Filed parameters as a plain before -> after diff for the checker. */
function approvalDiff(record: ApprovalRecord): DiffRow[] {
  const payload = record.payload
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return []
  const obj = payload as Record<string, unknown>
  const before =
    obj.before && typeof obj.before === 'object' && !Array.isArray(obj.before)
      ? (obj.before as Record<string, unknown>)
      : obj.current && typeof obj.current === 'object' && !Array.isArray(obj.current)
        ? (obj.current as Record<string, unknown>)
        : null
  const after =
    obj.after && typeof obj.after === 'object' && !Array.isArray(obj.after)
      ? (obj.after as Record<string, unknown>)
      : obj
  const currency =
    typeof obj.currency === 'string'
      ? obj.currency
      : typeof obj.openingLimitCurrency === 'string'
        ? obj.openingLimitCurrency
        : undefined
  const fields = Object.keys(after)
    .filter((key) => !['before', 'current', 'after'].includes(key))
    .map((key) => ({
      key,
      label: key
        .replace(/([a-z])([A-Z])/g, '$1 $2')
        .replace(/[_-]+/g, ' ')
        .replace(/^./, (c) => c.toUpperCase()),
      format: (value: unknown) => {
        if (/minor$/i.test(key) && currency && (typeof value === 'number' || typeof value === 'string')) {
          return formatMinor(value as number, currency) ?? String(value)
        }
        if (value && typeof value === 'object') return JSON.stringify(value)
        return String(value)
      },
    }))
  return diffFields(before, after, fields).map((row) =>
    before ? row : { ...row, before: '— (new)' },
  )
}

/**
 * Approvals queue — settlement-ledger docket with a right
 * properties drawer and before -> after diff. Wave 5 contract:
 *
 * Every privileged action files here first and runs only when a
 * second, different person approves (you cannot approve your own
 * request). Month-end close needs an admin and a compliance officer.
 * Requests expire after 24 hours (1 hour for emergency break-glass);
 * an expired request cannot run. If running an approved request
 * fails, the error is shown on the request — file a fresh one.
 */
export default function Approvals() {
  const sessionUser = useSessionUser()
  const [state, setState] = useState<DataState>({ status: 'loading' })
  const [loading, setLoading] = useState(true)
  const [items, setItems] = useState<ApprovalRecord[]>([])
  const [page, setPage] = useState<PageInfo>({ page: 1, pageSize: 25, totalItems: 0, totalPages: 0 })
  const [pageNumber, setPageNumber] = useState(1)
  const [pageSize, setPageSize] = useState(25)
  const [loaded, setLoaded] = useState(false)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [fetchMs, setFetchMs] = useState<number | null>(null)
  const [statusFilter, setStatusFilter] = useState('')
  const [actionFilter, setActionFilter] = useState('')
  const [targetFilter, setTargetFilter] = useState('')

  const load = useCallback(() => {
    const started = Date.now()
    setLoading(true)
    setState({ status: 'loading' })
    setLoaded(false)
    fetchApprovals(
      {
        status: statusFilter || undefined,
        action: actionFilter || undefined,
        targetId: targetFilter || undefined,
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
            title: 'No approval requests',
            description:
              'No requests match these filters. Privileged actions (kill-switch, role change, month-end close, key rotation, outbox replay) create a pending approval here first — nothing executes without a second person.',
          })
        }
      })
      .catch((error: unknown) => {
        setLoading(false)
        setState(stateForError(error))
      })
  }, [statusFilter, actionFilter, targetFilter, pageNumber, pageSize])

  useEffect(() => {
    load()
  }, [load])

  // Decide (E22 approve / reject) — a fresh idempotency key per decision.
  const [selected, setSelected] = useState<ApprovalRecord | null>(null)
  const [reason, setReason] = useState('')
  const [formState, setFormState] = useState<DataState | null>(null)
  const [formResult, setFormResult] = useState<string | null>(null)

  const decide = (decision: 'approve' | 'reject') => {
    if (!selected) return
    if (!reason.trim()) {
      setFormState({ status: 'error', message: 'A reason is required to approve or reject.' })
      return
    }
    setFormState({ status: 'loading' })
    decideApproval(selected.approvalId, decision, reason.trim(), { idempotencyKey: newIdempotencyKey() })
      .then((updated) => {
        const note =
          updated.status === 'PENDING'
            ? ' — partial sign-off recorded (202): the request stays PENDING until the remaining sign-off arrives.'
            : ''
        setFormResult(
          `Request ${shortId(updated.approvalId)} ${updated.status.toLowerCase()}${note} ${
            updated.executeError ? `Running it failed: ${updated.executeError}` : ''
          }`,
        )
        setFormState(null)
        setReason('')
        setSelected(null)
        load()
      })
      .catch((error: unknown) => {
        setFormState(stateForError(error))
      })
  }

  const hasData = loaded && items.length > 0

  return (
    <>
      <PageHeader
        title="Approvals"
        description="Requests waiting for a second person. Nothing privileged runs until someone other than the maker approves it."
      />
      <RefreshBar lastUpdated={lastUpdated} fetchMs={fetchMs} loading={loading} onRefresh={load} />

      <FilterBar>
        <FilterField label="Status">
          <Select
            aria-label="Status filter"
            selectedKey={statusFilter}
            onSelectionChange={(key) => setStatusFilter(key == null ? '' : String(key))}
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
            onSelectionChange={(key) => setActionFilter(key == null ? '' : String(key))}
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
        <FilterField label="Search target ID">
          <Input aria-label="Target ID filter" value={targetFilter} onChange={(e) => setTargetFilter(e.target.value)} placeholder="Target ID" />
        </FilterField>
        <FilterField label=" ">
          <Button
            variant="secondary"
            size="sm"
            onPress={() => {
              setStatusFilter('')
              setActionFilter('')
              setTargetFilter('')
              setPageNumber(1)
            }}
          >
            Clear filters
          </Button>
        </FilterField>
      </FilterBar>
      {loaded ? (
        <p className="mb-3 text-sm text-fg-muted">
          {items.filter((row) => row.status === 'PENDING').length} of {page.totalItems} request
          {page.totalItems === 1 ? '' : 's'} on this page waiting for a second person.
        </p>
      ) : null}

      <Drawer
        open={selected != null}
        title={selected ? plainAction(selected.action) : 'Approval'}
        eyebrow="Identity / Approvals"
        onClose={() => setSelected(null)}
        footer={
          selected && selected.status === 'PENDING' ? (
            <RoleGate action="decideApproval">
              <button type="button" className={drawerButtonClass()} onClick={() => setSelected(null)}>
                Cancel
              </button>
              <button type="button" className={drawerButtonClass('danger')} onClick={() => decide('reject')}>
                Reject
              </button>
              <button
                type="button"
                className={drawerButtonClass('primary')}
                disabled={sessionUser != null && selected.makerId === sessionUser.sub}
                onClick={() => decide('approve')}
              >
                Approve
              </button>
            </RoleGate>
          ) : (
            <button type="button" className={drawerButtonClass()} onClick={() => setSelected(null)}>
              Close
            </button>
          )
        }
      >
        {selected ? (
          <div className="flex flex-col gap-4">
            <p className="border border-line-strong border-l-[3px] border-l-accent px-3 py-2.5 text-sm text-fg-muted">
              <b className="text-fg">Second person required.</b> {plainAction(selected.action)} on{' '}
              {selected.targetType.replace(/[-_]+/g, ' ')}{' '}
              <span className="font-mono">{shortId(selected.targetId)}</span>, requested by{' '}
              {plainActor(selected.makerId)}. You cannot approve your own request. Month-end close
              needs an admin and a compliance officer — two different people. Expires{' '}
              {formatLagosTime(selected.expiresAt) ?? '—'} — expired approvals cannot execute.
            </p>
            {sessionUser != null && selected.makerId === sessionUser.sub ? (
              <p className="text-sm font-medium text-danger-text" role="alert">
                You filed this request, so Approve is disabled — a different person must decide it.
                The backend enforces this too.
              </p>
            ) : null}
            <LedgerDl
              rows={[
                { term: 'Request', value: <span className="font-mono text-xs">{selected.approvalId}</span> },
                { term: 'Status', value: <StatusBadge status={selected.status.toLowerCase()}>{selected.status}</StatusBadge> },
                { term: 'Reason for the request', value: selected.reason || '—' },
                { term: 'Requested by', value: plainActor(selected.makerId) },
                { term: 'Filed', value: formatLagosTime(selected.createdAt) ?? '—' },
                { term: 'Expires', value: formatLagosTime(selected.expiresAt) ?? '—' },
              ]}
            />
            <div>
              <h3 className="mb-2 text-xs font-bold uppercase tracking-[0.13em] text-fg">
                What changes
              </h3>
              <DiffView rows={approvalDiff(selected)} />
            </div>
            <p className="text-sm">
              Sign-offs so far:{' '}
              {(selected.decisions ?? []).length === 0
                ? 'none'
                : (selected.decisions ?? []).map((d) => `${plainActor(d.by)} (${d.role})`).join(', ')}
              . Required sign-offs: {selected.requiredSignoffs ?? 0}.
            </p>
            {selected.status === 'PENDING' ? (
              <RoleGate action="decideApproval">
                <label className="flex flex-col gap-1 text-sm text-fg-muted">
                  Decision reason (required)
                  <Input
                    aria-label="Decision reason"
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="Why approve or reject?"
                  />
                </label>
              </RoleGate>
            ) : null}
            {formState ? <DataStateView state={formState} /> : null}
            <p className="text-xs text-fg-muted">
              Withdrawing a filed request is <b>Planned</b> — there is no withdraw endpoint yet;
              let it expire or ask a checker to reject it.
            </p>
          </div>
        ) : null}
      </Drawer>
      {formResult ? <p className="mb-4 text-sm text-fg">{formResult}</p> : null}

      {state.status === 'error' ||
      state.status === 'forbidden' ||
      state.status === 'not-found' ||
      state.status === 'unavailable' ||
      state.status === 'not-configured' ? (
        <DataStateView state={state} onRetry={load} />
      ) : loading && !loaded ? (
        <SkeletonTable cols={8} />
      ) : !hasData ? (
        <DataStateView state={state} onRetry={load} />
      ) : null}

      {hasData ? (
        <>
          <LedgerTable label="Dual-control approval requests">
            <thead>
              <tr>
                <th>What</th>
                <th>Reason</th>
                <th>Target</th>
                <th>Requested by</th>
                <th>Sign-offs</th>
                <th>Status</th>
                <th>Expires</th>
                <th>Decide</th>
              </tr>
            </thead>
            <tbody>
              {items.map((row) => {
                // `decisions` arrives as `null` for records with no
                // decisions yet (Go nil slice); the API layer normalises
                // it to `[]`, and this guard is defence in depth — a
                // null must never crash the queue again.
                const decisions = row.decisions ?? []
                return (
                <tr key={row.approvalId} onClick={() => setSelected(row)} className="cursor-pointer">
                  <td>
                    {plainAction(row.action)}
                    <span className="block text-xs text-fg-muted">
                      Request <span className="font-mono">{shortId(row.approvalId)}</span> ·{' '}
                      {formatLagosTime(row.createdAt) ?? '—'}
                    </span>
                  </td>
                  <td>{row.reason || '—'}</td>
                  <td>
                    {row.targetType.replace(/[-_]+/g, ' ')}{' '}
                    <span className="font-mono" title={row.targetId}>{shortId(row.targetId)}</span>
                  </td>
                  <td>{plainActor(row.makerId)}</td>
                  <td>
                    {decisions.length} / {row.requiredSignoffs ?? 0}
                    {decisions.length > 0 ? ` (${decisions.map((d) => `${plainActor(d.by)} (${d.role})`).join(', ')})` : ''}
                  </td>
                  <td>
                    {row.status ? (
                      <StatusBadge status={row.status.toLowerCase()}>{row.status}</StatusBadge>
                    ) : (
                      '—'
                    )}
                    {row.executeError ? (
                      <span className="block text-xs text-danger-text">Running it failed: {row.executeError}</span>
                    ) : null}
                  </td>
                  <td>{formatLagosTime(row.expiresAt) ?? '—'}</td>
                  <td>
                    <button
                      type="button"
                      className={drawerButtonClass()}
                      onClick={(event) => {
                        event.stopPropagation()
                        setSelected(row)
                      }}
                    >
                      {row.status === 'PENDING' ? 'Decide' : 'Review'}
                    </button>
                  </td>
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
          <p className="mt-4 text-sm text-fg-muted">
            Requests expire after 24 hours (1 hour for emergency break-glass). If running an
            approved request fails, the error stays on the request — file a fresh one to try again.
          </p>
        </>
      ) : null}
    </>
  )
}
