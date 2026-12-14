import { get, getArray, post, put } from './client'
import { ADMIN_ENDPOINTS } from './endpoints'

/**
 * Wave 4 admin surfaces (14 Dec 2026), verified against backend main
 * 12eeb175 (Wave 0). Only real endpoints are called:
 * - Compliance decisions: KYB approve + compliance approvals decide.
 *   There is no compliance "cases" store and hold mutations are
 *   deliberately not exposed to the console, so neither is invented.
 * - Persisted per-user settings (theme/density/landing/page size).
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


export type UserSettings = {
  theme: string
  density: string
  landingSection: string
  defaultPageSize: number
  persisted?: boolean
  updatedAt?: string
}

export function fetchSettings(): Promise<UserSettings> {
  return get<UserSettings>(ADMIN_ENDPOINTS.settings.path)
}

export function saveSettings(
  body: Partial<Omit<UserSettings, 'persisted' | 'updatedAt'>>,
  options: { idempotencyKey: string },
): Promise<UserSettings> {
  return put<UserSettings>(ADMIN_ENDPOINTS.settings.path, body, options)
}
