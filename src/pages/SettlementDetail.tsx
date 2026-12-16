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

function stepFor(timeline: TimelineStep[] | undefined, stepName: string): TimelineStep | undefined {
  return timeline?.find((s) => s.step === stepName)
}

/**
 * Step state derived from the overall status when the backend
 * returned no per-step timeline (founder walk 16 Dec 2026: a
 * Completed settlement showed all 14 steps "not reported").
 * A completed/confirmed (or later reversed) settlement has by
 * definition run the pipeline to commit, so its steps read
 * "Done (inferred…)". For failed/cancelled/in-progress settlements
 * which step stopped is genuinely unknown, so steps stay
 * "not reported" and the page says why — never a guessed step.
 */
function derivedStepLabel(status: string): string {
  if (['completed', 'confirmed', 'reversed'].includes(status)) {
    return 'Done (inferred from the completed status)'
  }
  if (status === 'failed') return 'not reported — the settlement failed, but no step detail was returned'
  if (status === 'cancelled') return 'not reported — the settlement was cancelled'
  return 'not reported'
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
    : `Too late to cancel — this settlement is ${detail.status ?? 'unknown'}. Cancel only works before submission.`
  const retryable = status === 'failed'
  const reversible = status === 'completed'
  const hasTimeline = Boolean(detail.timeline && detail.timeline.length > 0)

  return (
    <>
      <PageHeader
        title={`Settlement ${shortId(detail.id)}`}
      />
      <RefreshBar lastUpdated={lastUpdated} fetchMs={fetchMs} loading={loading} onRefresh={load} />
      <MetricsRow>
        <MetricCard label="Amount" value={<Money amountMinor={detail.amountMinor} currency={detail.currency} />} />
        <MetricCard label="Status" value={<StatusBadge status={detail.status} />} />
        <MetricCard label="Institution" value={institutionName(detail.institutionId)} />
        <MetricCard label="Created" value={formatLagosTime(detail.createdAt) ?? 'Not reported'} hint={detail.rail || 'Rail not reported'} />
      </MetricsRow>
      <div className="grid gap-4 lg:grid-cols-2">
        <LedgerSection title={<>Summary</>}>
<div className="flex flex-col gap-1 text-sm">
            <p>
              Amount: <Money amountMinor={detail.amountMinor} currency={detail.currency} />
            </p>
            <p>
              Status: <StatusBadge status={detail.status} />
            </p>
            <p>Institution: {institutionName(detail.institutionId)}</p>
            <p>Rail: {detail.rail || (isInternalSettlement(detail) ? 'No rail — internal' : 'Not reported')}</p>
            <p>Corridor: {detail.corridor || (isInternalSettlement(detail) ? 'No corridor — internal' : 'Not reported')}</p>
            <p>Created: {formatLagosTime(detail.createdAt) ?? 'Not reported'}</p>
            <p>Updated: {formatLagosTime(detail.updatedAt) ?? 'Not reported'}</p>
            {detail.submittedAt ? <p>Submitted: {formatLagosTime(detail.submittedAt) ?? 'Not reported'}</p> : null}
            {detail.completedAt ? <p>Completed: {formatLagosTime(detail.completedAt) ?? 'Not reported'}</p> : null}
            {detail.settledAt ? <p>Settled: {formatLagosTime(detail.settledAt) ?? 'Not reported'}</p> : null}
            {detail.failedAt ? <p>Failed: {formatLagosTime(detail.failedAt) ?? 'Not reported'}</p> : null}
            {detail.idempotencyKey ? <p>Idempotency key: <span className="font-mono">{detail.idempotencyKey}</span></p> : null}
            {detail.fx && (detail.fx.fromCurrency || detail.fx.toCurrency || detail.fx.rate || detail.fx.quoteId) ? (
              <p>
                FX:{' '}
                {detail.fx.fromCurrency || detail.fx.toCurrency
                  ? `${detail.fx.fromCurrency ?? '?'}→${detail.fx.toCurrency ?? '?'}`
                  : ''}
                {detail.fx.rate ? ` @ ${detail.fx.rate}` : ''}
                {detail.fx.quoteId ? ` (quote ${detail.fx.quoteId})` : ''}
                {detail.fx.expiresAt ? `, expires ${formatLagosTime(detail.fx.expiresAt)}` : ''}
              </p>
            ) : (
              <p className="text-fg-muted">{fxAbsenceLabel(detail) === 'FX not reported' ? 'FX: not reported.' : `${fxAbsenceLabel(detail)}.`}</p>
            )}
            {detail.fees && detail.fees.amountMinor != null ? (
              <p>
                Fees: <Money amountMinor={detail.fees.amountMinor} currency={detail.fees.currency ?? detail.currency} />
                {detail.fees.scheduleId ? ` (schedule ${detail.fees.scheduleId})` : ''}
              </p>
            ) : (
              <p className="text-fg-muted">{feeAbsenceLabel(detail) === 'Fee not reported' ? 'Fees: not reported.' : `${feeAbsenceLabel(detail)}.`}</p>
            )}
            <p>
              Rail reference: {detail.railReference ? <span className="font-mono">{detail.railReference}</span> : 'not reported'}
            </p>
            <p>
              Journal:{' '}
              {detail.journalId ? (
                <Link className="font-mono text-accent-text underline" to={`/ledger/journals/${encodeURIComponent(detail.journalId)}`}>
                  {detail.journalId}
                </Link>
              ) : (
                'not reported'
              )}
            </p>
            <p>
              Reconciliation:{' '}
              {detail.reconciliationId ? (
                <Link className="text-accent-text underline" to="/reconciliation">
                  {detail.reconciliationId}
                </Link>
              ) : (
                'not reported'
              )}
            </p>
            <p>
              Audit records:{' '}
              {detail.auditRecordIds && detail.auditRecordIds.length > 0 ? (
                <Link className="text-accent-text underline" to="/audit">
                  {detail.auditRecordIds.length} record(s)
                </Link>
              ) : (
                'not reported'
              )}
            </p>
          </div>
        </LedgerSection>

        <LedgerSection title={<>What happened, step by step</>}>
<div>
            {!hasTimeline ? (
              <p className="mb-3 text-sm text-fg-muted">
                The backend did not return per-step detail for this settlement, so the steps
                below are derived from its overall status
                {detail.status ? ` (${detail.status.toLowerCase()})` : ''} and timestamps —
                not a per-step report.
                {detail.createdAt
                  ? ` Created ${formatLagosTime(detail.createdAt) ?? detail.createdAt}.`
                  : ''}
                {detail.completedAt || detail.settledAt || detail.updatedAt
                  ? ` Last reported ${formatLagosTime(detail.completedAt ?? detail.settledAt ?? detail.updatedAt) ?? ''}.`
                  : ''}
              </p>
            ) : null}
            <ol className="flex flex-col gap-2 text-sm">
              {COMPOSED_FLOW_STEPS.map((stepName, index) => {
                const step = stepFor(detail.timeline, stepName)
                return (
                  <li key={stepName} className="flex flex-col gap-0.5 border-b border-line pb-2 last:border-0">
                    <span>
                      <span className="font-mono text-fg-muted">{String(index + 1).padStart(2, '0')}. </span>
                      {STEP_LABEL[stepName] ?? stepName} —{' '}
                      <strong>{step ? STEP_STATUS_LABEL[step.status] ?? step.status : derivedStepLabel(status)}</strong>
                    </span>
                    {step?.error ? (
                      <span className="text-danger-text">
                        {step.error.code}: {step.error.message}
                      </span>
                    ) : null}
                    {step?.startedAt || step?.endedAt ? (
                      <span className="text-xs text-fg-muted">
                        {step.startedAt ? formatLagosTime(step.startedAt) : '—'} →{' '}
                        {step.endedAt ? formatLagosTime(step.endedAt) : '—'}
                      </span>
                    ) : null}
                  </li>
                )
              })}
            </ol>
          </div>
        </LedgerSection>
      </div>

      <LedgerSection className="mt-4" title={<>Actions</>}>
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
          <p className="text-sm text-fg-muted">
            Retry and reverse need a second person: your request goes to the{' '}
            <Link className="text-accent-text underline" to="/approvals">
              approvals queue
            </Link>{' '}
            and runs only when a different admin approves it. Cancel only works before submission.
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
          {cancelDisabledReason ? <p className="text-sm text-fg-muted">{cancelDisabledReason}</p> : null}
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
