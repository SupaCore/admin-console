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
  activationReason,
  canActivateInstitution,
  cleanDisplayName,
  deriveKybStatus,
  institutionDisplayName,
  isApprovedKyb,
  kybAction,
  kybExpiryState,
  mergeSubmissions,
  resolveInstitutionDisplay,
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
  const [reason, setReason] = useState('')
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
      if (merged && detailResult.status === 'fulfilled') {
        // The institution detail record is authoritative for this
        // institution; the list row can be staler or thinner.
        // Preferring the list row made this page contradict the
        // institution page (name, lifecycle, KYB) for the same
        // institution (rewalk23 defects 3/4). Fields the detail
        // does not carry still fall back to the merged row, and
        // KYB approval still never implies ACTIVE.
        const d = detailResult.value
        const detailName = institutionDisplayName(d)
        setSubmission({
          ...merged,
          name: detailName !== 'Unnamed institution' ? detailName : merged.name,
          legalName:
            cleanDisplayName(d.legalName, [d.id, institutionId]) ?? merged.legalName,
          jurisdiction: d.jurisdiction ?? merged.jurisdiction,
          institutionStatus: d.status ?? merged.institutionStatus,
          institutionType: d.institutionType ?? merged.institutionType,
          contactName: d.contactName ?? merged.contactName,
          contactEmail: d.contactEmail ?? merged.contactEmail,
          registrationNumber: d.registrationNumber ?? merged.registrationNumber,
          kybStatus: d.kybStatus?.trim() ? deriveKybStatus(d) : merged.kybStatus,
          kybExpiresAt: d.kybExpiresAt ?? merged.kybExpiresAt,
          kybExpired: d.kybExpired ?? merged.kybExpired,
          onboardingStatus: d.onboardingStatus ?? merged.onboardingStatus,
        })
        setState({ status: 'empty', title: '', description: '' })
      } else if (merged) {
        setSubmission(merged)
        setState({ status: 'empty', title: '', description: '' })
      } else if (detailResult.status === 'fulfilled') {
        const d = detailResult.value
        const cases = [...(d.onboarding ?? [])]
          .sort((a, b) =>
            (b.updatedAt ?? b.createdAt ?? '').localeCompare(a.updatedAt ?? a.createdAt ?? ''),
          )
          .map((c) => ({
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
          name: institutionDisplayName(d),
          legalName: cleanDisplayName(d.legalName, [d.id, institutionId]),
          jurisdiction: d.jurisdiction,
          institutionStatus: d.status,
          institutionType: d.institutionType,
          contactName: d.contactName,
          contactEmail: d.contactEmail,
          registrationNumber: d.registrationNumber,
          kybStatus:
            !d.kybStatus?.trim() &&
            cases[0]?.status?.trim() &&
            !['NOT_STARTED', 'NOT_ONBOARDED', 'NONE'].includes(
              cases[0].status.trim().toUpperCase(),
            ) &&
            ((d.status ?? '').trim().toUpperCase() !== 'KYB_APPROVED' ||
              isApprovedKyb(cases[0].status) ||
              ['REJECTED', 'EXPIRED', 'SUSPENDED'].includes(
                cases[0].status.trim().toUpperCase(),
              ))
              ? deriveKybStatus({ kybStatus: cases[0].status })
              : deriveKybStatus(d),
          kybExpiresAt: d.kybExpiresAt,
          kybExpired: d.kybExpired,
          onboardingStatus: d.onboardingStatus ?? cases[0]?.status,
          submittedAt: cases[0]?.submittedAt ?? cases[0]?.createdAt ?? null,
          decidedBy: cases[0]?.decidedBy,
          decisionReason: cases[0]?.decisionReason,
          decidedAt: cases[0]?.decidedAt ?? null,
          createdAt: d.createdAt,
          onboarding: cases[0] ?? null,
          onboarded:
            cases.length > 0 ||
            !['', 'NOT_STARTED', 'NOT_ONBOARDED', 'NONE'].includes(
              (d.onboardingStatus ?? '').trim().toUpperCase(),
            ),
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
  // One shared derivation (kybShared) for lifecycle + KYB +
  // onboarding — same labels as Institutions and KYB/KYC list.
  const display = submission
    ? resolveInstitutionDisplay({
        status: submission.institutionStatus,
        kybStatus: submission.kybStatus,
        kybExpiresAt: submission.kybExpiresAt,
        kybExpired: submission.kybExpired,
        onboardingStatus: submission.onboardingStatus,
      })
    : null
  const primaryLabel = action === 'view' ? 'View' : action === 'activate' ? 'Activate' : 'Onboard'

  const openMode = (next: Mode) => {
    setMode(next)
    setFormError(null)
    setReason('')
  }

  const submit = async () => {
    if (!submission || !mode || decisionConfined) return
    if (!reason.trim()) {
      setFormError('A reason is required.')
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
            : `More information requested for ${submission.name}.`,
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
          { label: submission?.name ?? 'KYB / KYC submission' },
        ]}
        actions={
          submission ? (
            action === 'view' || action === 'activate' || decisionConfined ? (
              <Link className={drawerButtonClass('primary')} to={`/institutions/${institutionId}`}
                title={action === 'activate' ? 'KYB approved — activate on the institution page' : undefined}>
                {action === 'activate' ? 'Activate' : 'View'}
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
              { term: 'Legal name', value: submission.legalName ?? cleanDisplayName(detail?.legalName, [institutionId]) ?? '—' },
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
                value: <span className="break-all">{submission.contactEmail ?? detail?.contactEmail ?? '—'}</span>,
              },
              {
                term: 'Institution status',
                value: submission.institutionStatus && display ? (
                  <span className="flex min-w-0 flex-wrap gap-1.5"><StatusBadge className="whitespace-normal text-left" status={display.lifecycleStatus ?? submission.institutionStatus}>{display.lifecycleLabel}</StatusBadge></span>
                ) : (
                  '—'
                ),
              },
              {
                term: 'KYB',
                value: display ? (
                  <><span className="flex min-w-0 flex-wrap gap-1.5"><StatusBadge className="whitespace-normal text-left" status={display.kyb.status ?? 'unknown'}>{display.kyb.label}</StatusBadge></span>{display.kyb.contradiction ? <span className="mt-1 block break-words text-xs text-fg-muted">{display.kyb.contradiction}</span> : null}</>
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
                value: submission.onboardingStatus && display ? (
                  <span className="flex min-w-0 flex-wrap gap-1.5"><StatusBadge className="whitespace-normal text-left" status={display.onboardingStatus ?? submission.onboardingStatus}>{display.onboardingLabel}</StatusBadge></span>
                ) : (
                  'Not onboarded'
                ),
              },
              {
                term: 'Submitted',
                value: formatLagosTime(submission.submittedAt) ?? '—',
              },
              { term: 'Decided by', value: submission.decidedBy ?? '—' },
              { term: 'Decision reason', value: <span className="break-words">{submission.decisionReason ?? '—'}</span> },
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
          {submission && !canActivateInstitution({ status: submission.institutionStatus, kybStatus: submission.kybStatus })
            && (submission.institutionStatus ?? '').toUpperCase() !== 'ACTIVE' ? (
            <p className="mt-3 text-sm text-fg-muted">{activationReason({ status: submission.institutionStatus, kybStatus: submission.kybStatus })}</p>
          ) : null}
          {action === 'view' && (submission.institutionStatus ?? '').toUpperCase() !== 'ACTIVE' ? (
            <LedgerSection title="KYB decision">
              <p className="text-sm text-fg-muted">
                KYB is decided in the Compliance Console — evidence, maker
                submit, then a second compliance approver. Once KYB is
                approved, Admin activates the institution from its page.
                Approval alone never activates it.
              </p>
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
              ? 'Request information'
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
                    ? 'Request information'
                    : primaryLabel}
            </button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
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
