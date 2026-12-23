import { get, post } from './client'
import { ADMIN_ENDPOINTS } from './endpoints'

/**
 * Wave 4 admin surfaces (14 Dec 2026), verified against backend main
 * 12eeb175 (Wave 0). Only real endpoints are called:
 * - Compliance decisions: KYB approve + compliance approvals decide.
 *   There is no compliance "cases" store and hold mutations are
 *   deliberately not exposed to the console, so neither is invented.
 * Treasury thresholds have NO admin endpoint (institution policy is
 * gateway configuration evaluated at filing); the console shows the
 * snapshot recorded on each filing and says so plainly.
 */

export type ComplianceApproval = {
  id: string
  kind?: string
  resourceId?: string
  action?: string
  institutionId?: string
  maker?: string
  status?: string
  createdAt?: string
  decidedBy?: string
  decidedAt?: string | null
}

/**
 * Stored approval statuses are lowercase (`pending` / `approved` /
 * `rejected` — compliance-engine `pending_approvals.status`). The
 * page used to send `?status=PENDING`; a backend that validates the
 * status case-sensitively answers 400 "unknown status PENDING",
 * which the page showed as "Decisions waiting could not be loaded".
 * Canonicalise to lowercase here so no caller can reintroduce it.
 *
 * Response shape: the BFF envelope carries the upstream body as
 * `data`. That body is a bare array today; tolerate the wrapped
 * `{ approvals: [...] }` / `{ items: [...] }` shapes too instead
 * of silently reading a wrapped queue as empty.
 */
export function fetchComplianceApprovals(status = 'pending'): Promise<ComplianceApproval[]> {
  const canonical = status.trim().toLowerCase()
  const query = canonical ? `?status=${encodeURIComponent(canonical)}` : ''
  return get<unknown>(`${ADMIN_ENDPOINTS.complianceApprovals.path}${query}`).then((data) => {
    const rows = Array.isArray(data)
      ? data
      : data && typeof data === 'object'
        ? ((data as { approvals?: unknown; items?: unknown }).approvals ??
          (data as { items?: unknown }).items)
        : undefined
    if (!Array.isArray(rows)) return []
    return rows.filter(
      (row): row is ComplianceApproval =>
        Boolean(row) && typeof row === 'object' && typeof (row as ComplianceApproval).id === 'string',
    )
  })
}

export function decideComplianceApproval(
  id: string,
  decision: 'approve' | 'reject',
  options: { idempotencyKey: string },
): Promise<ComplianceApproval> {
  return post<ComplianceApproval>(ADMIN_ENDPOINTS.complianceApprovalDecide(id, decision).path, {}, options)
}
