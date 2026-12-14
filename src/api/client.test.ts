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

  it('times out instead of hanging forever (no spinner trap)', async () => {
    fetchMock.mockImplementation(
      (_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener('abort', () =>
            reject(new DOMException('aborted', 'AbortError')),
          )
        }),
    )
    await expect(get('/api/v1/admin/overview', { timeoutMs: 20 })).rejects.toMatchObject({
      kind: 'service-unavailable',
      code: 'timeout',
    })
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

  it('getList drops null entries and tolerates a null data body', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ data: [{ id: 'a' }, null, { id: 'b' }] }))
    const page = await getList('/api/v1/admin/settlements', '')
    expect(page.items).toEqual([{ id: 'a' }, { id: 'b' }])
    fetchMock.mockResolvedValue(jsonResponse({ data: null }))
    await expect(getList('/api/v1/admin/settlements', '')).resolves.toMatchObject({ items: [] })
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

  describe('401 → identity service redirect (founder 2026-12-14)', () => {
    // The redirect-once flag lives in module state, so these tests reload
    // the client module fresh (vi.resetModules + dynamic import) to reset it.
    // The redirect goes through `loginNavigator.go` (exported from client.ts)
    // because jsdom cannot stub `window.location.assign`.
    let getFresh: typeof get
    let goSpy: ReturnType<typeof vi.spyOn>

    beforeEach(async () => {
      window.sessionStorage.clear()
      vi.resetModules()
      const client = await import('./client')
      getFresh = client.get
      goSpy = vi.spyOn(client.loginNavigator, 'go').mockImplementation(() => {})
      window.history.pushState({}, '', '/settlements')
    })

    afterEach(() => {
      goSpy.mockRestore()
      window.history.pushState({}, '', '/')
    })

    it('redirects straight to gateway login/Keycloak on a 401, preserving next', async () => {
      fetchMock.mockResolvedValue(jsonResponse({ code: 'missing claims', message: 'missing claims' }, 401))
      const error = await getFresh('/api/v1/admin/overview').catch((e: unknown) => e)
      // No instanceof check here: the fresh module (vi.resetModules) has its
      // own ApiError class identity, so assert on the error shape instead.
      expect((error as { kind?: string }).kind).toBe('unauthorized')
      expect(goSpy).toHaveBeenCalledTimes(1)
      expect(goSpy).toHaveBeenCalledWith(`${GATEWAY}/api/v1/auth/login?next=%2Fsettlements`)
    })

    it('redirects only once for concurrent 401s', async () => {
      fetchMock.mockResolvedValue(jsonResponse({ code: 'missing claims', message: 'missing claims' }, 401))
      await Promise.allSettled([
        getFresh('/api/v1/admin/overview'),
        getFresh('/api/v1/admin/settlements'),
      ])
      expect(goSpy).toHaveBeenCalledTimes(1)
    })

    it('does not redirect for a 401 on the /auth/session probe itself', async () => {
      fetchMock.mockResolvedValue(jsonResponse({ code: 'missing claims', message: 'missing claims' }, 401))
      const error = await getFresh('/api/v1/auth/session').catch((e: unknown) => e)
      // Shape check, not instanceof (see the note in the first test above).
      expect((error as { kind?: string }).kind).toBe('unauthorized')
      expect(goSpy).not.toHaveBeenCalled()
    })

    it('does not redirect when already on /login (no loop)', async () => {
      window.history.pushState({}, '', '/login?next=%2Fsettlements')
      fetchMock.mockResolvedValue(jsonResponse({ code: 'missing claims', message: 'missing claims' }, 401))
      await expect(getFresh('/api/v1/admin/overview')).rejects.toMatchObject({
        kind: 'unauthorized',
      })
      expect(goSpy).not.toHaveBeenCalled()
    })

    it('does not redirect for a non-401 error', async () => {
      fetchMock.mockResolvedValue(
        jsonResponse({ code: 'insufficient role', message: 'Admin Console requires the admin role' }, 403),
      )
      await expect(getFresh('/api/v1/admin/overview')).rejects.toMatchObject({ kind: 'forbidden' })
      expect(goSpy).not.toHaveBeenCalled()
    })

    it('does not redirect when a data endpoint 401s but the session is valid (Policy loop)', async () => {
      // Live b680: signed in, Overview loads, /policy sat on Loading.
      // A data endpoint (e.g. the risk-limits proxy) can 401 for its
      // own auth reasons while the BFF session is perfectly valid.
      // Bouncing the whole page to login then returns to /policy,
      // the session check succeeds (clearing the loop guard), the
      // data call 401s again — Loading forever, no Retry. The 401
      // must surface to the section instead; only a dead session
      // (probe also 401) may redirect.
      window.history.pushState({}, '', '/policy')
      fetchMock.mockImplementation((url: string) =>
        Promise.resolve(
          String(url).includes('/api/v1/auth/session')
            ? jsonResponse({ data: { sub: 'u1', name: 'Admin', roles: ['admin'] } }, 200)
            : jsonResponse({ code: 'missing claims', message: 'missing claims' }, 401),
        ),
      )
      const error = await getFresh('/api/v1/risk/limits?institutionId=inst-1').catch(
        (e: unknown) => e,
      )
      expect((error as { kind?: string }).kind).toBe('unauthorized')
      expect(goSpy).not.toHaveBeenCalled()
    })

    it('stops redirecting after repeated 401s across page loads (no auth loop)', async () => {
      fetchMock.mockImplementation(() =>
        Promise.resolve(jsonResponse({ code: 'missing claims', message: 'missing claims' }, 401)),
      )
      // Each iteration simulates a full page load: fresh module state,
      // same tab. If the identity callback keeps returning without a
      // usable session, the console must stop bouncing to login and
      // surface the 401 instead of sitting on Loading forever.
      const goCounts: number[] = []
      for (let load = 0; load < 4; load += 1) {
        vi.resetModules()
        const client = await import('./client')
        const spy = vi.spyOn(client.loginNavigator, 'go').mockImplementation(() => {})
        await expect(client.get('/api/v1/admin/policy?region=NG')).rejects.toMatchObject({
          kind: 'unauthorized',
        })
        goCounts.push(spy.mock.calls.length)
        spy.mockRestore()
      }
      expect(goCounts).toEqual([1, 1, 0, 0])
    })
  })
})
