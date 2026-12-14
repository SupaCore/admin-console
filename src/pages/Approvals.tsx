import { useCallback, useEffect, useState } from 'react'
import { Alert, Button, Card, Input, Table } from '@heroui/react'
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

/**
 * Approvals queue — Wave 5.
 *
 * Every privileged action files here first and runs only when a
 * second, different person approves (you cannot approve your own
 * request). Month-end close needs an admin and a compliance officer.
 * Requests expire after 24 hours (1 hour for emergency break-glass);
 * an expired request cannot run. If running an approved request
 * fails, the error is shown on the request — file a fresh one.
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

      {selected ? (
        <RoleGate action="decideApproval">
        <Card className="mb-4 border border-line bg-canvas-elevated">
          <Card.Header>
            <Card.Title>{plainAction(selected.action)} — decide</Card.Title>
          </Card.Header>
          <Card.Content className="flex flex-col gap-3">
            <Alert>
              <Alert.Indicator />
              <Alert.Content>
                <Alert.Title>Second person required</Alert.Title>
                <Alert.Description>
                  {plainAction(selected.action)} on {selected.targetType.replace(/[-_]+/g, ' ')}{' '}
                  <span className="font-mono">{shortId(selected.targetId)}</span>, requested by{' '}
                  {plainActor(selected.makerId)}. You cannot approve your own request. Month-end
                  close needs an admin and a compliance officer — two different people. Expires{' '}
                  {formatLagosTime(selected.expiresAt) ?? '—'} — expired approvals cannot execute.
                </Alert.Description>
              </Alert.Content>
            </Alert>
            <p className="text-sm">
              Reason for the request: {selected.reason}. Sign-offs so far:{' '}
              {(selected.decisions ?? []).length === 0
                ? 'none'
                : (selected.decisions ?? []).map((d) => `${plainActor(d.by)} (${d.role})`).join(', ')}
              . Required sign-offs: {selected.requiredSignoffs ?? 0}.
            </p>
            <label className="flex flex-col gap-1 text-sm text-fg-muted">
              Decision reason (required)
              <Input aria-label="Decision reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why approve or reject?" />
            </label>
            <div className="flex gap-2">
              <Button variant="primary" size="sm" onPress={() => decide('approve')}>
                Approve
              </Button>
              <Button variant="secondary" size="sm" onPress={() => decide('reject')}>
                Reject
              </Button>
              <Button variant="secondary" size="sm" onPress={() => setSelected(null)}>
                Cancel
              </Button>
            </div>
            {formState ? <DataStateView state={formState} /> : null}
          </Card.Content>
        </Card>
        </RoleGate>
      ) : null}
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
          <div className="overflow-hidden rounded-[var(--radius-panel)] border border-line bg-canvas-elevated">
          <Table aria-label="Dual-control approval requests">
            <Table.Content>
            <Table.Header>
              <Table.Column isRowHeader>What</Table.Column>
              <Table.Column>Reason</Table.Column>
              <Table.Column>Target</Table.Column>
              <Table.Column>Requested by</Table.Column>
              <Table.Column>Sign-offs</Table.Column>
              <Table.Column>Status</Table.Column>
              <Table.Column>Expires</Table.Column>
              <Table.Column>Decide</Table.Column>
            </Table.Header>
            <Table.Body>
              {items.map((row) => {
                // `decisions` arrives as `null` for records with no
                // decisions yet (Go nil slice); the API layer normalises
                // it to `[]`, and this guard is defence in depth — a
                // null must never crash the queue again.
                const decisions = row.decisions ?? []
                return (
                <Table.Row key={row.approvalId}>
                  <Table.Cell>
                    {plainAction(row.action)}
                    <span className="block text-xs text-fg-muted">
                      Request <span className="font-mono">{shortId(row.approvalId)}</span> ·{' '}
                      {formatLagosTime(row.createdAt) ?? '—'}
                    </span>
                  </Table.Cell>
                  <Table.Cell>{row.reason || '—'}</Table.Cell>
                  <Table.Cell>
                    {row.targetType.replace(/[-_]+/g, ' ')}{' '}
                    <span className="font-mono" title={row.targetId}>{shortId(row.targetId)}</span>
                  </Table.Cell>
                  <Table.Cell>{plainActor(row.makerId)}</Table.Cell>
                  <Table.Cell>
                    {decisions.length} / {row.requiredSignoffs ?? 0}
                    {decisions.length > 0 ? ` (${decisions.map((d) => `${plainActor(d.by)} (${d.role})`).join(', ')})` : ''}
                  </Table.Cell>
                  <Table.Cell>
                    {row.status ? (
                      <StatusBadge status={row.status.toLowerCase()}>{row.status}</StatusBadge>
                    ) : (
                      '—'
                    )}
                    {row.executeError ? (
                      <span className="block text-xs text-danger">Running it failed: {row.executeError}</span>
                    ) : null}
                  </Table.Cell>
                  <Table.Cell>{formatLagosTime(row.expiresAt) ?? '—'}</Table.Cell>
                  <Table.Cell>
                    {row.status === 'PENDING' ? (
                      <Button variant="secondary" size="sm" onPress={() => setSelected(row)}>
                        Decide
                      </Button>
                    ) : (
                      <span className="text-fg-muted">—</span>
                    )}
                  </Table.Cell>
                </Table.Row>
                )
              })}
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
          <p className="mt-4 text-sm text-fg-muted">
            Requests expire after 24 hours (1 hour for emergency break-glass). If running an
            approved request fails, the error stays on the request — file a fresh one to try again.
          </p>
        </>
      ) : null}
    </>
  )
}
