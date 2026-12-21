import { getList } from './client'
import type { ListPage } from './types'

/**
 * Issuer execution queue (Stage 1 item 7) — read-only staff
 * oversight of the issuer execution worker.
 *
 * Backend contract: GET /api/v1/admin/issuer-approvals/execution-queue
 * (?status=&institution_id=&limit=1..200), admin session. Rows carry
 * the named execution state + next step (Stage 1 item 6 state
 * machine); `status` is the durable outbox status. No action is
 * offered or accepted by the backend — held/dead rows are visible
 * with their reason, never hidden, and this client exposes no
 * mutation.
 */

export const ISSUER_EXECUTION_QUEUE_BASE = '/api/v1/admin/issuer-approvals/execution-queue'

export type ExecutionJobStatus = 'pending' | 'claimed' | 'held' | 'succeeded' | 'failed' | 'dead'
export type ExecutionJobStatusFilter = ExecutionJobStatus | 'all'

/** Named states from the backend execution state machine. */
export type ExecutionState =
  | 'queued'
  | 'claimed'
  | 'screening'
  | 'reserve_check'
  | 'ledger_pending'
  | 'executing'
  | 'reconciling'
  | 'retry_wait'
  | 'held'
  | 'completed'
  | 'failed'
  | 'dead_lettered'

export type ExecutionStepRecord = {
  reference: string
  journal_reference: string | null
  detail: string | null
  at: string
}

export type ExecutionJob = {
  approval_id: string
  request_id: string
  institution_id: string
  kind: string
  execution_key: string
  status: ExecutionJobStatus
  state: ExecutionState
  next_step: string | null
  attempts: number
  next_attempt_at: string
  claimed_by: string | null
  lease_until: string | null
  steps: Record<string, ExecutionStepRecord>
  last_error_code: string | null
  last_error: string | null
  created_at: string
  updated_at: string
  completed_at: string | null
  subject?: { label: string; sublabel: string; status: string }
  amount?: { amount_minor: string; asset_code?: string; currency?: string; decimals: number } | null
}

export function fetchExecutionQueue(
  params: { status?: ExecutionJobStatusFilter; limit?: number } = {},
): Promise<ListPage<ExecutionJob>> {
  const query = new URLSearchParams()
  if (params.status && params.status !== 'all') query.set('status', params.status)
  query.set('limit', String(params.limit ?? 200))
  return getList<ExecutionJob>(ISSUER_EXECUTION_QUEUE_BASE, query.toString())
}
