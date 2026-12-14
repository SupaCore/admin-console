/**
 * On-call escalation contacts + timer policies (A5 chunk 4;
 * ADR A5 §5.2/§5.3, D-2026-12-07-57).
 *
 * Contacts are institution-specific and administratively
 * managed: institution + severity (P1/P2/P3) + role
 * (primary/secondary/incident). There is no global recipient
 * and no default address — an institution with no contacts
 * escalates to nobody, and the backend records that honestly
 * (`no_recipients` delivery rows).
 *
 * Timer defaults (backend D-57 policy, shown from the API —
 * never hard-coded here as truth): P1 ack 5m / escalate 10m,
 * P2 15m / 30m, P3 4h / next business day (Mon–Fri UTC,
 * 09:00 UTC, no holiday calendar).
 *
 * Delivery honesty: backend delivery currently records the
 * attempt (`logged`) through an AlertDeliverer seam; the
 * notification send path is not wired yet, so a `logged`
 * delivery did not page a human. The page says so.
 */
import { ADMIN_ENDPOINTS } from './endpoints'
import { getArray, getList, patch, post, put } from './client'
import { buildListQuery } from './pagination'
import type { ListPage, PageParams } from './types'

export type OncallSeverity = 'P1' | 'P2' | 'P3'
export type OncallRole = 'primary' | 'secondary' | 'incident'
export type OncallChannel = 'email' | 'sms' | 'webhook'

export type OncallContact = {
  id: string
  institutionId: string
  severity: OncallSeverity
  role: OncallRole
  channel: OncallChannel
  address: string
  displayName?: string
  enabled: boolean
  createdBy?: string
  updatedBy?: string
  createdAt?: string
  updatedAt?: string
}

export type OncallContactInput = {
  institutionId: string
  severity: OncallSeverity
  role: OncallRole
  channel: OncallChannel
  address: string
  displayName?: string
  enabled?: boolean
}

export type OncallPolicy = {
  institutionId: string
  severity: OncallSeverity
  ackSeconds: number
  escalationSeconds?: number
  escalationNextBusinessDay: boolean
  /** institution | global | default — where the effective timers came from. */
  source: string
  updatedBy?: string
  updatedAt?: string
}

export type OncallEscalation = {
  id: string
  alertId: string
  institutionId: string
  severity: OncallSeverity
  title: string
  status: 'notified' | 'ack_overdue' | 'escalated' | 'acknowledged'
  raisedAt?: string
  ackDeadline?: string
  escalationDeadline?: string
  ackedAt?: string | null
  ackedBy?: string
  ackLate?: boolean
  escalatedAt?: string | null
}

export function fetchOncallContacts(
  filters: { institutionId?: string; severity?: string; role?: string; enabled?: string },
  pageParams: PageParams = {},
): Promise<ListPage<OncallContact>> {
  return getList<OncallContact>(
    ADMIN_ENDPOINTS.oncallContacts.path,
    buildListQuery(pageParams, filters),
  )
}

export function createOncallContact(
  body: OncallContactInput,
  options: { idempotencyKey?: string } = {},
): Promise<OncallContact> {
  return post<OncallContact>(ADMIN_ENDPOINTS.oncallContacts.path, body, {
    idempotencyKey: options.idempotencyKey,
  })
}

export function updateOncallContact(
  id: string,
  body: Partial<OncallContactInput>,
  options: { idempotencyKey?: string } = {},
): Promise<OncallContact> {
  return patch<OncallContact>(ADMIN_ENDPOINTS.oncallContact(id).path, body, {
    idempotencyKey: options.idempotencyKey,
  })
}

/** Effective P1/P2/P3 policies. The BFF returns them as a bare list in the envelope data. */
export function fetchOncallPolicies(institutionId?: string): Promise<OncallPolicy[]> {
  const query = institutionId ? `?institutionId=${encodeURIComponent(institutionId)}` : ''
  return getArray<OncallPolicy>(`${ADMIN_ENDPOINTS.oncallPolicies.path}${query}`)
}

export function putOncallPolicy(
  severity: OncallSeverity,
  body: {
    institutionId?: string
    ackSeconds: number
    escalationSeconds?: number
    escalationNextBusinessDay: boolean
  },
  options: { idempotencyKey?: string } = {},
): Promise<OncallPolicy> {
  return put<OncallPolicy>(ADMIN_ENDPOINTS.oncallPolicy(severity).path, body, {
    idempotencyKey: options.idempotencyKey,
  })
}

export function fetchOncallEscalations(
  filters: { institutionId?: string; severity?: string; status?: string },
  pageParams: PageParams = {},
): Promise<ListPage<OncallEscalation>> {
  return getList<OncallEscalation>(
    ADMIN_ENDPOINTS.oncallEscalations.path,
    buildListQuery(pageParams, filters),
  )
}

export function ackOncallEscalation(
  id: string,
  options: { idempotencyKey?: string } = {},
): Promise<OncallEscalation> {
  return post<OncallEscalation>(ADMIN_ENDPOINTS.oncallEscalationAck(id).path, {}, {
    idempotencyKey: options.idempotencyKey,
  })
}

/**
 * Raise a test/manual escalation into the on-call engine (admin only).
 * Idempotent on alertId — the BFF defaults it to the Idempotency-Key,
 * so a retried raise returns the existing escalation instead of
 * paging twice.
 */
export function raiseOncallEscalation(
  body: {
    institutionId?: string
    severity: OncallSeverity
    title: string
    alertId?: string
  },
  options: { idempotencyKey?: string } = {},
): Promise<OncallEscalation> {
  return post<OncallEscalation>(ADMIN_ENDPOINTS.oncallEscalationCreate.path, body, {
    idempotencyKey: options.idempotencyKey,
  })
}
