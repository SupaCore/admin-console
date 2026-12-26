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


export default function DeveloperGoLiveDetail() {
  const { requestId = '' } = useParams()
  const user = useSessionUser()
  const resolveInstitutionName = useInstitutionNames()
  const institutionName = (id: string | null | undefined) =>
    plainName(resolveInstitutionName(id))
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

  const status = goLiveStatus(row.status)
  const pending = status === 'pending_review'
  const isOwnRequest = user?.sub != null && user.sub === row.requested_by
  const entStatus = entitlementStatus(
    entitlement?.entitlement?.status ?? row.entitlement?.status,
  )
  const keys = keysState(entitlement?.production_api_keys ?? row.production_api_keys)
  const latestApproved = entitlement
    ? goLiveStatus(entitlement.latest_go_live_request?.status) === 'approved'
    : status === 'approved'
  const institution = institutionName(row.institution_id)
  const institutionKnown = institution !== 'Institution not reported'
  const requester = plainName(plainActor(row.requested_by))
  const decider = plainName(plainActor(row.decided_by))

  const decideBlocker = !canDecide
    ? roleReason
    : !pending
      ? `This request was already ${status === 'approved' ? 'approved' : status === 'rejected' ? 'rejected' : plainStateWords(row.status).toLowerCase()}. A request is decided exactly once.`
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
          { label: institutionKnown ? institution : 'Request' },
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
          <div><dt className="text-fg-muted">Institution</dt><dd className="font-semibold break-words">{institution}</dd></div>
          <div><dt className="text-fg-muted">Status</dt><dd>{status ? <GoLiveBadge status={status} /> : <StatusBadge status="unknown">{plainStateWords(row.status)}</StatusBadge>}</dd></div>
          <div><dt className="text-fg-muted">Asked by</dt><dd>{!institutionKnown && (requester === 'Name not reported' || requester === 'Not reported') ? '—' : requester}</dd></div>
          <div><dt className="text-fg-muted">Support contact</dt><dd>{row.support_contact ? maskPii(row.support_contact) : 'No support contact given'}</dd></div>
          <div><dt className="text-fg-muted">Asked</dt><dd>{formatLagosTime(row.created_at) ?? 'Date not reported'}</dd></div>
          <div>
            <dt className="text-fg-muted">Decided</dt>
            <dd>
              {row.decided_at
                ? `${formatLagosTime(row.decided_at) ?? 'Date not reported'}${decider !== 'Name not reported' && decider !== 'Not reported' ? ` by ${decider}` : ''}`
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
          {entStatus ? (
            <EntitlementBadge status={entStatus} />
          ) : (
            <StatusBadge status="unknown">Production access not reported</StatusBadge>
          )}
          {keys ? <KeysBadge keys={keys} /> : null}
        </div>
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
        eyebrow={institutionKnown ? institution : 'Go-live request'}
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
        eyebrow={institutionKnown ? institution : 'Go-live request'}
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
        eyebrow={institutionKnown ? institution : 'Go-live request'}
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
        eyebrow={institutionKnown ? institution : 'Go-live request'}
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
