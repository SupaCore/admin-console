import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Input } from '@heroui/react'
import {
  DataStateView,
  DiffView,
  LedgerDl,
  LedgerSection,
  Modal,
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
import { approvalActionLabel, cleanText, expiryLabel, plainAction, plainActor, shortId, useInstitutionNames } from './wave5-plain'
import { canonicalLabel } from '../lib/labels'

/**
 * Plain approval text/status for this page (kept local so the
 * detail chunk does not pull in the list page; mirrors the list's
 * helpers). Backend JSON is unwrapped to its human field or
 * omitted — raw JSON never renders.
 */
function plainApprovalText(value: unknown): string | null {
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
  return /^[a-z]+(?:[_-][a-z0-9]+)+$/i.test(text) ? text.replace(/[_-]+/g, ' ') : text
}

function approvalStatusToken(value: unknown): string {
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

function plainApprovalStatus(value: unknown): string {
  const token = approvalStatusToken(value)
  if (!token) return 'Status not reported'
  return APPROVAL_STATUS_LABELS[token] ?? canonicalLabel(token.toLowerCase(), 'Status not reported')
}

function plainApprovalAction(row: { action?: string | null; actionLabel?: string | null }): string {
  const label = cleanText(row.actionLabel)
  if (label && /^[{[]/.test(label)) return plainApprovalText(label) ?? plainAction(row.action)
  return approvalActionLabel(row)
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

function plainSignoffLabel(
  decisions: Array<{ by?: string | null; role?: string | null }>,
  required: number | null | undefined,
  requiredRoles: string[] | null | undefined,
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
          const name = plainActor(plainApprovalText(d.by))
          return role ? `${name} (${role})` : name
        })
        .join(', ')})`
    : ' — none yet'
  return `${head}${roleText}${who}`
}

/**
 * One diff value in plain words. approvalDiff stringifies nested
 * payload objects; here a JSON value becomes "Daily limit: 5,000;
 * Currency: NGN" style text (status codes plain-labelled), and an
 * unparseable JSON fragment becomes an honest placeholder.
 */
function plainDiffValue(value: string): string {
  const text = value.trim()
  if (!/^[{[]/.test(text)) {
    if (/^[A-Z]+(?:_[A-Z]+)+$/.test(text)) return plainApprovalStatus(text)
    // Never fall back to the raw string: a value plainApprovalText
    // rejects carries braces/quotes/a JSON fragment, so say so plainly.
    return plainApprovalText(text) ?? 'Details recorded'
  }
  try {
    const parsed: unknown = JSON.parse(text)
    if (Array.isArray(parsed)) {
      const items = parsed
        .map((item) =>
          item && typeof item === 'object'
            ? plainDiffValue(JSON.stringify(item))
            : typeof item === 'string' && /^[{[]/.test(item.trim())
              ? (plainApprovalText(item) ?? plainDiffValue(item))
              : plainApprovalText(String(item)),
        )
        .filter(Boolean)
      return items.length ? items.join(', ') : 'None recorded'
    }
    if (parsed && typeof parsed === 'object') {
      const parts = Object.entries(parsed as Record<string, unknown>).map(([key, entry]) => {
        const label = /[{}[\]"]/.test(key)
          ? 'Detail'
          : canonicalLabel(key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase(), 'Detail')
        if (entry && typeof entry === 'object') return `${label}: ${plainDiffValue(JSON.stringify(entry))}`
        if (entry === null || entry === '') return `${label}: Not set`
        const raw = String(entry)
        const plain =
          key.toLowerCase() === 'status' || key.toLowerCase() === 'code'
            ? plainApprovalStatus(raw)
            : (plainApprovalText(raw) ??
              // Stringified JSON with no human field (e.g.
              // limits: '{"daily":5000}') summarises in plain words;
              // anything else unplain is a placeholder — never the
              // raw braces/quotes/JSON.
              (/^[{[]/.test(raw.trim()) ? plainDiffValue(raw) : 'Details recorded'))
        return `${label}: ${plain}`
      })
      return parts.length ? parts.join('; ') : 'Details recorded'
    }
    return plainApprovalText(String(parsed)) ?? 'Details recorded'
  } catch {
    return 'Details recorded'
  }
}

/**
 * Approval detail page (`/approvals/:id`) — Wave B. Dedicated
 * page, never a drawer: what changes, who filed it, sign-offs,
 * and the decision. Maker cannot approve their own request.
 */
export default function ApprovalDetail() {
  const { id = '' } = useParams()
  const sessionUser = useSessionUser()
  const institutionName = useInstitutionNames()
  const [record, setRecord] = useState<ApprovalRecord | null>(null)
  const [state, setState] = useState<DataState>({ status: 'loading' })
  const [loading, setLoading] = useState(true)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [reason, setReason] = useState('')
  const [formState, setFormState] = useState<DataState | null>(null)
  const [formResult, setFormResult] = useState<string | null>(null)
  const [decision, setDecision] = useState<'approve' | 'reject' | null>(null)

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
          approvalStatusToken(updated.status) === 'PENDING'
            ? ' — partial sign-off recorded: the request stays Pending until the remaining sign-off arrives.'
            : ''
        setFormResult(
          `Request ${shortId(updated.approvalId)} ${plainApprovalStatus(updated.status).toLowerCase()}${note}${
            updated.executeError
              ? ` Running it failed${plainApprovalText(updated.executeError) ? `: ${plainApprovalText(updated.executeError)}` : '.'}`
              : ''
          }`,
        )
        setFormState(null)
        setReason('')
        setDecision(null)
      })
      .catch((error: unknown) => setFormState(stateForError(error)))
  }

  const isMaker = sessionUser != null && record != null && record.makerId === sessionUser.sub
  const decisions = record?.decisions ?? []
  const statusToken = approvalStatusToken(record?.status)
  const isPending = statusToken === 'PENDING'

  return (
    <>
      <PageHeader
        title={record ? plainApprovalAction(record) : 'Approval'}
        breadcrumbs={[{ label: 'Approvals', href: '/approvals' }, { label: shortId(id) }]}
        actions={
          record ? (
            <span className="flex flex-wrap items-center justify-end gap-2">
              <StatusBadge status={statusToken.toLowerCase() || 'unknown'}>{plainApprovalStatus(record.status)}</StatusBadge>
              {isPending ? (
                <RoleGate action="decideApproval">
                  <button type="button" className={drawerButtonClass('primary')} disabled={isMaker} onClick={() => setDecision('approve')}>Approve</button>
                  <button type="button" className={drawerButtonClass('danger')} disabled={isMaker} onClick={() => setDecision('reject')}>Reject</button>
                </RoleGate>
              ) : null}
            </span>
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
              { term: 'What', value: plainApprovalAction(record) },
              {
                term: 'Target',
                value: (
                  <>
                    {record.targetType === 'institution' ? <Link className="font-semibold text-accent-text underline" to={`/institutions/${record.targetId}`}>{plainApprovalText((record.payload as any)?.name) ?? institutionName(record.targetId)}</Link> : (plainApprovalText((record.payload as any)?.name) ?? plainApprovalText((record.payload as any)?.legalName) ?? plainApprovalText((record.payload as any)?.email) ?? canonicalLabel(plainApprovalText(record.targetType), 'Target not reported'))}{' '}
                    <span className="font-mono text-xs">{record.targetId}</span>
                  </>
                ),
              },
              { term: 'Reason for the request', value: plainApprovalText(record.reason) ?? '—' },
              { term: 'Requested by', value: record.makerId === sessionUser?.sub ? (sessionUser.name || 'You') : plainActor(plainApprovalText(record.makerId)) },
              { term: 'Filed', value: formatLagosTime(record.createdAt) ?? '—' },
              { term: 'Expires', value: expiryLabel(record.expiresAt, statusToken) },
              { term: 'Decided', value: formatLagosTime(record.decidedAt) ?? '—' },
              { term: 'Executed', value: formatLagosTime(record.executedAt) ?? '—' },
              {
                term: 'Sign-offs',
                value: plainSignoffLabel(decisions, record.requiredSignoffs, record.requiredSignoffRoles),
              },
              { term: 'Reference', value: <span className="font-mono text-xs">{record.approvalId}</span> },
            ]}
          />
          {record.executeError ? (
            <p className="mt-3 text-sm font-medium text-danger-text" role="alert">
              Running it failed{plainApprovalText(record.executeError) ? `: ${plainApprovalText(record.executeError)}` : '.'}
            </p>
          ) : null}
          <LedgerSection title="Timeline">
            <ol className="flex flex-col gap-1 text-sm text-fg">
              <li>{`Filed ${formatLagosTime(record.createdAt) ?? '—'} by ${record.makerId === sessionUser?.sub ? (sessionUser.name || 'You') : plainActor(plainApprovalText(record.makerId))}`}</li>
              {decisions.map((d, i) => <li key={i}>{`${plainSignoffRole(d.role) || 'Sign-off'} sign-off ${formatLagosTime(d.at) ?? 'time not reported'} by ${plainActor(plainApprovalText(d.by))}`}</li>)}
              {record.executedAt ? <li>{`Executed ${formatLagosTime(record.executedAt)}`}</li> : null}
              {isPending ? <li>{`Waiting — expires ${expiryLabel(record.expiresAt, statusToken)}`}</li> : null}
            </ol>
          </LedgerSection>
          <LedgerSection title="What changes">
            {approvalDiff(record).length === 0 ? (
              <p className="text-sm text-fg-muted">No filed parameters.</p>
            ) : (
              <DiffView rows={approvalDiff(record).map((row) => ({ ...row, before: plainDiffValue(row.before), after: plainDiffValue(row.after) }))} />
            )}
          </LedgerSection>
          {isPending && isMaker ? (
            <p className="mt-4 text-sm font-medium text-danger-text" role="alert">You filed this request — a different person must decide it.</p>
          ) : null}
          {decision ? (
            <Modal open title={decision === 'approve' ? 'Approve this request' : 'Reject this request'} eyebrow="Decision" onClose={() => setDecision(null)}>
              <div className="flex flex-col gap-4">
                <label className="flex flex-col gap-1 text-sm text-fg-muted">
                  Decision reason (required)
                  <Input aria-label="Decision reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder={decision === 'approve' ? 'Why approve?' : 'Why reject?'} />
                </label>
                {formState && formState.status !== 'loading' ? <DataStateView state={formState} /> : null}
                <div className="flex flex-wrap gap-2">
                  <button type="button" className={drawerButtonClass(decision === 'approve' ? 'primary' : 'danger')} disabled={!reason.trim() || formState?.status === 'loading'} onClick={() => decide(decision)}>
                    {formState?.status === 'loading' ? 'Saving…' : decision === 'approve' ? 'Approve' : 'Reject'}
                  </button>
                  <button type="button" className={drawerButtonClass()} onClick={() => setDecision(null)}>Cancel</button>
                </div>
              </div>
            </Modal>
          ) : null}
        </>
      ) : null}
    </>
  )
}
