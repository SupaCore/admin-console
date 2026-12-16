import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import {
  DataStateView,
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
import { TextField } from '../components/forms'
import RefreshBar from '../components/RefreshBar'
import { useSessionUser } from '../auth/session-context'
import { useSessionInstitutionId } from './wave5-plain'
import {
  approveKyb,
  createOnboardingCase,
  decideOnboardingCase,
  fetchInstitutionDetail,
  fetchInstitutions,
  fetchOnboarding,
  newIdempotencyKey,
  onboardingCaseId,
  submitOnboardingCase,
  type InstitutionDetail,
} from '../api'
import { formatLagosTime } from '../lib/money'
import { institutionTypeLabel, jurisdictionLabel } from './institutionShared'
import {
  defaultKybExpiry,
  deriveKybStatus,
  kybAction,
  kybExpiryState,
  mergeSubmissions,
  type KybSubmission,
} from './kybShared'

/**
 * KYB / KYC submission detail (`/kyb/:institutionId`) — Wave B.
 * Dedicated page per submission. Primary action follows the
 * submission state: active with approved KYB → View (no
 * decision owed); onboarded → Approve; not onboarded and not
 * active → Onboard. Decisions open a form modal; nothing is
 * decided from the list row.
 */
type Mode = 'primary' | 'reject' | 'request-changes'

export default function KybKycDetail() {
  const { institutionId = '' } = useParams()
  const user = useSessionUser()
  const actor = user?.name || user?.sub || ''
  const sessionInstitutionId = useSessionInstitutionId()
  // View is open to a bound admin for every institution; decisions
  // (approve / reject / request changes / onboard) stay confined to
  // the admin's own institution. The backend enforces the same rule.
  const decisionConfined = Boolean(
    sessionInstitutionId && sessionInstitutionId !== institutionId,
  )
  const [submission, setSubmission] = useState<KybSubmission | null>(null)
  const [detail, setDetail] = useState<InstitutionDetail | null>(null)
  const [state, setState] = useState<DataState>({ status: 'loading' })
  const [loading, setLoading] = useState(true)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [mode, setMode] = useState<Mode | null>(null)
  const [expiry, setExpiry] = useState(defaultKybExpiry)
  const [reason, setReason] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [result, setResult] = useState<string | null>(null)

  const load = useCallback(() => {
    setLoading(true)
    setState({ status: 'loading' })
    Promise.allSettled([
      fetchInstitutions(),
      fetchOnboarding(),
      fetchInstitutionDetail(institutionId),
    ]).then(([institutionsResult, onboardingResult, detailResult]) => {
      if (detailResult.status === 'fulfilled') setDetail(detailResult.value)
      const institutions =
        institutionsResult.status === 'fulfilled' ? institutionsResult.value : []
      const onboarding =
        onboardingResult.status === 'fulfilled' ? onboardingResult.value : []
      const merged = mergeSubmissions(institutions, onboarding).find(
        (row) => row.institutionId === institutionId,
      )
      if (merged) {
        setSubmission(merged)
        setState({ status: 'empty', title: '', description: '' })
      } else if (detailResult.status === 'fulfilled') {
        const d = detailResult.value
        const cases = (d.onboarding ?? []).map((c) => ({
          id: c.id ?? c.onboardingId,
          institutionId,
          status: c.status,
          submittedAt: c.submittedAt,
          decidedBy: c.decidedBy,
          decisionReason: c.decisionReason,
          decidedAt: c.decidedAt,
          createdAt: c.createdAt,
          updatedAt: c.updatedAt,
        }))
        setSubmission({
          institutionId,
          name: d.name ?? institutionId,
          legalName: d.legalName,
          jurisdiction: d.jurisdiction,
          institutionStatus: d.status,
          institutionType: d.institutionType,
          contactName: d.contactName,
          contactEmail: d.contactEmail,
          registrationNumber: d.registrationNumber,
          kybStatus: deriveKybStatus(d),
          kybExpiresAt: d.kybExpiresAt,
          kybExpired: d.kybExpired,
          onboardingStatus: d.onboardingStatus ?? cases[0]?.status,
          submittedAt: cases[0]?.submittedAt ?? cases[0]?.createdAt ?? null,
          decidedBy: cases[0]?.decidedBy,
          decisionReason: cases[0]?.decisionReason,
          decidedAt: cases[0]?.decidedAt ?? null,
          createdAt: d.createdAt,
          onboarding: cases[0] ?? null,
          onboarded: cases.length > 0 || Boolean(d.onboardingStatus),
        })
        setState({ status: 'empty', title: '', description: '' })
      } else {
        setState(
          stateForError(
            institutionsResult.status === 'rejected'
              ? institutionsResult.reason
              : detailResult.status === 'rejected'
                ? detailResult.reason
                : new Error('Submission not found'),
          ),
        )
      }
      setLoading(false)
      setLastUpdated(new Date())
    })
  }, [institutionId])

  useEffect(() => {
    load()
  }, [load])

  const action = submission ? kybAction(submission) : 'onboard'
  const primaryLabel = action === 'view' ? 'View' : action === 'approve' ? 'Approve' : 'Onboard'

  const openMode = (next: Mode) => {
    setMode(next)
    setFormError(null)
    setConfirmed(false)
    setReason('')
    setExpiry(defaultKybExpiry())
  }

  const submit = async () => {
    if (!submission || !mode || decisionConfined) return
    if (!reason.trim()) {
      setFormError('A reason is required.')
      return
    }
    if (mode === 'primary' && action === 'approve' && !confirmed) {
      setFormError('Confirm the documents were checked.')
      return
    }
    if (!actor) {
      setFormError('No signed-in actor on this session — sign in again.')
      return
    }
    setBusy(true)
    setFormError(null)
    try {
      if (mode === 'primary' && action === 'onboard') {
        const created = await createOnboardingCase(institutionId, {
          idempotencyKey: newIdempotencyKey(),
        })
        const caseId = onboardingCaseId(created)
        if (caseId) {
          await submitOnboardingCase(caseId, { idempotencyKey: newIdempotencyKey() })
        }
        setResult(`Onboarding started for ${submission.name}.`)
      } else if (mode === 'primary' && action === 'approve') {
        const expiresAt = expiry ? `${expiry}T00:00:00Z` : null
        await approveKyb(institutionId, expiresAt, {
          idempotencyKey: newIdempotencyKey(),
        })
        const caseId = submission.onboarding ? onboardingCaseId(submission.onboarding) : ''
        const caseStatus = (submission.onboarding?.status ?? '').toUpperCase()
        if (caseId && !['APPROVED', 'COMPLETED', 'CERTIFIED'].includes(caseStatus)) {
          await decideOnboardingCase(
            caseId,
            'approve',
            { actor, reason: reason.trim() },
            { idempotencyKey: newIdempotencyKey() },
          )
        }
        setResult(
          `KYB approved for ${submission.name}${expiry ? ` until ${expiry}` : ''}.`,
        )
      } else {
        const caseId = submission.onboarding ? onboardingCaseId(submission.onboarding) : ''
        if (!caseId) throw new Error('No onboarding case to decide.')
        await decideOnboardingCase(
          caseId,
          mode === 'reject' ? 'reject' : 'request-changes',
          { actor, reason: reason.trim() },
          { idempotencyKey: newIdempotencyKey() },
        )
        setResult(
          mode === 'reject'
            ? `Submission rejected for ${submission.name}.`
            : `Changes requested for ${submission.name}.`,
        )
      }
      setMode(null)
      load()
    } catch (error: unknown) {
      const mapped = stateForError(error)
      setFormError(
        mapped.status === 'error' || mapped.status === 'forbidden'
          ? (mapped.message ?? 'The action failed. Nothing changed.')
          : 'The action failed. Nothing changed.',
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <PageHeader
        title={submission?.name ?? 'KYB / KYC submission'}
        breadcrumbs={[
          { label: 'KYB / KYC', href: '/kyb' },
          { label: submission?.name ?? institutionId },
        ]}
        actions={
          submission ? (
            action === 'view' || decisionConfined ? (
              <Link className={drawerButtonClass('primary')} to={`/institutions/${institutionId}`}>
                View
              </Link>
            ) : (
              <button
                type="button"
                className={drawerButtonClass('primary')}
                onClick={() => openMode('primary')}
              >
                {primaryLabel}
              </button>
            )
          ) : undefined
        }
      />
      <RefreshBar lastUpdated={lastUpdated} fetchMs={null} loading={loading} onRefresh={load} />
      {state.status === 'loading' && !submission ? <SkeletonTable cols={2} /> : null}
      {state.status !== 'loading' && state.status !== 'empty' ? (
        <DataStateView state={state} onRetry={load} />
      ) : null}
      {result ? (
        <p className="mb-3 text-sm text-fg" role="status">
          {result}
        </p>
      ) : null}
      {submission ? (
        <>
          <LedgerDl
            rows={[
              { term: 'Institution', value: submission.name },
              { term: 'Legal name', value: submission.legalName ?? detail?.legalName ?? '—' },
              {
                term: 'Institution type',
                value: institutionTypeLabel(submission.institutionType ?? detail?.institutionType),
              },
              { term: 'Jurisdiction', value: jurisdictionLabel(submission.jurisdiction) },
              {
                term: 'Registration number',
                value: submission.registrationNumber ?? detail?.registrationNumber ?? '—',
              },
              {
                term: 'Contact name',
                value: submission.contactName ?? detail?.contactName ?? '—',
              },
              {
                term: 'Contact email',
                value: submission.contactEmail ?? detail?.contactEmail ?? '—',
              },
              {
                term: 'Institution status',
                value: submission.institutionStatus ? (
                  <StatusBadge status={submission.institutionStatus} />
                ) : (
                  '—'
                ),
              },
              {
                term: 'KYB',
                value: submission.kybStatus ? (
                  <StatusBadge status={submission.kybStatus} />
                ) : (
                  '—'
                ),
              },
              {
                term: 'KYB expiry',
                value: (
                  <>
                    {formatLagosTime(submission.kybExpiresAt) ?? '—'}
                    {kybExpiryState(submission.kybExpiresAt, submission.kybExpired) ===
                    'expired'
                      ? ' (expired)'
                      : kybExpiryState(submission.kybExpiresAt, submission.kybExpired) ===
                          'expiring'
                        ? ' (expires within 30 days)'
                        : ''}
                  </>
                ),
              },
              {
                term: 'Onboarding',
                value: submission.onboardingStatus ? (
                  <StatusBadge status={submission.onboardingStatus} />
                ) : (
                  'Not onboarded'
                ),
              },
              {
                term: 'Submitted',
                value: formatLagosTime(submission.submittedAt) ?? '—',
              },
              { term: 'Decided by', value: submission.decidedBy ?? '—' },
              { term: 'Decision reason', value: submission.decisionReason ?? '—' },
              {
                term: 'Decided',
                value: formatLagosTime(submission.decidedAt) ?? '—',
              },
              {
                term: 'Updated',
                value: formatLagosTime(submission.onboarding?.updatedAt) ?? '—',
              },
            ]}
          />
          <p className="mt-3 text-sm">
            <Link
              className="font-semibold text-accent-text underline"
              to={`/institutions/${institutionId}`}
            >
              Institution page
            </Link>
          </p>
          {decisionConfined ? (
            <p className="mt-3 text-sm text-fg-muted">
              View only — KYB decisions are only available for your own institution.
            </p>
          ) : null}
          {action === 'approve' && !decisionConfined ? (
            <LedgerSection title="Decision">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className={drawerButtonClass('primary')}
                  onClick={() => openMode('primary')}
                >
                  Approve
                </button>
                <button
                  type="button"
                  className={drawerButtonClass()}
                  onClick={() => openMode('request-changes')}
                >
                  Request changes
                </button>
                <button
                  type="button"
                  className={drawerButtonClass('danger')}
                  onClick={() => openMode('reject')}
                >
                  Reject
                </button>
              </div>
            </LedgerSection>
          ) : null}
        </>
      ) : null}

      <Modal
        open={mode != null}
        title={
          mode === 'reject'
            ? 'Reject submission'
            : mode === 'request-changes'
              ? 'Request changes'
              : primaryLabel === 'Approve'
                ? 'Approve KYB / KYC'
                : 'Onboard institution'
        }
        eyebrow={submission?.name}
        onClose={() => setMode(null)}
        footer={
          <>
            <button
              type="button"
              className={drawerButtonClass()}
              onClick={() => setMode(null)}
            >
              Cancel
            </button>
            <button
              type="button"
              className={drawerButtonClass(mode === 'reject' ? 'danger' : 'primary')}
              disabled={busy}
              onClick={() => void submit()}
            >
              {busy
                ? 'Saving…'
                : mode === 'reject'
                  ? 'Reject'
                  : mode === 'request-changes'
                    ? 'Request changes'
                    : primaryLabel}
            </button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          {mode === 'primary' && action === 'approve' ? (
            <>
              <label className="flex flex-col gap-1 text-sm">
                <span className="font-semibold text-fg">KYB expiry date</span>
                <input
                  aria-label="KYB expiry date"
                  type="date"
                  className="rounded-[var(--radius-control)] border border-line-strong bg-canvas-elevated px-3 py-2 text-fg"
                  value={expiry}
                  onChange={(e) => setExpiry(e.target.value)}
                />
              </label>
              <label className="flex items-center gap-2 text-sm text-fg">
                <input
                  type="checkbox"
                  aria-label="I confirm the documents were checked"
                  checked={confirmed}
                  onChange={(e) => setConfirmed(e.target.checked)}
                />
                I confirm the documents were checked
              </label>
            </>
          ) : null}
          <TextField
            label="Reason"
            value={reason}
            onChange={setReason}
            placeholder="Written to the audit trail"
          />
          {formError ? (
            <p className="text-sm font-medium text-danger-text" role="alert">
              {formError}
            </p>
          ) : null}
        </div>
      </Modal>
    </>
  )
}
