import { describe, expect, it } from 'vitest'
import { ApiError, errorFromFetchFailure, errorFromResponse, isApiError } from './errors'

describe('ApiError', () => {
  it('carries kind, status, code, message and requestId', () => {
    const error = new ApiError({
      kind: 'forbidden',
      status: 403,
      code: 'insufficient role',
      message: 'Admin Console requires the admin role',
      requestId: 'req-1',
    })
    expect(error.kind).toBe('forbidden')
    expect(error.status).toBe(403)
    expect(error.code).toBe('insufficient role')
    expect(error.message).toBe('Admin Console requires the admin role')
    expect(error.requestId).toBe('req-1')
    expect(isApiError(error)).toBe(true)
    expect(isApiError(new Error('plain'))).toBe(false)
  })
})

describe('errorFromResponse', () => {
  it.each([
    [401, 'unauthorized'],
    [403, 'forbidden'],
    [404, 'not-found'],
    [400, 'validation'],
    [409, 'conflict'],
    [422, 'rejected'],
    [503, 'service-unavailable'],
    [500, 'server'],
  ])('maps HTTP %s to kind %s', (status, kind) => {
    const error = errorFromResponse(status, { code: 'x', message: 'y' }, 'req-9')
    expect(error.kind).toBe(kind)
    expect(error.status).toBe(status)
    expect(error.code).toBe('x')
    expect(error.message).toBe('y')
    expect(error.requestId).toBe('req-9')
  })

  it('uses the exact backend code and message for 401 missing claims', () => {
    const error = errorFromResponse(401, { code: 'missing claims', message: 'missing claims' }, null)
    expect(error.kind).toBe('unauthorized')
    expect(error.code).toBe('missing claims')
  })

  it('falls back to a generic message for a non-JSON error body', () => {
    const error = errorFromResponse(500, null, null)
    expect(error.kind).toBe('server')
    expect(error.message).toContain('500')
  })
})

describe('errorFromFetchFailure', () => {
  it('passes an ApiError through unchanged', () => {
    const original = new ApiError({ kind: 'config', message: 'no api url' })
    expect(errorFromFetchFailure(original)).toBe(original)
  })

  it('maps a thrown fetch failure to kind network', () => {
    const error = errorFromFetchFailure(new TypeError('Failed to fetch'))
    expect(error.kind).toBe('network')
    expect(error.status).toBe(0)
  })
})

describe('humanErrorMessage', () => {
  it('never returns raw JSON', async () => {
    const { humanErrorMessage } = await import('./errors')
    expect(humanErrorMessage('{"code":"x","message":"Ledger is down"}')).toBe('Ledger is down')
    expect(humanErrorMessage({ error: { code: 'x', message: 'Nope' } })).toBe('Nope')
    expect(humanErrorMessage('{"error":"service unavailable"}')).toMatch(/unavailable right now/)
    expect(humanErrorMessage('missing_idempotency_key')).toBe('Missing idempotency key')
    expect(humanErrorMessage(null, 'fallback')).toBe('fallback')
  })
})
