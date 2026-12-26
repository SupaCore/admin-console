import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { render } from '@testing-library/react'
import DashboardLayout from './DashboardLayout'
import { ThemeProvider } from '../theme/ThemeProvider'
import { GATEWAY, installFetchMock, jsonResponse } from '../test-helpers'
import { invalidateSession, loginNavigator } from '../api'

const SESSION_USER = {
  sub: 'user-1',
  name: 'Ada Admin',
  roles: ['admin'],
  institutionId: '11111111-1111-4111-8111-111111111111',
  expiresAt: '2026-11-30T18:00:00Z',
  mfaAtLogin: true,
}

function renderLayout(initialEntry = '/') {
  // ThemeProvider is required: the header renders ThemeToggle, which calls
  // useTheme() and throws outside the provider.
  return render(
    <ThemeProvider>
      <MemoryRouter initialEntries={[initialEntry]}>
        <Routes>
          <Route path="/login" element={<div>login page</div>} />
          <Route path="/" element={<DashboardLayout />}>
            <Route index element={<div>overview content</div>} />
            <Route path="settlements" element={<div>settlements content</div>} />
            <Route path="ledger" element={<div>ledger content</div>} />
            <Route path="policy" element={<div>policy content</div>} />
          </Route>
        </Routes>
      </MemoryRouter>
    </ThemeProvider>,
  )
}

describe('DashboardLayout session gate (B-03)', () => {
  const fetchMock = installFetchMock()

  beforeEach(() => {
    // Re-stub fetch every test: afterEach unstubs globals, so the
    // describe-level installFetchMock() stub does not survive test 1.
    // (Same pattern as client.test.ts / session.test.ts.)
    vi.stubGlobal('fetch', fetchMock)
    fetchMock.mockReset()
    window.sessionStorage.clear()
    invalidateSession()
    vi.stubEnv('VITE_API_URL', GATEWAY)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  it('renders the protected route and shows the signed-in user when the session exists', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ data: SESSION_USER }))
    renderLayout()
    await screen.findByText('overview content')
    expect(screen.getByTestId('session-user')).toHaveTextContent('Ada Admin')
    // Plain role label, never the raw backend token.
    expect(screen.getByTestId('session-user').children[1]).toHaveTextContent(/^Admin$/)
    expect(screen.getByRole('button', { name: /profile — ada admin/i })).toBeInTheDocument()
    // Session probe + the rail's pause-state read (settlement-ledger shell).
    expect(fetchMock.mock.calls[0][0]).toContain('/api/v1/auth/session')
    await waitFor(() =>
      expect(
        fetchMock.mock.calls.some(([url]) => String(url).includes('/api/v1/admin/config/pause-state')),
      ).toBe(true),
    )
  })

  it('shows only the full-page loader while the session check runs — no shell', () => {
    // Session check never resolves: no header, no sidebar, no content
    // may paint first (the sidebar shrink/flash from the founder walk).
    fetchMock.mockImplementation(() => new Promise(() => {}))
    renderLayout()
    expect(screen.getByTestId('full-page-loader')).toBeInTheDocument()
    expect(screen.queryByTestId('app-header')).not.toBeInTheDocument()
    expect(screen.queryByRole('navigation', { name: 'Primary' })).not.toBeInTheDocument()
    expect(screen.queryByText('overview content')).not.toBeInTheDocument()
  })

  it('header spans full width above the sidebar, not inset to the content column', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ data: SESSION_USER }))
    renderLayout()
    await screen.findByText('overview content')
    const header = screen.getByTestId('app-header')
    expect(header.className).toContain('w-full')
    expect(header.className).toContain('sticky')
    expect(header.className).toContain('top-0')
    const sidebar = screen.getByRole('navigation', { name: 'Primary' }).closest('aside')
    expect(sidebar).not.toBeNull()
    // Header comes before the sidebar in the shell and is not inside
    // the sidebar/content row; the sidebar sticks below it (top-14).
    expect(header.contains(sidebar)).toBe(false)
    expect(
      header.compareDocumentPosition(sidebar as Node) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
    expect(sidebar?.className).toContain('top-14')
    expect(screen.queryByTestId('full-page-loader')).not.toBeInTheDocument()
  })

  it('hides screens and nav items outside the session role', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({ data: { ...SESSION_USER, roles: ['compliance'] } }),
    )
    renderLayout('/settlements')
    // Settlements is in the compliance matrix: content renders.
    await screen.findByText('settlements content')
    // Users & roles (admin only) and Ledger (admin/read-only) are not offered.
    expect(screen.queryByRole('link', { name: /users & roles/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /^ledger$/i })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: /compliance/i })).toBeInTheDocument()
  })

  it('shows the not-available state on a direct visit outside the role', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({ data: { ...SESSION_USER, roles: ['compliance'] } }),
    )
    renderLayout('/ledger')
    await screen.findByText(/not available for your role/i)
    expect(screen.queryByText('ledger content')).not.toBeInTheDocument()
  })

  it('redirects straight to the identity service when the session check 401s', async () => {
    const goSpy = vi.spyOn(loginNavigator, 'go').mockImplementation(() => {})
    fetchMock.mockResolvedValue(
      jsonResponse({ code: 'missing claims', message: 'missing claims' }, 401),
    )
    renderLayout('/settlements')
    await vi.waitFor(() =>
      expect(goSpy).toHaveBeenCalledWith(
        `${GATEWAY}/api/v1/auth/login?next=%2Fsettlements`,
      ),
    )
    expect(screen.queryByText('login page')).not.toBeInTheDocument()
    expect(screen.queryByText('overview content')).not.toBeInTheDocument()
    goSpy.mockRestore()
  })

  it('stops redirecting and shows the failure when sign-in keeps returning without a session', async () => {
    const goSpy = vi.spyOn(loginNavigator, 'go').mockImplementation(() => {})
    // Two automatic redirects already happened in this tab (login ->
    // callback -> still no session, twice). The next 401 must surface
    // an error with Retry instead of bouncing again — the live
    // /policy Loading-forever loop.
    window.sessionStorage.setItem(
      'supacore-admin-login-redirects',
      JSON.stringify({ count: 2, firstAt: Date.now() }),
    )
    fetchMock.mockResolvedValue(
      jsonResponse({ code: 'missing claims', message: 'missing claims' }, 401),
    )
    renderLayout('/policy')
    await screen.findByText(/stopped redirecting/i)
    expect(screen.getByRole('button', { name: /retry/i })).toBeInTheDocument()
    expect(goSpy).not.toHaveBeenCalled()
    goSpy.mockRestore()
  })

  it('sign out goes straight to the identity sign-in — no interstitial, no dashboard left up', async () => {
    const goSpy = vi.spyOn(loginNavigator, 'go').mockImplementation(() => {})
    const user = userEvent.setup()
    fetchMock.mockImplementation((url: string) =>
      Promise.resolve(
        String(url).includes('/api/v1/auth/logout')
          ? jsonResponse({ data: {} })
          : jsonResponse({ data: SESSION_USER }),
      ),
    )
    renderLayout()
    await screen.findByText('overview content')
    await user.click(screen.getByRole('button', { name: /profile — ada admin/i }))
    await user.click(screen.getByRole('menuitem', { name: /sign out/i }))
    await vi.waitFor(() =>
      expect(goSpy).toHaveBeenCalledWith(`${GATEWAY}/api/v1/auth/login?next=%2F`),
    )
    // The BFF logout ran, and neither the dashboard nor the console
    // /login interstitial is left on screen while navigating away.
    expect(
      fetchMock.mock.calls.some(([url]) => String(url).includes('/api/v1/auth/logout')),
    ).toBe(true)
    expect(screen.queryByText('overview content')).not.toBeInTheDocument()
    expect(screen.queryByText('login page')).not.toBeInTheDocument()
    expect(screen.getByTestId('full-page-loader')).toBeInTheDocument()
    goSpy.mockRestore()
  })

  it('shows an error state (not a blank screen) when the session check fails otherwise', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'))
    renderLayout()
    // Wait for the gateway-unreachable state (with a retry) to appear.
    await screen.findByRole('button', { name: /retry/i })
    expect(screen.queryByText('overview content')).not.toBeInTheDocument()
  })
})
