import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { get, getList, post } from './client'
import { ApiError } from './errors'
import { buildListQuery } from './pagination'

const GATEWAY = 'https://gateway.example.invalid'

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  })
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

describe('api client', () => {
  const fetchMock = vi.fn()

  beforeEach(() => {
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
    vi.stubEnv('VITE_API_URL', GATEWAY)
    document.cookie = 'XSRF-TOKEN=; expires=Thu, 01 Jan 1970 00:00:00 GMT'
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  function lastCall() {
    const [url, init] = fetchMock.mock.calls.at(-1) as [string, RequestInit]
    return { url, init, headers: new Headers(init.headers) }
  }

  it('calls VITE_API_URL only, with credentials and tracing headers, and no Authorization header', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ data: { ok: true } }))
    await get('/api/v1/admin/overview')

    expect(fetchMock).toHaveBeenCalledTimes(1)
    const { url, init, headers } = lastCall()
    expect(url).toBe(`${GATEWAY}/api/v1/admin/overview`)
    expect(init.method).toBe('GET')
    expect(init.credentials).toBe('include')
    expect(headers.get('X-Request-ID')).toMatch(UUID_RE)
    expect(headers.get('X-Correlation-ID')).toMatch(UUID_RE)
    expect(headers.has('Authorization')).toBe(false)
    expect(headers.has('Idempotency-Key')).toBe(false)
  })

  it('never reads or writes a token in browser storage', async () => {
    const getSpy = vi.spyOn(window.localStorage, 'getItem')
    const setSpy = vi.spyOn(window.localStorage, 'setItem')
    const sessionSetSpy = vi.spyOn(window.sessionStorage, 'setItem')
    fetchMock.mockResolvedValue(jsonResponse({ data: {} }))
    await get('/api/v1/admin/overview')
    expect(getSpy).not.toHaveBeenCalled()
    expect(setSpy).not.toHaveBeenCalled()
    expect(sessionSetSpy).not.toHaveBeenCalled()
  })

  it('sends Idempotency-Key on mutations, reusing a caller-supplied key', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ data: { id: '1' } }, 202))
    await post('/api/v1/admin/settlements/x/retry', { reason: 'rail timeout' }, { idempotencyKey: 'key-1' })
    const { headers } = lastCall()
    expect(headers.get('Idempotency-Key')).toBe('key-1')
  })

  it('generates an Idempotency-Key when the caller does not supply one', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ data: {} }, 202))
    await post('/api/v1/admin/settlements/x/retry', { reason: 'rail timeout' })
    expect(lastCall().headers.get('Idempotency-Key')).toMatch(UUID_RE)
  })

  it('shares one X-Correlation-ID across calls of the same user action', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse({ data: {} })))
    await get('/api/v1/admin/overview', { correlationId: 'corr-1' })
    await get('/api/v1/admin/settlements', { correlationId: 'corr-1' })
    const first = new Headers(fetchMock.mock.calls[0][1].headers).get('X-Correlation-ID')
    const second = new Headers(fetchMock.mock.calls[1][1].headers).get('X-Correlation-ID')
    expect(first).toBe('corr-1')
    expect(second).toBe('corr-1')
  })

  it('forwards the BFF CSRF cookie on mutations, and only on mutations', async () => {
    document.cookie = 'XSRF-TOKEN=csrf-123'
    fetchMock.mockResolvedValue(jsonResponse({ data: {} }))
    await get('/api/v1/admin/overview')
    expect(lastCall().headers.get('X-CSRF-Token')).toBeNull()

    fetchMock.mockResolvedValue(jsonResponse({ data: {} }, 202))
    await post('/api/v1/admin/settlements/x/retry', { reason: 'r' })
    expect(lastCall().headers.get('X-CSRF-Token')).toBe('csrf-123')
  })

  it('unwraps the BFF envelope and normalises a bare proxied body', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({ data: { count: 3 }, page: { page: 1, pageSize: 25, totalItems: 3, totalPages: 1 }, meta: { requestId: 'r1', generatedAt: '2026-11-27T00:00:00Z', source: 'admin-bff' } }),
    )
    await expect(get('/api/v1/admin/overview')).resolves.toEqual({ count: 3 })

    fetchMock.mockResolvedValue(jsonResponse([{ id: 'a' }]))
    await expect(get('/api/v1/settlements')).resolves.toEqual([{ id: 'a' }])
  })

  it('returns list pages with clamped pagination', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({ data: [], page: { page: 1, pageSize: 100, totalItems: 0, totalPages: 0 } }),
    )
    const page = await getList('/api/v1/admin/settlements', buildListQuery({ pageSize: 1000 }))
    expect(lastCall().url).toContain('pageSize=100')
    expect(page.items).toEqual([])
    expect(page.page.pageSize).toBe(100)
  })

  it.each([
    [401, { code: 'missing claims', message: 'missing claims' }, 'unauthorized'],
    [403, { code: 'insufficient role', message: 'Admin Console requires the admin role' }, 'forbidden'],
    [404, { code: 'not found', message: 'not found' }, 'not-found'],
    [503, { code: 'service unavailable', message: 'service unavailable' }, 'service-unavailable'],
    [422, { code: 'rail cannot reverse', message: 'rail cannot reverse' }, 'rejected'],
  ])('maps HTTP %s to a typed ApiError (%s)', async (status, body, kind) => {
    fetchMock.mockResolvedValue(jsonResponse(body, status))
    const error = await get('/api/v1/admin/overview').catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ApiError)
    expect((error as ApiError).kind).toBe(kind)
    expect((error as ApiError).status).toBe(status)
    expect((error as ApiError).code).toBe((body as { code: string }).code)
  })

  it('maps an unreachable gateway to kind network', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'))
    const error = await get('/api/v1/admin/overview').catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ApiError)
    expect((error as ApiError).kind).toBe('network')
  })

  it('fails with kind config when VITE_API_URL is missing', async () => {
    vi.stubEnv('VITE_API_URL', '')
    const error = await get('/api/v1/admin/overview').catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ApiError)
    expect((error as ApiError).kind).toBe('config')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('rejects an empty successful response instead of inventing data', async () => {
    fetchMock.mockResolvedValue(new Response('', { status: 200 }))
    const error = await get('/api/v1/admin/overview').catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ApiError)
    expect((error as ApiError).kind).toBe('server')
  })
})
