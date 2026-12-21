import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Button } from '@heroui/react'
import {
  DataStateView,
  LedgerSection,
  PageHeader,
  SkeletonTable,
  stateForError,
  type DataState,
} from '../components/ui'
import RefreshBar from '../components/RefreshBar'
import {
  approveGoLiveRequest,
  fetchEntitlement,
  fetchGoLiveRequest,
  rejectGoLiveRequest,
  setEntitlement,
  type EntitlementRead,
  type GoLiveRequest,
} from '../api/developerApprover'
import { formatLagosTime } from '../lib/money'
import { useSessionUser } from '../auth/session-context'
import { maskPii, plainActor, useInstitutionNames } from './wave5-plain'
import {
  DecisionModal,
  EntitlementBadge,
  GoLiveBadge,
  KeysBadge,
  RoleNotice,
  useApproverAuthority,
} from './developerApproverShared'

type ModalKind = 'approve' | 'reject' | 'grant' | 'revoke' | null

/**
 * Go-live request detail (`/developer-go-live/:requestId`).
 * Approve / reject the request; grant / revoke the institution's
 * production entitlement. Every button stays visible — when it cannot
 * be used, the reason is written next to it (role, MFA, already
 * decided, self-decision, entitlement state). After any decision the
 * page refetches, so what you see is the backend's state, not a guess.
 */
export default function DeveloperGoLiveDetail() {
  const { requestId = '' } = useParams()
  const user = useSessionUser()
  const institutionName = useInstitutionNames()
  const { canDecide, reason: roleReason } = useApproverAuthority()
  const [row, setRow] = useState<GoLiveRequest | null>(null)
  const [entitlement, setEntitlementRead] = useState<EntitlementRead | null>(null)
  const [state, setState] = useState<DataState>({ status: 'loading' })
  const [loading, setLoading] = useState(true)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [modal, setModal] = useState<ModalKind>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const load = useCallback(() => {
    setLoading(true)
    fetchGoLiveRequest(requestId)
      .then(async (result) => {
        setRow(result)
        setLastUpdated(new Date())
        // Entitlement read-back is the authority for grant/revoke state.
        const ent = await fetchEntitlement(result.institution_id).catch(() => null)
        setEntitlementRead(ent)
      })
      .catch((error: unknown) => setState(stateForError(error)))
      .finally(() => setLoading(false))
  }, [requestId])

  useEffect(load, [load])

  if (!row) {
    return (
      <>
        <PageHeader
          title="Go-live request"
          breadcrumbs={[
            { label: 'Developer go-live', href: '/developer-go-live' },
            { label: 'Request' },
          ]}
        />
        {loading ? <SkeletonTable cols={2} /> : <DataStateView state={state} onRetry={load} />}
      </>
    )
  }

  const pending = row.status === 'pending_review'
  const isOwnRequest = user?.sub != null && user.sub === row.requested_by
  const entStatus = entitlement?.entitlement?.status ?? row.entitlement?.status ?? 'none'
  const keys = entitlement?.production_api_keys ?? row.production_api_keys
  const latestApproved = entitlement
    ? entitlement.latest_go_live_request?.status === 'approved'
    : row.status === 'approved'

  const decideBlocker = !canDecide
    ? roleReason
    : !pending
      ? `This request was already ${row.status}. A request is decided exactly once.`
      : isOwnRequest
        ? 'You made this request, so you cannot decide it. Another SupaCore admin must decide.'
        : null

  const grantBlocker = !canDecide
    ? roleReason
    : entStatus === 'entitled'
      ? 'Production access is already granted for this institution.'
      : !latestApproved
        ? 'Production access can only be granted after the latest go-live request is approved.'
        : null

  const revokeBlocker = !canDecide
    ? roleReason
    : entStatus !== 'entitled'
      ? 'There is no granted production access to revoke for this institution.'
      : null

  const afterDecision = (message: string) => {
    setNotice(message)
    load()
  }

  return (
    <>
      <PageHeader
        title="Go-live request"
        breadcrumbs={[
          { label: 'Developer go-live', href: '/developer-go-live' },
          { label: institutionName(row.institution_id) },
        ]}
      />
      <RefreshBar lastUpdated={lastUpdated} loading={loading} onRefresh={load} />
      <div className="mb-4 flex flex-col gap-3">
        <RoleNotice />
        {notice ? (
          <p role="status" className="border border-success/50 bg-success/10 px-3 py-2 text-sm">
            {notice}
          </p>
        ) : null}
      </div>

      <LedgerSection title="The request">
        <dl className="grid grid-cols-1 gap-x-8 gap-y-3 text-sm sm:grid-cols-2">
          <div><dt className="text-fg-muted">Institution</dt><dd className="font-semibold">{institutionName(row.institution_id)}</dd></div>
          <div><dt className="text-fg-muted">Status</dt><dd><GoLiveBadge status={row.status} /></dd></div>
          <div><dt className="text-fg-muted">Asked by</dt><dd>{plainActor(row.requested_by)}</dd></div>
          <div><dt className="text-fg-muted">Support contact</dt><dd>{row.support_contact ? maskPii(row.support_contact) : 'Not reported'}</dd></div>
          <div><dt className="text-fg-muted">Asked</dt><dd>{formatLagosTime(row.created_at) ?? row.created_at}</dd></div>
          <div>
            <dt className="text-fg-muted">Decided</dt>
            <dd>
              {row.decided_at
                ? `${formatLagosTime(row.decided_at) ?? row.decided_at} by ${plainActor(row.decided_by)}`
                : 'Not decided yet'}
            </dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-fg-muted">Why they want to go live</dt>
            <dd className="whitespace-pre-wrap">{row.notes || 'No note given.'}</dd>
          </div>
          {row.decision_note ? (
            <div className="sm:col-span-2">
              <dt className="text-fg-muted">Decision note</dt>
              <dd className="whitespace-pre-wrap">{row.decision_note}</dd>
            </div>
          ) : null}
        </dl>

        <div className="mt-5 flex flex-wrap items-center gap-2">
          <Button variant="primary" size="sm" isDisabled={decideBlocker != null} onPress={() => setModal('approve')}>
            Approve go-live
          </Button>
          <Button variant="secondary" size="sm" isDisabled={decideBlocker != null} onPress={() => setModal('reject')}>
            Reject go-live
          </Button>
          {decideBlocker ? <span className="text-[13px] text-fg-muted">{decideBlocker}</span> : null}
        </div>
      </LedgerSection>

      <LedgerSection title="Production access for this institution">
        <div className="flex flex-wrap items-center gap-2">
          <EntitlementBadge status={entStatus} />
          <KeysBadge keys={keys} />
        </div>
        <p className="mt-3 max-w-[72ch] text-sm text-fg-muted">
          Production keys unlock only when the latest go-live request is approved{' '}
          <em>and</em> production access is granted. Approving a request grants it in the same
          step. Revoking locks creating new production keys; keys already created keep working
          until they are revoked one by one.
        </p>
        {entitlement?.entitlement?.note ? (
          <p className="mt-2 text-sm">Last note: {entitlement.entitlement.note}</p>
        ) : null}
        <div className="mt-4 flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="primary" size="sm" isDisabled={grantBlocker != null} onPress={() => setModal('grant')}>
              Grant production access
            </Button>
            {grantBlocker ? <span className="text-[13px] text-fg-muted">{grantBlocker}</span> : null}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" size="sm" isDisabled={revokeBlocker != null} onPress={() => setModal('revoke')}>
              Revoke production access
            </Button>
            {revokeBlocker ? <span className="text-[13px] text-fg-muted">{revokeBlocker}</span> : null}
          </div>
        </div>
      </LedgerSection>

      <p className="mt-4 text-sm">
        <Link className="font-semibold text-accent-text underline" to="/developer-go-live">
          Back to the go-live queue
        </Link>
      </p>

      <DecisionModal
        open={modal === 'approve'}
        title="Approve go-live?"
        eyebrow={institutionName(row.institution_id)}
        consequence={
          <p>
            This approves the request and grants production access in the same step, so the
            institution can create production API keys. The person who asked is told.
          </p>
        }
        noteLabel="Approval note"
        noteRequired={false}
        confirmLabel="Approve go-live"
        onClose={() => setModal(null)}
        onConfirm={async (note) => {
          await approveGoLiveRequest(row.request_id, note)
          afterDecision('Approved. Production access is granted and production keys are unlocked for this institution.')
        }}
      />
      <DecisionModal
        open={modal === 'reject'}
        title="Reject go-live?"
        eyebrow={institutionName(row.institution_id)}
        consequence={
          <p>
            The institution stays locked out of production keys and is told your reason, so they
            can fix it and ask again.
          </p>
        }
        noteLabel="Reason for rejecting"
        noteRequired
        confirmLabel="Reject go-live"
        danger
        onClose={() => setModal(null)}
        onConfirm={async (note) => {
          await rejectGoLiveRequest(row.request_id, note)
          afterDecision('Rejected. The institution has been told the reason.')
        }}
      />
      <DecisionModal
        open={modal === 'grant'}
        title="Grant production access?"
        eyebrow={institutionName(row.institution_id)}
        consequence={
          <p>
            The latest go-live request is approved, so granting unlocks production API key
            creation for this institution.
          </p>
        }
        noteLabel="Grant note"
        noteRequired={false}
        confirmLabel="Grant production access"
        onClose={() => setModal(null)}
        onConfirm={async (note) => {
          await setEntitlement(row.institution_id, 'entitled', note)
          afterDecision('Production access granted. Production keys are unlocked.')
        }}
      />
      <DecisionModal
        open={modal === 'revoke'}
        title="Revoke production access?"
        eyebrow={institutionName(row.institution_id)}
        consequence={
          <p>
            Creating new production API keys locks again at once. Keys already created are{' '}
            <strong>not</strong> switched off — revoke those one by one if they must die too.
            The institution is told your reason.
          </p>
        }
        noteLabel="Reason for revoking"
        noteRequired
        confirmLabel="Revoke production access"
        danger
        onClose={() => setModal(null)}
        onConfirm={async (note) => {
          await setEntitlement(row.institution_id, 'revoked', note)
          afterDecision('Production access revoked. Creating production keys is locked again.')
        }}
      />
    </>
  )
}
