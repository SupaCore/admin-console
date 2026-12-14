import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Alert, Button, Card } from '@heroui/react'
import {
  DataStateView,
  Money,
  PageHeader,
  SkeletonTable,
  StatusBadge,
  stateForError,
  type DataState,
} from '../components/ui'
import RefreshBar from '../components/RefreshBar'
import {
  cancelSettlement,
  fetchSettlement,
  newIdempotencyKey,
  COMPOSED_FLOW_STEPS,
  type SettlementDetail as SettlementDetailData,
  type TimelineStep,
} from '../api'
import { formatLagosTime } from '../lib/money'

/**
 * A3 Settlement detail (`/settlements/:id`) — Phase A1.
 *
 * Calls E06 `GET /api/v1/admin/settlements/{id}` and renders the full
 * composed flow (ValidateAsset → … → Audit — the contract calls it 13 steps
 * but enumerates 14; the page renders the enumerated list) with per-step status
 * and error, the linked journal, rail reference, and reconciliation + audit
 * links. Steps the backend did not return render as "not reported" — never
 * as done.
 *
 * Actions in this phase: cancel pre-submission only (E10, confirm-gated,
 * one Idempotency-Key per action). Retry (E09) and reverse (E11) are
 * RENDERED as disabled buttons with the reason "requires dual control —
 * Phase A4" and make NO endpoint call.
 */
const PRE_SUBMISSION_STATUSES = ['pending', 'created', 'draft', 'initiated']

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

export default function SettlementDetail() {
  const { id } = useParams<{ id: string }>()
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
        setCancelResult('Cancellation requested (pre-submission). The settlement will show as cancelled once the BFF confirms it.')
        setCancelState(null)
        setCancelConfirm(false)
        load()
      })
      .catch((error: unknown) => {
        setCancelState(stateForError(error))
      })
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
        <PageHeader title="Settlement detail" description={`Settlement ${id ?? ''}`} />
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

  const cancellable = PRE_SUBMISSION_STATUSES.includes((detail.status ?? '').toLowerCase())
  const cancelDisabledReason = cancellable
    ? null
    : `Too late to cancel — status is ${detail.status ?? 'unknown'}. Cancel is pre-submission only (E10); the backend returns 422 after submission.`

  return (
    <>
      <PageHeader
        title={`Settlement ${detail.id}`}
        description={`${detail.institutionId} · ${detail.rail} · ${detail.corridor}`}
      />
      <RefreshBar lastUpdated={lastUpdated} fetchMs={fetchMs} loading={loading} onRefresh={load} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="border border-line bg-canvas-elevated">
          <Card.Header>
            <Card.Title>Summary</Card.Title>
          </Card.Header>
          <Card.Content className="flex flex-col gap-1 text-sm">
            <p>
              Amount: <Money amountMinor={detail.amountMinor} currency={detail.currency} />
            </p>
            <p>
              Status: <StatusBadge status={detail.status} />
            </p>
            <p>Institution: {detail.institutionId}</p>
            <p>Rail: {detail.rail}</p>
            <p>Corridor: {detail.corridor}</p>
            <p>Created: {formatLagosTime(detail.createdAt) ?? '—'}</p>
            <p>Updated: {formatLagosTime(detail.updatedAt) ?? '—'}</p>
            {detail.idempotencyKey ? <p>Idempotency key: <span className="font-mono">{detail.idempotencyKey}</span></p> : null}
            {detail.fx ? (
              <p>
                FX: {detail.fx.fromCurrency}→{detail.fx.toCurrency}
                {detail.fx.rate ? ` @ ${detail.fx.rate}` : ''}
                {detail.fx.quoteId ? ` (quote ${detail.fx.quoteId})` : ''}
                {detail.fx.expiresAt ? `, expires ${formatLagosTime(detail.fx.expiresAt)}` : ''}
              </p>
            ) : (
              <p className="text-fg-muted">No FX breakdown returned.</p>
            )}
            {detail.fees ? (
              <p>
                Fees: <Money amountMinor={detail.fees.amountMinor} currency={detail.fees.currency ?? detail.currency} />
                {detail.fees.scheduleId ? ` (schedule ${detail.fees.scheduleId})` : ''}
              </p>
            ) : (
              <p className="text-fg-muted">No fee breakdown returned.</p>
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
          </Card.Content>
        </Card>

        <Card className="border border-line bg-canvas-elevated">
          <Card.Header>
            <Card.Title>Composed-flow timeline</Card.Title>
          </Card.Header>
          <Card.Content>
            <ol className="flex flex-col gap-2 text-sm">
              {COMPOSED_FLOW_STEPS.map((stepName, index) => {
                const step = stepFor(detail.timeline, stepName)
                return (
                  <li key={stepName} className="flex flex-col gap-0.5 border-b border-line pb-2 last:border-0">
                    <span>
                      <span className="font-mono text-fg-muted">{String(index + 1).padStart(2, '0')}. </span>
                      {stepName} —{' '}
                      <strong>{step ? STEP_STATUS_LABEL[step.status] ?? step.status : 'not reported'}</strong>
                    </span>
                    {step?.error ? (
                      <span className="text-danger">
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
          </Card.Content>
        </Card>
      </div>

      <Card className="mt-4 border border-line bg-canvas-elevated">
        <Card.Header>
          <Card.Title>Actions</Card.Title>
        </Card.Header>
        <Card.Content className="flex flex-col gap-3">
          <div className="flex flex-wrap gap-2">
            <span title={cancelDisabledReason ?? 'Cancel this settlement (pre-submission only, E10)'}>
              <Button
                variant="secondary"
                size="sm"
                isDisabled={!cancellable}
                aria-label="Cancel settlement (pre-submission only, E10)"
                onPress={() => setCancelConfirm(true)}
              >
                Cancel settlement
              </Button>
            </span>
            <span title="Retry requires dual control — Phase A4 (E09). No retry is sent from this page.">
              <Button
                variant="secondary"
                size="sm"
                isDisabled
                aria-label="Retry settlement (disabled: requires dual control — Phase A4)"
              >
                Retry settlement
              </Button>
            </span>
            <span title="Reverse requires dual control — Phase A4 (E11). No reversal is sent from this page.">
              <Button
                variant="secondary"
                size="sm"
                isDisabled
                aria-label="Reverse settlement (disabled: requires dual control — Phase A4)"
              >
                Reverse settlement
              </Button>
            </span>
          </div>
          <p className="text-sm text-fg-muted">
            Retry and reverse are disabled in this phase: they require dual control — Phase A4 (E09/E11).
            Cancel is pre-submission only (E10).
          </p>
          {cancelDisabledReason ? <p className="text-sm text-fg-muted">{cancelDisabledReason}</p> : null}
          {cancelConfirm ? (
            <div className="flex flex-col gap-2">
              <Alert>
                <Alert.Indicator />
                <Alert.Content>
                  <Alert.Title>Confirm cancellation</Alert.Title>
                  <Alert.Description>
                    This cancels settlement <span className="font-mono">{detail.id}</span> before submission
                    (E10). A fresh Idempotency-Key is generated for each submission.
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
          ) : null}
          {cancelState ? <DataStateView state={cancelState} /> : null}
          {cancelResult ? <p className="text-sm text-fg">{cancelResult}</p> : null}
        </Card.Content>
      </Card>
    </>
  )
}
