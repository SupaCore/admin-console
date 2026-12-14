import { getArray, post } from './client'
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

export function fetchComplianceApprovals(status = 'PENDING'): Promise<ComplianceApproval[]> {
  const query = status ? `?status=${encodeURIComponent(status)}` : ''
  return getArray<ComplianceApproval>(`${ADMIN_ENDPOINTS.complianceApprovals.path}${query}`)
}

export function decideComplianceApproval(
  id: string,
  decision: 'approve' | 'reject',
  options: { idempotencyKey: string },
): Promise<ComplianceApproval> {
  return post<ComplianceApproval>(ADMIN_ENDPOINTS.complianceApprovalDecide(id, decision).path, {}, options)
}


