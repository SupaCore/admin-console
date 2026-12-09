import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createApproval,
  decideApproval,
  downloadAuditExport,
  fetchApprovals,
  fetchEventsMessaging,
  fetchHealth,
  fetchMonthEndList,
  fetchOutbox,
  fetchReport,
  fetchSecurityKeys,
  requestKillSwitch,
  requestKillSwitchRelease,
  requestOutboxReplay,
} from './admin'
import {
  errorResponse,
  installFetchMock,
  jsonResponse,
} from '../test-helpers'

/**
 * Phase A4 API layer tests (E22/E22b/E90/E96/E100/E102/E103–E105/E107/E111/
 * E111b/E114). The fetchers are thin typed wrappers over the gateway client;
 * these tests pin the paths, query params and mutation headers so a
 * contract drift fails here first.
 */
describe('Phase A4 API layer', () => {
  let fetchMock: ReturnType<typeof vi.fn>

  beforeEach(() => {
    fetchMock = installFetchMock()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  it('fetchApprovals builds the list query (filters + pagination)', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ data: [], page: { page: 1, pageSize: 25, totalItems: 0, totalPages: 0 } }))
    await fetchApprovals({ status: 'PENDING', action: 'kill-switch' }, { page: 2, pageSize: 50 })
    const [url] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toContain('/api/v1/admin/approvals')
    expect(url).toContain('status=PENDING')
    expect(url).toContain('action=kill-switch')
    expect(url).toContain('page=2')
    expect(url).toContain('pageSize=50')
  })

  it('fetchApprovals normalises null decisions / requiredSignoffs (Go nil slice)', async () => {
    // Live shape: a record with no decisions yet arrives as
    // `decisions: null` (Go nil slice serialises as JSON null). The
    // Approvals page used to throw TypeError on `decisions.length`
    // before any approval ID was readable.
    const record = { approvalId: 'ap_1', status: 'PENDING', decisions: null, requiredSignoffs: null }
    fetchMock.mockResolvedValue(
      jsonResponse({ data: [record], page: { page: 1, pageSize: 25, totalItems: 1, totalPages: 1 } }),
    )
    const result = await fetchApprovals({})
    expect(result.items[0].decisions).toEqual([])
    expect(result.items[0].requiredSignoffs).toBe(0)
  })

  it('fetchApprovals normalises requiredSignoffs role list to a count (backend wire shape)', async () => {
    // Live shape: the backend serialises requiredSignoffs as the list of
    // sign-off roles (e.g. ["admin"]), not a number.
    const record = { approvalId: 'ap_2', status: 'PENDING', decisions: [], requiredSignoffs: ['admin'] }
    fetchMock.mockResolvedValue(
      jsonResponse({ data: [record], page: { page: 1, pageSize: 25, totalItems: 1, totalPages: 1 } }),
    )
    const result = await fetchApprovals({ action: 'treasury.fund' })
    expect(result.items[0].requiredSignoffs).toBe(1)
  })

  it('decideApproval normalises a null decisions array on the returned record', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({ data: { approvalId: 'ap_1', status: 'APPROVED', decisions: null } }),
    )
    const updated = await decideApproval('ap_1', 'approve', 'Verified.')
    expect(updated.decisions).toEqual([])
  })

  it('createApproval POSTs the E22b body and returns the 202 PENDING record', async () => {
    const record = { approvalId: 'ap_1', status: 'PENDING' }
    fetchMock.mockResolvedValue(jsonResponse({ data: record }, 202))
    const created = await createApproval(
      { action: 'kill-switch', targetType: 'global', targetId: 'pause', reason: 'Outage.' },
      { idempotencyKey: 'key-1' },
    )
    expect(created.approvalId).toBe('ap_1')
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toContain('/api/v1/admin/approvals')
    expect(init.method).toBe('POST')
    expect(new Headers(init.headers).get('Idempotency-Key')).toBe('key-1')
    expect(JSON.parse(init.body as string)).toEqual({
      action: 'kill-switch',
      targetType: 'global',
      targetId: 'pause',
      reason: 'Outage.',
    })
  })

  it('decideApproval posts approve/reject to the E22 paths with a reason', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ data: { approvalId: 'ap_1', status: 'APPROVED' } }))
    await decideApproval('ap_1', 'approve', 'Verified.', { idempotencyKey: 'key-2' })
    let [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toContain('/api/v1/admin/approvals/ap_1/approve')
    expect(init.method).toBe('POST')
    expect(JSON.parse(init.body as string)).toEqual({ reason: 'Verified.' })

    fetchMock.mockResolvedValue(jsonResponse({ data: { approvalId: 'ap_1', status: 'REJECTED' } }))
    await decideApproval('ap_1', 'reject', 'Not justified.')
    ;[url, init] = fetchMock.mock.calls[1] as [string, RequestInit]
    expect(url).toContain('/api/v1/admin/approvals/ap_1/reject')
    expect(JSON.parse(init.body as string)).toEqual({ reason: 'Not justified.' })
  })

  it('downloadAuditExport fetches CSV with the format param and returns a blob + filename', async () => {
    fetchMock.mockResolvedValue(
      new Response('recordId,actorId\nrec_1,super_carol\n', {
        status: 200,
        headers: { 'Content-Type': 'text/csv' },
      }),
    )
    const { blob, filename } = await downloadAuditExport('csv', { action: 'settlement.initiated' })
    expect(filename).toMatch(/^supacore-audit-\d{4}-\d{2}-\d{2}\.csv$/)
    expect(await blob.text()).toContain('rec_1')
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toContain('/api/v1/admin/audit/export')
    expect(url).toContain('format=csv')
    expect(url).toContain('action=settlement.initiated')
    expect(new Headers(init.headers).get('Accept')).toBe('text/csv')
    expect(init.credentials).toBe('include')
  })

  it('downloadAuditExport throws the typed backend error on failure', async () => {
    fetchMock.mockResolvedValue(errorResponse('insufficient role', 'Admin Console requires the admin role', 403))
    await expect(downloadAuditExport('regulator', {})).rejects.toMatchObject({ kind: 'forbidden' })
  })

  it('fetchReport sends period + institutionId as query params', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ data: { period: '2026-11', figures: {} } }))
    await fetchReport({ period: '2026-11', institutionId: 'inst_1' })
    const [url] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toContain('/api/v1/admin/reports?')
    expect(url).toContain('period=2026-11')
    expect(url).toContain('institutionId=inst_1')
  })

  it('requestKillSwitch posts E104 with reason + incidentId + emergency', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ data: { approvalId: 'ap_ks', status: 'PENDING' } }, 202))
    await requestKillSwitch({ reason: 'Outage.', incidentId: 'inc_1', emergency: true }, { idempotencyKey: 'key-3' })
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toContain('/api/v1/admin/kill-switch')
    expect(init.method).toBe('POST')
    expect(JSON.parse(init.body as string)).toEqual({ reason: 'Outage.', incidentId: 'inc_1', emergency: true })
  })

  it('requestKillSwitchRelease posts E105 with a reason', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ data: { approvalId: 'ap_rel', status: 'PENDING' } }, 202))
    await requestKillSwitchRelease({ reason: 'Restored.' })
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toContain('/api/v1/admin/kill-switch/release')
    expect(init.method).toBe('POST')
  })

  it('requestOutboxReplay posts E111b with a reason', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ data: { approvalId: 'ap_ob', status: 'PENDING' } }, 202))
    await requestOutboxReplay('ob_1', { reason: 'Back online.' })
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toContain('/api/v1/admin/events/outbox/ob_1/replay')
    expect(init.method).toBe('POST')
  })

  it('fetchHealth / fetchMonthEndList / fetchOutbox / fetchSecurityKeys / fetchEventsMessaging hit their contract paths', async () => {
    // Fresh Response per call: a shared Response body can only be read once.
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse({ data: {} })))
    await fetchHealth()
    expect((fetchMock.mock.calls[0][0] as string)).toContain('/api/v1/admin/health')

    fetchMock.mockImplementation(() =>
      Promise.resolve(jsonResponse({ data: [], page: { page: 1, pageSize: 25, totalItems: 0, totalPages: 0 } })),
    )
    await fetchMonthEndList()
    expect((fetchMock.mock.calls[1][0] as string)).toContain('/api/v1/admin/reports/month-end')

    await fetchOutbox()
    expect((fetchMock.mock.calls[2][0] as string)).toContain('/api/v1/admin/events/outbox')

    await fetchSecurityKeys({ severity: 'critical' })
    expect((fetchMock.mock.calls[3][0] as string)).toContain('/api/v1/admin/security/keys')
    expect((fetchMock.mock.calls[3][0] as string)).toContain('severity=critical')

    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse({ data: { kafkaLag: null } })))
    const messaging = await fetchEventsMessaging()
    expect((fetchMock.mock.calls[4][0] as string)).toContain('/api/v1/admin/events')
    expect(messaging.kafkaLag).toBeNull()
  })
})
