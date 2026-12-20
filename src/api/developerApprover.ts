import { get, getList, post } from './client'
import type { ListPage } from './types'

/**
 * SupaCore Admin approver API — developer go-live queue + production
 * entitlement, plus Admin revocation approvals.
 *
 * Audited contract (backend `apps/api-gateway/internal/developerbff/
 * golive_approver.go`, README "Go-live approver queue + production
 * entitlement", Wave C W1): mounted at `/api/v1/admin/developer-go-live`
 * inside the authenticated `/api/v1` group, admin session + CSRF.
 * Every route requires role `admin` + MFA (`amr` otp/mfa): no claims
 * 401 `session_required`, wrong role / no MFA 403 `forbidden` (audited).
 * Mutations require `Idempotency-Key` (the shared client sends one per
 * call, plus `X-CSRF-Token` from the XSRF cookie) and are
 * audit-before-success. Until gateway migration 000020 runs the queue
 * answers honest 503 naming that migration.
 *
 * Revocation approvals (Admin contract, aligned 20 Dec 2026):
 * `/api/v1/admin/developer-revocation-approvals` — GET list
 * (?status&q&page), GET /:id, POST /:id/approve {} and
 * POST /:id/reject {}. Same admin+MFA gate and Idempotency-Key
 * mutation rule as the go-live queue. Maker cannot approve their
 * own filing (403 `maker_cannot_approve`).
 */

export const DEVELOPER_GO_LIVE_BASE = '/api/v1/admin/developer-go-live'
export const DEVELOPER_REVOCATION_BASE = '/api/v1/admin/developer-revocation-approvals'

/** Admin revocation-approval API is live in the backend contract. */
export const ADMIN_REVOCATION_API_AVAILABLE = true

export type GoLiveStatus = 'pending_review' | 'approved' | 'rejected'
export type GoLiveStatusFilter = GoLiveStatus | 'all'
export type EntitlementStatus = 'none' | 'entitled' | 'revoked'

export type ProductionEntitlement = {
  status: EntitlementStatus
  request_id: string | null
  granted_by: string | null
  granted_at: string | null
  revoked_by: string | null
  revoked_at: string | null
  note: string | null
}

export type GoLiveRequest = {
  request_id: string
  institution_id: string
  requested_by: string
  support_contact: string
  notes: string
  status: GoLiveStatus
  created_at: string
  decided_at: string | null
  decided_by: string | null
  decision_note: string | null
  entitlement: ProductionEntitlement
  /** Institution's current state (judged on its latest request). */
  production_api_keys: 'locked' | 'unlocked'
}

export type EntitlementRead = {
  institution_id: string
  entitlement: ProductionEntitlement
  latest_go_live_request: {
    request_id: string
    status: GoLiveStatus
    requested_by: string
    created_at: string
    decided_at: string | null
    decided_by: string | null
  } | null
  production_api_keys: 'locked' | 'unlocked'
}

const NOTE_MAX = 2000

function checkedNote(note: string, required: boolean, what: string): string {
  const trimmed = note.trim()
  if (required && !trimmed) throw new Error(`A reason is required to ${what}.`)
  if (trimmed.length > NOTE_MAX) throw new Error(`The note is too long — ${NOTE_MAX} characters maximum.`)
  return trimmed
}

/** Queue across institutions, newest first. Default: pending only. */
export function fetchGoLiveQueue(
  params: { status?: GoLiveStatusFilter; q?: string; page?: number; pageSize?: number } = {},
): Promise<ListPage<GoLiveRequest>> {
  const query = new URLSearchParams()
  query.set('status', params.status ?? 'pending_review')
  if (params.q?.trim()) query.set('q', params.q.trim())
  query.set('page', String(params.page ?? 1))
  query.set('pageSize', String(params.pageSize ?? 25))
  return getList<GoLiveRequest>(`${DEVELOPER_GO_LIVE_BASE}/requests`, query.toString())
}

export function fetchGoLiveRequest(id: string): Promise<GoLiveRequest> {
  return get<GoLiveRequest>(`${DEVELOPER_GO_LIVE_BASE}/requests/${encodeURIComponent(id)}`)
}

/**
 * Approve: decides exactly once, decider != requester (403
 * `go_live_self_decision`), second decision 409
 * `go_live_already_decided`. Approval writes the production
 * entitlement in the same transaction.
 */
export function approveGoLiveRequest(id: string, note = ''): Promise<GoLiveRequest> {
  return post<GoLiveRequest>(
    `${DEVELOPER_GO_LIVE_BASE}/requests/${encodeURIComponent(id)}/approve`,
    { note: checkedNote(note, false, 'approve') },
  )
}

/** Reject: a reason is required so the institution knows what to fix. */
export function rejectGoLiveRequest(id: string, note: string): Promise<GoLiveRequest> {
  return post<GoLiveRequest>(
    `${DEVELOPER_GO_LIVE_BASE}/requests/${encodeURIComponent(id)}/reject`,
    { note: checkedNote(note, true, 'reject — the institution is told this reason') },
  )
}

export function fetchEntitlement(institutionId: string): Promise<EntitlementRead> {
  return get<EntitlementRead>(
    `${DEVELOPER_GO_LIVE_BASE}/institutions/${encodeURIComponent(institutionId)}/entitlement`,
  )
}

/**
 * Grant (`entitled`) requires the latest request approved (409
 * `go_live_not_approved`); revoke (`revoked`) requires a reason and an
 * entitled record (404 none, 409 `entitlement_conflict` no-op).
 * Revoking locks new production key creation; existing keys untouched.
 */
export function setEntitlement(
  institutionId: string,
  status: 'entitled' | 'revoked',
  note = '',
): Promise<EntitlementRead> {
  return post<EntitlementRead>(
    `${DEVELOPER_GO_LIVE_BASE}/institutions/${encodeURIComponent(institutionId)}/entitlement`,
    { status, note: checkedNote(note, status === 'revoked', 'revoke production access') },
  )
}

/* --- Revocation approvals: Admin contract --- */

export type RevocationApprovalStatus =
  | 'pending' | 'approved' | 'rejected' | 'expired' | 'superseded'

/**
 * Row exactly as the Admin contract returns it. `key_prefix` /
 * `key_environment` identify the key (e.g. sk_live_ / production);
 * `can_approve` / `can_reject` are the backend's word for this
 * caller — the UI explains, never guesses.
 */
export type RevocationApproval = {
  approval_id: string
  institution_id: string
  key_id: string
  key_name: string
  key_prefix: string | null
  key_environment: string | null
  key_status: string | null
  maker_subject: string
  reason: string
  status: RevocationApprovalStatus
  created_at: string
  expires_at: string
  approver: string | null
  decided_at: string | null
  can_approve: boolean
  can_reject: boolean
}

export function fetchRevocationApprovals(
  params: { status?: RevocationApprovalStatus | 'all'; q?: string; page?: number; pageSize?: number } = {},
): Promise<ListPage<RevocationApproval>> {
  const query = new URLSearchParams()
  // Always explicit: the backend defaults to pending, so omitting
  // 'all' would silently show only the pending queue.
  query.set('status', params.status ?? 'pending')
  if (params.q?.trim()) query.set('q', params.q.trim())
  query.set('page', String(params.page ?? 1))
  query.set('pageSize', String(params.pageSize ?? 25))
  return getList<RevocationApproval>(DEVELOPER_REVOCATION_BASE, query.toString())
}

export function fetchRevocationApproval(id: string): Promise<RevocationApproval> {
  return get<RevocationApproval>(`${DEVELOPER_REVOCATION_BASE}/${encodeURIComponent(id)}`)
}

/** Approve revokes the key; reject keeps it active. Body is `{}`. */
export function decideRevocationApproval(
  id: string,
  approve: boolean,
): Promise<{ status: string; approval_id: string; key_id: string }> {
  return post(
    `${DEVELOPER_REVOCATION_BASE}/${encodeURIComponent(id)}/${approve ? 'approve' : 'reject'}`,
    {},
  )
}
