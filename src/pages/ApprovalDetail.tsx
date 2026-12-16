import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Input } from '@heroui/react'
import {
  DataStateView,
  DiffView,
  LedgerDl,
  LedgerSection,
  PageHeader,
  SkeletonTable,
  StatusBadge,
  drawerButtonClass,
  stateForError,
  type DataState,
} from '../components/ui'
import RefreshBar from '../components/RefreshBar'
import { RoleGate, useSessionUser } from '../auth/session-context'
import {
  decideApproval,
  fetchApproval,
  newIdempotencyKey,
  type ApprovalRecord,
} from '../api'
import { formatLagosTime } from '../lib/money'
import { approvalDiff } from './approvalDiff'
import { plainAction, plainActor, shortId } from './wave5-plain'

/**
 * Approval detail page (`/approvals/:id`) — Wave B. Dedicated
 * page, never a drawer: what changes, who filed it, sign-offs,
 * and the decision. Maker cannot approve their own request.
 */
export default function ApprovalDetail() {
  const { id = '' } = useParams()
  const sessionUser = useSessionUser()
  const [record, setRecord] = useState<ApprovalRecord | null>(null)
  const [state, setState] = useState<DataState>({ status: 'loading' })
  const [loading, setLoading] = useState(true)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [reason, setReason] = useState('')
  const [formState, setFormState] = useState<DataState | null>(null)
  const [formResult, setFormResult] = useState<string | null>(null)

  const load = useCallback(() => {
    setLoading(true)
    setState({ status: 'loading' })
    fetchApproval(id)
      .then((result) => {
        setRecord(result)
        setState({ status: 'empty', title: '', description: '' })
      })
      .catch((error: unknown) => setState(stateForError(error)))
      .finally(() => {
        setLoading(false)
        setLastUpdated(new Date())
      })
  }, [id])

  useEffect(() => {
    load()
  }, [load])

  const decide = (decision: 'approve' | 'reject') => {
    if (!record) return
    if (!reason.trim()) {
      setFormState({ status: 'error', message: 'A reason is required to approve or reject.' })
      return
    }
    setFormState({ status: 'loading' })
    decideApproval(record.approvalId, decision, reason.trim(), {
      idempotencyKey: newIdempotencyKey(),
    })
      .then((updated) => {
        setRecord(updated)
        const note =
          updated.status === 'PENDING'
            ? ' — partial sign-off recorded: the request stays PENDING until the remaining sign-off arrives.'
            : ''
        setFormResult(
          `Request ${shortId(updated.approvalId)} ${updated.status.toLowerCase()}${note}${
            updated.executeError ? ` Running it failed: ${updated.executeError}` : ''
          }`,
        )
        setFormState(null)
        setReason('')
      })
      .catch((error: unknown) => setFormState(stateForError(error)))
  }

  const isMaker = sessionUser != null && record != null && record.makerId === sessionUser.sub
  const decisions = record?.decisions ?? []

  return (
    <>
      <PageHeader
        title={record ? plainAction(record.action) : 'Approval'}
        breadcrumbs={[{ label: 'Approvals', href: '/approvals' }, { label: shortId(id) }]}
        actions={
          record ? (
            <StatusBadge status={record.status.toLowerCase()}>{record.status}</StatusBadge>
          ) : undefined
        }
      />
      <RefreshBar lastUpdated={lastUpdated} fetchMs={null} loading={loading} onRefresh={load} />
      {state.status === 'loading' && !record ? <SkeletonTable cols={2} /> : null}
      {state.status !== 'loading' && state.status !== 'empty' ? (
        <DataStateView state={state} onRetry={load} />
      ) : null}
      {formResult ? (
        <p className="mb-3 text-sm text-fg" role="status">
          {formResult}
        </p>
      ) : null}
      {record ? (
        <>
          <LedgerDl
            rows={[
              { term: 'What', value: plainAction(record.action) },
              {
                term: 'Target',
                value: (
                  <>
                    {record.targetType === 'institution' ? <Link className="font-semibold text-accent-text underline" to={`/institutions/${record.targetId}`}>{String((record.payload as any)?.name ?? 'Institution')}</Link> : String((record.payload as any)?.name ?? (record.payload as any)?.legalName ?? record.targetType.replace(/[-_]+/g, ' '))}{' '}
                    <span className="font-mono text-xs">{record.targetId}</span>
                  </>
                ),
              },
              { term: 'Reason for the request', value: record.reason || '—' },
              { term: 'Requested by', value: record.makerId === sessionUser?.sub ? (sessionUser.name || 'You') : plainActor(record.makerId) },
              { term: 'Filed', value: formatLagosTime(record.createdAt) ?? '—' },
              { term: 'Expires', value: record.status === 'PENDING' ? (formatLagosTime(record.expiresAt) ?? '—') : '—' },
              { term: 'Decided', value: formatLagosTime(record.decidedAt) ?? '—' },
              { term: 'Executed', value: formatLagosTime(record.executedAt) ?? '—' },
              {
                term: 'Sign-offs',
                value: `${decisions.length} / ${record.requiredSignoffs ?? 0}${
                  decisions.length > 0
                    ? ` (${decisions.map((d) => `${plainActor(d.by)} (${d.role})`).join(', ')})`
                    : ' — none yet'
                }`,
              },
              { term: 'Reference', value: <span className="font-mono text-xs">{record.approvalId}</span> },
            ]}
          />
          {record.executeError ? (
            <p className="mt-3 text-sm font-medium text-danger-text" role="alert">
              Running it failed: {record.executeError}
            </p>
          ) : null}
          <LedgerSection title="Timeline">
            <ol className="flex flex-col gap-1 text-sm text-fg">
              <li>Filed {formatLagosTime(record.createdAt) ?? '—'} by {record.makerId === sessionUser?.sub ? (sessionUser.name || 'You') : plainActor(record.makerId)}</li>
              {decisions.map((d, i) => <li key={i}>{d.role} sign-off {formatLagosTime(d.at) ?? '—'} by {plainActor(d.by)}</li>)}
              {record.executedAt ? <li>Executed {formatLagosTime(record.executedAt)}</li> : null}
              {record.status === 'PENDING' ? <li>Waiting — expires {formatLagosTime(record.expiresAt) ?? '—'}</li> : null}
            </ol>
          </LedgerSection>
          <LedgerSection title="What changes">
            {approvalDiff(record).length === 0 ? (
              <p className="text-sm text-fg-muted">No filed parameters.</p>
            ) : (
              <DiffView rows={approvalDiff(record)} />
            )}
          </LedgerSection>
          {record.status === 'PENDING' ? (
            <LedgerSection title="Decision">
              <RoleGate action="decideApproval">
                {isMaker ? (
                  <p className="mb-3 text-sm font-medium text-danger-text" role="alert">
                    You filed this request — a different person must decide it.
                  </p>
                ) : null}
                <label className="flex max-w-xl flex-col gap-1 text-sm text-fg-muted">
                  Decision reason (required)
                  <Input
                    aria-label="Decision reason"
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="Why approve or reject?"
                  />
                </label>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    className={drawerButtonClass('primary')}
                    disabled={isMaker || formState?.status === 'loading'}
                    onClick={() => decide('approve')}
                  >
                    Approve
                  </button>
                  <button
                    type="button"
                    className={drawerButtonClass('danger')}
                    disabled={formState?.status === 'loading'}
                    onClick={() => decide('reject')}
                  >
                    Reject
                  </button>
                  <Link className={drawerButtonClass()} to="/approvals">
                    Back to Approvals
                  </Link>
                </div>
                {formState && formState.status !== 'loading' ? (
                  <DataStateView state={formState} />
                ) : null}
              </RoleGate>
            </LedgerSection>
          ) : null}
        </>
      ) : null}
    </>
  )
}
