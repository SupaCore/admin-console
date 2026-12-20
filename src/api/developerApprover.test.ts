import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ADMIN_REVOCATION_API_AVAILABLE,
  approveGoLiveRequest,
  fetchGoLiveQueue,
  rejectGoLiveRequest,
  setEntitlement,
} from './developerApprover'
import { installFetchMock, jsonResponse } from '../test-helpers'

describe('developerApprover API client', () => {
  let fetchMock: ReturnType<typeof vi.fn>
  beforeEach(() => {
    fetchMock = installFetchMock()
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse({ data: [], page: { page: 1, pageSize: 25, totalItems: 0, totalPages: 0 } })))
  })
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

  it('queue defaults to pending_review and encodes search', async () => {
    await fetchGoLiveQueue({ q: 'alpha bank' })
    const url = fetchMock.mock.calls[0][0] as string
    expect(url).toContain('/api/v1/admin/developer-go-live/requests?status=pending_review')
    expect(url).toContain('q=alpha+bank')
  })

  it('reject and revoke refuse an empty reason before any call', () => {
    expect(() => rejectGoLiveRequest('gl_1', '  ')).toThrow(/reason is required/)
    expect(() => setEntitlement('inst-1', 'revoked', '')).toThrow(/reason is required/)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('approve trims the note and posts to the audited route', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse({ data: {} })))
    await approveGoLiveRequest('gl_1', '  ok  ')
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toContain('/requests/gl_1/approve')
    expect(JSON.parse(init.body as string)).toEqual({ note: 'ok' })
  })

  it('revocation Admin API is available in the contract', () => {
    expect(ADMIN_REVOCATION_API_AVAILABLE).toBe(true)
  })
})
