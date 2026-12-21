import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Button } from '@heroui/react'
import {
  DataStateView,
  LedgerSection,
  PageHeader,
  SkeletonTable,
  StatusBadge,
  stateForError,
  type DataState,
} from '../components/ui'
import RefreshBar from '../components/RefreshBar'
import {
  decideRevocationApproval,
  fetchRevocationApproval,
  type RevocationApproval,
} from '../api/developerApprover'
import { formatLagosTime } from '../lib/money'
import { DecisionModal, RoleNotice, useApproverAuthority } from './developerApproverShared'
import { useSessionUser } from '../auth/session-context'
import { REVOCATION_LABELS } from './DeveloperRevocationApprovals'
import { plainActor, useInstitutionNames } from './wave5-plain'

/**
 * One revocation approval (`/developer-go-live/revocation-approvals/:id`).
 * Approve kills the key; reject keeps it active. The person who filed
 * it cannot approve their own filing. Buttons stay visible with the
 * reason written next to them when they cannot be used.
 * Admin contract: GET/POST /api/v1/admin/developer-revocation-approvals/:id
 * (approve/reject body {}), admin + MFA, Idempotency-Key on mutations.
 */
export default function DeveloperRevocationApprovalDetail() {
  const { approvalId = '' } = useParams()
  const { canDecide, reason: roleReason } = useApproverAuthority()
  const user = useSessionUser()
  const institutionName = useInstitutionNames()
  const [row, setRow] = useState<RevocationApproval | null>(null)
  const [state, setState] = useState<DataState>({ status: 'loading' })
  const [loading, setLoading] = useState(true)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [modal, setModal] = useState<'approve' | 'reject' | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const load = useCallback(() => {
    setLoading(true)
    fetchRevocationApproval(approvalId)
      .then((result) => {
        setRow(result)
        setLastUpdated(new Date())
      })
      .catch((error: unknown) => setState(stateForError(error)))
      .finally(() => setLoading(false))
  }, [approvalId])

  useEffect(load, [load])

  if (!row) {
    return (
      <>
        <PageHeader
          title="Revocation approval"
          breadcrumbs={[
            { label: 'Key revocation approvals', href: '/developer-go-live/revocation-approvals' },
            { label: 'Approval' },
          ]}
        />
        {loading ? <SkeletonTable cols={2} /> : <DataStateView state={state} onRetry={load} />}
      </>
    )
  }

  const pending = row.status === 'pending'
  const approveBlocker = !canDecide
    ? roleReason
    : !pending
      ? `This approval is ${REVOCATION_LABELS[row.status].toLowerCase()} and cannot be decided again.`
      : user?.sub != null && user.sub === row.maker_subject
        ? 'You filed this revocation, so a different person must approve it. You can reject it to cancel.'
        : !row.can_approve
          ? 'The backend says you cannot approve this one.'
          : null
  const rejectBlocker = !canDecide
    ? roleReason
    : !pending
      ? `This approval is ${REVOCATION_LABELS[row.status].toLowerCase()} and cannot be decided again.`
      : !row.can_reject
        ? 'The backend says you cannot reject this one.'
        : null

  return (
    <>
      <PageHeader
        title="Revocation approval"
        breadcrumbs={[
          { label: 'Key revocation approvals', href: '/developer-go-live/revocation-approvals' },
          { label: row.key_name || 'Key' },
        ]}
      />
      <RefreshBar lastUpdated={lastUpdated} loading={loading} onRefresh={load} />
      <div className="mb-4 flex flex-col gap-3">
        <RoleNotice />
        {notice ? (
          <p role="status" className="border border-success/50 bg-success/10 px-3 py-2 text-sm">{notice}</p>
        ) : null}
      </div>

      <LedgerSection title="The filing">
        <dl className="grid grid-cols-1 gap-x-8 gap-y-3 text-sm sm:grid-cols-2">
          <div><dt className="text-fg-muted">Key</dt><dd className="font-semibold">{row.key_name || 'Unnamed key'}</dd></div>
          <div>
            <dt className="text-fg-muted">Status</dt>
            <dd>
              <StatusBadge status={row.status === 'pending' ? 'pending' : row.status}>
                {REVOCATION_LABELS[row.status]}
              </StatusBadge>
            </dd>
          </div>
          <div><dt className="text-fg-muted">Key prefix</dt><dd className="font-mono">{row.key_prefix ? `${row.key_prefix}…` : '—'}</dd></div>
          <div><dt className="text-fg-muted">Environment</dt><dd>{row.key_environment || '—'}</dd></div>
          <div><dt className="text-fg-muted">Institution</dt><dd>{institutionName(row.institution_id)}</dd></div>
          <div><dt className="text-fg-muted">Filed by</dt><dd>{plainActor(row.maker_subject)}</dd></div>
          <div><dt className="text-fg-muted">Filed</dt><dd>{formatLagosTime(row.created_at) ?? row.created_at}</dd></div>
          <div><dt className="text-fg-muted">Expires</dt><dd>{formatLagosTime(row.expires_at) ?? row.expires_at}</dd></div>
          <div className="sm:col-span-2">
            <dt className="text-fg-muted">Reason</dt>
            <dd className="whitespace-pre-wrap">{row.reason || 'No reason given.'}</dd>
          </div>
          {row.decided_at ? (
            <div>
              <dt className="text-fg-muted">Decided</dt>
              <dd>{formatLagosTime(row.decided_at) ?? row.decided_at} by {plainActor(row.approver)}</dd>
            </div>
          ) : null}
        </dl>

        <div className="mt-5 flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="primary" size="sm" isDisabled={approveBlocker != null} onPress={() => setModal('approve')}>
              Approve — revoke this key
            </Button>
            {approveBlocker ? <span className="text-[13px] text-fg-muted">{approveBlocker}</span> : null}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" size="sm" isDisabled={rejectBlocker != null} onPress={() => setModal('reject')}>
              Reject — key stays active
            </Button>
            {rejectBlocker ? <span className="text-[13px] text-fg-muted">{rejectBlocker}</span> : null}
          </div>
        </div>
      </LedgerSection>

      <p className="mt-4 text-sm">
        <Link className="font-semibold text-accent-text underline" to="/developer-go-live/revocation-approvals">
          Back to revocation approvals
        </Link>
      </p>

      <DecisionModal
        open={modal === 'approve'}
        title="Revoke this key?"
        eyebrow={row.key_name || institutionName(row.institution_id)}
        consequence={<p>The key stops working at once and cannot be brought back. Anything using it will start failing.</p>}
        noteLabel="Approval note"
        noteRequired={false}
        confirmLabel="Approve — revoke this key"
        danger
        onClose={() => setModal(null)}
        onConfirm={async () => {
          await decideRevocationApproval(row.approval_id, true)
          setNotice('Approved. The key is revoked.')
          load()
        }}
      />
      <DecisionModal
        open={modal === 'reject'}
        title="Keep this key active?"
        eyebrow={row.key_name || institutionName(row.institution_id)}
        consequence={<p>The filing is closed and the key keeps working. A fresh revocation can be filed later if needed.</p>}
        noteLabel="Rejection note"
        noteRequired={false}
        confirmLabel="Reject — key stays active"
        onClose={() => setModal(null)}
        onConfirm={async () => {
          await decideRevocationApproval(row.approval_id, false)
          setNotice('Rejected. The key stays active.')
          load()
        }}
      />
    </>
  )
}
