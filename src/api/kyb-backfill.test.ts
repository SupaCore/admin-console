import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { runInstitutionKybBackfill } from './a2a3'
import { installFetchMock, jsonResponse, lastFetchCall } from '../test-helpers'

/**
 * KYB backfill API layer: POST /api/v1/admin/institutions/kyb-backfill
 * (admin only, idempotent). 200 when every institution was handled,
 * 207 with a `failed` list when some were not — both are results the
 * page shows, not errors. The gateway client must add the
 * Idempotency-Key and forward the CSRF cookie like every mutation.
 */
describe('KYB backfill API layer', () => {
  let fetchMock: ReturnType<typeof vi.fn>
  beforeEach(() => {
    fetchMock = installFetchMock()
    document.cookie = 'XSRF-TOKEN=test-csrf-token'
  })
  afterEach(() => {
    document.cookie = 'XSRF-TOKEN=; expires=Thu, 01 Jan 1970 00:00:00 GMT'
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  it('POSTs the BFF route with idempotency + CSRF and returns the counts', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({
        data: {
          institutions: 32,
          waitingCreated: 32,
          existingDecisionRecords: 0,
          engineDraftsCreated: 32,
          failed: [],
          note: 'backfill records wait for evidence and a compliance decision; no approval was invented',
        },
      }),
    )
    const result = await runInstitutionKybBackfill({ idempotencyKey: 'k-backfill-1' })
    expect(result).toEqual({
      institutions: 32,
      waitingCreated: 32,
      existingDecisionRecords: 0,
      engineDraftsCreated: 32,
      failed: [],
      note: 'backfill records wait for evidence and a compliance decision; no approval was invented',
    })
    const { url, init, headers } = lastFetchCall(fetchMock)
    expect(url).toContain('/api/v1/admin/institutions/kyb-backfill')
    expect(init.method).toBe('POST')
    expect(JSON.parse(String(init.body))).toEqual({})
    expect(headers.get('Idempotency-Key')).toBe('k-backfill-1')
    expect(headers.get('X-CSRF-Token')).toBe('test-csrf-token')
  })

  it('207 partial failure is a result with the failed list, not a throw', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(
        {
          data: {
            institutions: 32,
            waitingCreated: 31,
            existingDecisionRecords: 0,
            engineDraftsCreated: 31,
            failed: ['inst_9: engine draft status 503 unavailable'],
            note: 'backfill records wait for evidence and a compliance decision; no approval was invented',
          },
        },
        207,
      ),
    )
    const result = await runInstitutionKybBackfill()
    expect(result.waitingCreated).toBe(31)
    expect(result.failed).toEqual(['inst_9: engine draft status 503 unavailable'])
    // No key supplied: the client generates one per user action.
    expect(lastFetchCall(fetchMock).headers.get('Idempotency-Key')).toBeTruthy()
  })

  it('a null failed list (Go nil slice) becomes an empty array', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({
        data: {
          institutions: 2,
          waitingCreated: 0,
          existingDecisionRecords: 2,
          engineDraftsCreated: 0,
          failed: null,
        },
      }),
    )
    const result = await runInstitutionKybBackfill()
    expect(result.failed).toEqual([])
    expect(result.note).toBeUndefined()
  })
})
