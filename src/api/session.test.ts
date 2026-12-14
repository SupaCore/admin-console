import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getSession, invalidateSession, loginUrl, logout } from './session'

const GATEWAY = 'https://gateway.example.invalid'

const SESSION_USER = {
  sub: 'user-1',
  name: 'Ada Admin',
  roles: ['admin'],
  institutionId: '11111111-1111-4111-8111-111111111111',
  expiresAt: '2026-11-30T18:00:00Z',
  mfaAtLogin: true,
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

describe('bff session (B-03)', () => {
  const fetchMock = vi.fn()

  beforeEach(() => {
    fetchMock.mockReset()
    invalidateSession()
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

  it('getSession returns the signed-in user from /auth/session', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ data: SESSION_USER }))
    await expect(getSession()).resolves.toEqual(SESSION_USER)
    const { url, init, headers } = lastCall()
    expect(url).toBe(`${GATEWAY}/api/v1/auth/session`)
    expect(init.method).toBe('GET')
    expect(init.credentials).toBe('include')
    expect(headers.has('Authorization')).toBe(false)
  })

  it('normalises a null roles array to [] (Go nil slice)', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ data: { ...SESSION_USER, roles: null } }))
    await expect(getSession()).resolves.toMatchObject({ roles: [] })
  })

  it('getSession calls the endpoint once per page load (cached)', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ data: SESSION_USER }))
    const first = getSession()
    const second = getSession()
    await expect(first).resolves.toEqual(SESSION_USER)
    await expect(second).resolves.toEqual(SESSION_USER)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('getSession does not poison the cache on failure — the next call retries', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ code: 'missing claims', message: 'missing claims' }, 401))
    await expect(getSession()).rejects.toMatchObject({ kind: 'unauthorized' })
    fetchMock.mockResolvedValue(jsonResponse({ data: SESSION_USER }))
    await expect(getSession()).resolves.toEqual(SESSION_USER)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('logout posts to /auth/logout and drops the cached session', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ data: SESSION_USER }))
    await getSession()
    expect(fetchMock).toHaveBeenCalledTimes(1)

    fetchMock.mockResolvedValue(jsonResponse({ data: {} }))
    await logout()
    const { url, init, headers } = lastCall()
    expect(url).toBe(`${GATEWAY}/api/v1/auth/logout`)
    expect(init.method).toBe('POST')
    expect(headers.has('Authorization')).toBe(false)

    // The cache is dropped: the next session check refetches.
    fetchMock.mockResolvedValue(jsonResponse({ data: SESSION_USER }))
    await getSession()
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it('logout still drops the local session when the call itself fails', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ data: SESSION_USER }))
    await getSession()
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'))
    await expect(logout()).rejects.toMatchObject({ kind: 'network' })
    fetchMock.mockResolvedValue(jsonResponse({ data: SESSION_USER }))
    await getSession()
    // logout's fetch + the refetch after the dropped cache.
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it('loginUrl points at the gateway login with the encoded next path', () => {
    expect(loginUrl('/settlements')).toBe(
      `${GATEWAY}/api/v1/auth/login?next=%2Fsettlements`,
    )
    expect(loginUrl('/')).toBe(`${GATEWAY}/api/v1/auth/login?next=%2F`)
  })

  it('loginUrl never lets next become an open redirect', () => {
    expect(loginUrl('https://evil.example.invalid/')).toBe(
      `${GATEWAY}/api/v1/auth/login?next=%2F`,
    )
    expect(loginUrl('//evil.example.invalid/')).toBe(
      `${GATEWAY}/api/v1/auth/login?next=%2F`,
    )
    expect(loginUrl('')).toBe(`${GATEWAY}/api/v1/auth/login?next=%2F`)
  })

  it('never reads or writes a token in browser storage', async () => {
    const getSpy = vi.spyOn(window.localStorage, 'getItem')
    const setSpy = vi.spyOn(window.localStorage, 'setItem')
    const sessionGetSpy = vi.spyOn(window.sessionStorage, 'getItem')
    const sessionSetSpy = vi.spyOn(window.sessionStorage, 'setItem')
    fetchMock.mockResolvedValue(jsonResponse({ data: SESSION_USER }))
    await getSession()
    fetchMock.mockResolvedValue(jsonResponse({ data: {} }))
    await logout()
    expect(getSpy).not.toHaveBeenCalled()
    expect(setSpy).not.toHaveBeenCalled()
    expect(sessionGetSpy).not.toHaveBeenCalled()
    expect(sessionSetSpy).not.toHaveBeenCalled()
  })
})
