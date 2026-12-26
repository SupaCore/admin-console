import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Alert, Button, Input } from '@heroui/react'
import {
  DataStateView,
  Money,
  PageHeader,
  SkeletonTable,
  StatusBadge,
  stateForError,
  type DataState,
  LedgerSection,
  MetricCard,
  MetricsRow,
  Modal,
} from '../components/ui'
import { RoleGate } from '../auth/session-context'
import RefreshBar from '../components/RefreshBar'
import {
  cancelSettlement,
  feeAbsenceLabel,
  fetchSettlement,
  fxAbsenceLabel,
  isInternalSettlement,
  requestSettlementRetry,
  requestSettlementReverse,
  newIdempotencyKey,
  COMPOSED_FLOW_STEPS,
  type SettlementDetail as SettlementDetailData,
  type TimelineStep,
} from '../api'
import { formatLagosTime } from '../lib/money'
import { shortId, useInstitutionNames } from './wave5-plain'
import { railLabel } from '../lib/labels'

/**
 * Settlement detail (`/settlements/:id`) — Wave 5.
 *
 * Summary, plain-language step timeline (steps the backend did not
 * return render as "not reported", never as done), linked journal
 * and references.
 *
 * Actions: cancel is pre-submission only. Retry (failed settlements)
 * and reverse (completed settlements) file a dual-control approval —
 * nothing executes until a second, different admin approves in the
 * approvals queue. The backend also checks the rail declares support
 * and refuses plainly when it does not.
 */
const PRE_SUBMISSION_STATUSES = ['pending', 'created', 'draft', 'initiated']

const STEP_LABEL: Record<string, string> = {
  ValidateAsset: 'Check the asset',
  PlanRoute: 'Plan the route',
  AssessRisk: 'Assess risk',
  ReserveLiquidity: 'Reserve liquidity',
  FX: 'Currency conversion',
  Policy: 'Policy checks',
  Compliance: 'Compliance checks',
  Fees: 'Fees',
  'Rail dispatch': 'Send to the rail',
  Journal: 'Write the ledger journal',
  Treasury: 'Treasury',
  Reconciliation: 'Reconciliation',
  Commit: 'Commit',
  Audit: 'Audit record',
}

const STEP_STATUS_LABEL: Record<string, string> = {
  pending: 'Pending',
  running: 'Running',
  done: 'Done',
  failed: 'Failed',
  skipped: 'Skipped',
}

/** Plain words for a backend token; a chosen phrase passes through. */
function plainWords(value: string | null | undefined, fallback = 'Not reported'): string {
  const words = (value ?? '').trim().replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[-_.]+/g, ' ').trim()
  return words ? words[0].toUpperCase() + words.slice(1) : fallback
}

function stepFor(timeline: TimelineStep[] | undefined, stepName: string): TimelineStep | undefined {
  return timeline?.find((s) => s.step === stepName)
}


export default function SettlementDetail() {
  const { id } = useParams<{ id: string }>()
  const institutionName = useInstitutionNames()
  const [state, setState] = useState<DataState>({ status: 'loading' })
  const [detail, setDetail] = useState<SettlementDetailData | null>(null)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [fetchMs, setFetchMs] = useState<number | null>(null)
  const [loading, setLoading] = useState(true)

  const load = useCallback(() => {
    if (!id) {
      setState({ status: 'not-found', message: 'No settlement ID in the URL.' })
      return
    }
    const started = Date.now()
    setLoading(true)
    setState({ status: 'loading' })
    setDetail(null)
    fetchSettlement(id)
      .then((data) => {
        setDetail(data)
        setLastUpdated(new Date())
        setFetchMs(Date.now() - started)
        setLoading(false)
        setState({ status: 'empty', title: '', description: '' })
      })
      .catch((error: unknown) => {
        setLoading(false)
        setState(stateForError(error))
      })
  }, [id])

  useEffect(() => {
    load()
  }, [load])

  // Cancel (E10) — confirm-gated, one idempotency key per action.
  const [cancelConfirm, setCancelConfirm] = useState(false)
  const [cancelReason, setCancelReason] = useState('')
  const [cancelState, setCancelState] = useState<DataState | null>(null)
  const [cancelResult, setCancelResult] = useState<string | null>(null)

  const submitCancel = () => {
    if (!id) return
    if (!cancelReason.trim()) {
      setCancelState({ status: 'error', message: 'A reason is required to cancel a settlement.' })
      return
    }
    setCancelState({ status: 'loading' })
    cancelSettlement(id, cancelReason.trim(), { idempotencyKey: newIdempotencyKey() })
      .then(() => {
        setCancelResult('Cancellation requested (pre-submission). The settlement will show as cancelled once SupaCore confirms it.')
        setCancelState(null)
        setCancelConfirm(false)
        load()
      })
      .catch((error: unknown) => {
        setCancelState(stateForError(error))
      })
  }

  // Retry / reverse — dual-control filing with a required reason.
  const [filing, setFiling] = useState<'retry' | 'reverse' | null>(null)
  const [filingReason, setFilingReason] = useState('')
  const [filingState, setFilingState] = useState<DataState | null>(null)
  const [filingResult, setFilingResult] = useState<string | null>(null)
  const [filingBusy, setFilingBusy] = useState(false)

  const submitFiling = () => {
    if (!id || !filing) return
    if (!filingReason.trim()) {
      setFilingState({ status: 'error', message: `A reason is required to request a ${filing}.` })
      return
    }
    setFilingBusy(true)
    setFilingState({ status: 'loading' })
    const call = filing === 'retry' ? requestSettlementRetry : requestSettlementReverse
    call(id, filingReason.trim(), { idempotencyKey: newIdempotencyKey() })
      .then((created) => {
        setFilingResult(
          `${filing === 'retry' ? 'Retry' : 'Reversal'} requested. A second, different admin must approve it in the approvals queue before anything runs (request ${shortId(created.approvalId)}, ${created.status.toLowerCase()}).`,
        )
        setFilingState(null)
        setFiling(null)
        setFilingReason('')
      })
      .catch((error: unknown) => setFilingState(stateForError(error)))
      .finally(() => setFilingBusy(false))
  }

  if (!detail) {
    const hardError =
      state.status === 'error' ||
      state.status === 'forbidden' ||
      state.status === 'not-found' ||
      state.status === 'unavailable' ||
      state.status === 'not-configured'
    return (
      <>
        <PageHeader title="Settlement detail" />
        <RefreshBar lastUpdated={lastUpdated} fetchMs={fetchMs} loading={loading} onRefresh={load} />
        {hardError ? (
          <DataStateView state={state} onRetry={load} />
        ) : state.status === 'loading' ? (
          <SkeletonTable cols={4} rows={6} />
        ) : (
          <DataStateView state={state} onRetry={load} />
        )}
      </>
    )
  }

  const status = (detail.status ?? '').toLowerCase()
  const cancellable = PRE_SUBMISSION_STATUSES.includes(status)
  const cancelDisabledReason = cancellable
    ? null
    : `Too late to cancel — this settlement is ${plainWords(detail.status, 'in an unknown state').toLowerCase()}. Cancel only works before submission.`
  const retryable = status === 'failed'
  const reversible = status === 'completed'
  const hasTimeline = Boolean(detail.timeline && detail.timeline.length > 0)
  const rawInstitution = institutionName(detail.institutionId)
  const institutionDisplay = rawInstitution.startsWith('Institution not reported')
    ? 'Not reported'
    : rawInstitution
  const institutionRef = rawInstitution.match(/\(ref ([^)]+)\)/)?.[1]
  // Missing detail is said once, in one line — not repeated as a
  // "not reported" row for every absent field.
  const missingFields = [
    !detail.rail && !isInternalSettlement(detail) ? 'rail' : null,
    !detail.corridor && !isInternalSettlement(detail) ? 'corridor' : null,
    !detail.updatedAt ? 'updated time' : null,
    !detail.railReference ? 'rail reference' : null,
    !detail.journalId ? 'journal' : null,
    !detail.reconciliationId ? 'reconciliation record' : null,
    !(detail.auditRecordIds && detail.auditRecordIds.length > 0) ? 'audit records' : null,
  ].filter((field): field is string => field !== null)

  return (
    <>
      <PageHeader
        title={`Settlement ${shortId(detail.id)}`}
      />
      <RefreshBar lastUpdated={lastUpdated} fetchMs={fetchMs} loading={loading} onRefresh={load} />
      <MetricsRow>
        <MetricCard label="Amount" value={<Money amountMinor={detail.amountMinor} currency={detail.currency} />} />
        <MetricCard label="Status" value={<StatusBadge status={detail.status}>{plainWords(detail.status, 'Status not reported')}</StatusBadge>} />
        <MetricCard compact label="Institution" value={institutionDisplay} hint={institutionRef ? `Ref ${institutionRef}` : undefined} />
        <MetricCard compact label="Created" value={formatLagosTime(detail.createdAt) ?? 'Not reported'} hint={detail.rail ? railLabel(detail.rail) : undefined} />
      </MetricsRow>
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <LedgerSection title={<>Summary</>}>
<div className="flex flex-col gap-2.5 text-sm leading-relaxed">
            {detail.rail || isInternalSettlement(detail) ? (
              <p>Rail: {detail.rail ? railLabel(detail.rail) : 'No rail — internal'}</p>
            ) : null}
            {detail.corridor || isInternalSettlement(detail) ? (
              <p>Corridor: {detail.corridor || 'No corridor — internal'}</p>
            ) : null}
            {detail.updatedAt ? <p>Updated: {formatLagosTime(detail.updatedAt) ?? 'Not reported'}</p> : null}
            {detail.submittedAt ? <p>Submitted: {formatLagosTime(detail.submittedAt) ?? 'Not reported'}</p> : null}
            {detail.completedAt ? <p>Completed: {formatLagosTime(detail.completedAt) ?? 'Not reported'}</p> : null}
            {detail.settledAt ? <p>Settled: {formatLagosTime(detail.settledAt) ?? 'Not reported'}</p> : null}
            {detail.failedAt ? <p>Failed: {formatLagosTime(detail.failedAt) ?? 'Not reported'}</p> : null}
            {detail.idempotencyKey ? <p>Idempotency key: <span className="font-mono">{shortId(detail.idempotencyKey)}</span></p> : null}
            {detail.fx && (detail.fx.fromCurrency || detail.fx.toCurrency || detail.fx.rate || detail.fx.quoteId) ? (
              <p>
                FX:{' '}
                {detail.fx.fromCurrency || detail.fx.toCurrency
                  ? `${detail.fx.fromCurrency ?? '?'}→${detail.fx.toCurrency ?? '?'}`
                  : ''}
                {detail.fx.rate ? ` @ ${detail.fx.rate}` : ''}
                {detail.fx.quoteId ? ` (quote ${shortId(detail.fx.quoteId)})` : ''}
                {detail.fx.expiresAt ? `, expires ${formatLagosTime(detail.fx.expiresAt)}` : ''}
              </p>
            ) : (
              <p className="text-fg-muted">{fxAbsenceLabel(detail) === 'FX not reported' ? 'FX: not reported.' : `${fxAbsenceLabel(detail)}.`}</p>
            )}
            {detail.fees && detail.fees.amountMinor != null ? (
              <p>
                Fees: <Money amountMinor={detail.fees.amountMinor} currency={detail.fees.currency ?? detail.currency} />
                {detail.fees.scheduleId ? ` (schedule ${shortId(detail.fees.scheduleId)})` : ''}
              </p>
            ) : (
              <p className="text-fg-muted">{feeAbsenceLabel(detail) === 'Fee not reported' ? 'Fees: not reported.' : `${feeAbsenceLabel(detail)}.`}</p>
            )}
            {detail.railReference ? (
              <p>Rail reference: <span className="font-mono">{detail.railReference}</span></p>
            ) : null}
            {detail.journalId ? (
              <p>
                Journal:{' '}
                <Link className="font-mono text-accent-text underline" to={`/ledger/journals/${encodeURIComponent(detail.journalId)}`}>
                  {shortId(detail.journalId)}
                </Link>
              </p>
            ) : null}
            {detail.reconciliationId ? (
              <p>
                Reconciliation:{' '}
                <Link className="text-accent-text underline" to="/reconciliation">
                  Reconciliation record
                </Link>
              </p>
            ) : null}
            {detail.auditRecordIds && detail.auditRecordIds.length > 0 ? (
              <p>
                Audit records:{' '}
                <Link className="text-accent-text underline" to="/audit">
                  {detail.auditRecordIds.length} record(s)
                </Link>
              </p>
            ) : null}
            {missingFields.length > 0 ? (
              <p className="text-fg-muted">Not reported: {missingFields.join(', ')}.</p>
            ) : null}
          </div>
        </LedgerSection>

        <LedgerSection title={<>Progress reported</>}>
<div>
            {!hasTimeline ? (
              <div className="text-sm">
                <p className="text-fg">
                  {['completed', 'confirmed', 'reversed'].includes(status)
                    ? 'Completed — all steps finished.'
                    : status === 'failed'
                      ? 'Failed — which step stopped was not reported.'
                      : status === 'cancelled'
                        ? 'Cancelled — no step detail was reported.'
                        : 'No step detail reported yet.'}
                </p>

              </div>
            ) : (
              <ol className="flex flex-col text-sm">
                {COMPOSED_FLOW_STEPS.map((stepName, index) => {
                  const step = stepFor(detail.timeline, stepName)
                  if (!step) return null
                  return (
                    <li key={stepName} className="flex flex-wrap items-baseline gap-x-2 border-b border-line py-1.5 last:border-0">
                      <span className="font-mono text-xs text-fg-muted">{String(index + 1).padStart(2, '0')}</span>
                      <span className="font-medium text-fg">{STEP_LABEL[stepName] ?? plainWords(stepName)}</span>
                      <span className="text-fg-muted">{STEP_STATUS_LABEL[step.status?.toLowerCase()] ?? plainWords(step.status)}</span>
                      {step.startedAt || step.endedAt ? (
                        <span className="text-xs text-fg-muted">
                          {step.startedAt ? formatLagosTime(step.startedAt) : '—'} → {step.endedAt ? formatLagosTime(step.endedAt) : '—'}
                        </span>
                      ) : null}
                      {step.error ? (
                        <span className="w-full text-xs text-danger-text">{plainWords(step.error.code)}: {step.error.message}</span>
                      ) : null}
                    </li>
                  )
                })}
              </ol>
            )}
            {hasTimeline && detail.timeline!.length < COMPOSED_FLOW_STEPS.length ? (
              <p className="mt-2 text-xs text-fg-muted">
                {COMPOSED_FLOW_STEPS.length - detail.timeline!.length} step(s) not reported.
              </p>
            ) : null}
          </div>
        </LedgerSection>
      </div>

      <LedgerSection className="mt-6" title={<>Actions</>}>
<div className="flex flex-col gap-3">
          <RoleGate action="mutate">
          <div className="flex flex-wrap gap-2">
            <span title={cancelDisabledReason ?? 'Cancel this settlement (before submission only)'}>
              <Button
                variant="secondary"
                size="sm"
                isDisabled={!cancellable}
                aria-label="Cancel settlement (before submission only)"
                onPress={() => setCancelConfirm(true)}
              >
                Cancel settlement
              </Button>
            </span>
            <span title={retryable ? 'Request a retry — a second admin must approve' : 'Only a failed settlement can be retried'}>
              <Button
                variant="secondary"
                size="sm"
                isDisabled={!retryable}
                aria-label="Retry settlement"
                onPress={() => setFiling('retry')}
              >
                Retry settlement
              </Button>
            </span>
            <span title={reversible ? 'Request a reversal — a second admin must approve' : 'Only a completed settlement can be reversed'}>
              <Button
                variant="secondary"
                size="sm"
                isDisabled={!reversible}
                aria-label="Reverse settlement"
                onPress={() => setFiling('reverse')}
              >
                Reverse settlement
              </Button>
            </span>
          </div>
          </RoleGate>
          {cancelDisabledReason ? (
            <p className="text-sm text-fg-muted">{cancelDisabledReason}</p>
          ) : null}
          <p className="text-sm text-fg-muted">
            Retry and reverse need a second admin in the{' '}
            <Link className="text-accent-text underline" to="/approvals">
              approvals queue
            </Link>
            .
          </p>
          {filing ? (
            <Modal
              open
              title={filing === 'retry' ? 'Request a retry' : 'Request a reversal'}
              eyebrow="Dual-control filing"
              onClose={() => setFiling(null)}
            >
            <div className="flex flex-col gap-2">
              <Alert>
                <Alert.Indicator />
                <Alert.Content>
                  <Alert.Title>
                    Request {filing === 'retry' ? 'a retry' : 'a reversal'} of this settlement
                  </Alert.Title>
                  <Alert.Description>
                    This files a request for a second admin to approve — nothing{' '}
                    {filing === 'retry' ? 'retries' : 'reverses'} yet. The rail must support{' '}
                    {filing === 'retry' ? 'retries' : 'reversals'}; if it does not, the request is
                    refused with the reason.
                  </Alert.Description>
                </Alert.Content>
              </Alert>
              <label className="flex flex-col gap-1 text-sm text-fg-muted">
                Reason (required)
                <Input
                  aria-label={`${filing === 'retry' ? 'Retry' : 'Reverse'} reason`}
                  value={filingReason}
                  onChange={(event) => setFilingReason(event.target.value)}
                  placeholder={filing === 'retry' ? 'Why should this settlement be retried?' : 'Why should this settlement be reversed?'}
                />
              </label>
              <div className="flex gap-2">
                <Button variant="primary" size="sm" isDisabled={filingBusy} onPress={submitFiling}>
                  {filingBusy ? 'Filing…' : `Request ${filing}`}
                </Button>
                <Button variant="secondary" size="sm" onPress={() => setFiling(null)}>
                  Back
                </Button>
              </div>
            </div>
            </Modal>
          ) : null}
          {filingState ? <DataStateView state={filingState} /> : null}
          {filingResult ? <p className="text-sm text-fg">{filingResult}</p> : null}
          {cancelConfirm ? (
            <Modal open title="Confirm cancellation" eyebrow="Before submission only" onClose={() => setCancelConfirm(false)}>
            <div className="flex flex-col gap-2">
              <Alert>
                <Alert.Indicator />
                <Alert.Content>
                  <Alert.Title>Confirm cancellation</Alert.Title>
                  <Alert.Description>
                    This cancels settlement <span className="font-mono">{shortId(detail.id)}</span> before
                    submission.
                  </Alert.Description>
                </Alert.Content>
              </Alert>
              <label className="flex flex-col gap-1 text-sm text-fg-muted">
                Reason (required)
                <input
                  aria-label="Cancel reason"
                  className="rounded border border-line bg-canvas px-2 py-1 text-sm text-fg"
                  value={cancelReason}
                  onChange={(event) => setCancelReason(event.target.value)}
                  placeholder="Why is this settlement being cancelled?"
                />
              </label>
              <div className="flex gap-2">
                <Button variant="primary" size="sm" onPress={submitCancel}>Confirm cancellation</Button>
                <Button variant="secondary" size="sm" onPress={() => setCancelConfirm(false)}>Back</Button>
              </div>
            </div>
            </Modal>
          ) : null}
          {cancelState ? <DataStateView state={cancelState} /> : null}
          {cancelResult ? <p className="text-sm text-fg">{cancelResult}</p> : null}
        </div>
      </LedgerSection>
    </>
  )
}
