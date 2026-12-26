import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import Settings, { plainRoleName, visibleRoleNames } from './Settings'
import { ThemeProvider } from '../theme/ThemeProvider'
import {
  errorResponse,
  installFetchMock,
  jsonResponse,
  renderWithRouter,
  sessionUserWithRoles,
} from '../test-helpers'

const DEFAULTS = {
  theme: 'system',
  density: 'comfortable',
  landingSection: 'overview',
  defaultPageSize: 50,
  persisted: false,
  updatedAt: null,
}

describe('Settings — persisted preferences (Wave 5)', () => {
  let fetchMock: ReturnType<typeof vi.fn>

  beforeEach(() => {
    fetchMock = installFetchMock()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
    localStorage.removeItem('supacore-theme')
    document.documentElement.classList.remove('dark')
  })

  it('shows defaults honestly until first save, then saves with an Idempotency-Key', async () => {
    const user = userEvent.setup()
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/admin/settings') && init?.method === 'PUT') {
        return Promise.resolve(
          jsonResponse({
            data: { ...DEFAULTS, density: 'compact', persisted: true, updatedAt: '2026-12-14T15:00:00Z' },
          }),
        )
      }
      return Promise.resolve(jsonResponse({ data: DEFAULTS }))
    })
    renderWithRouter(
      <ThemeProvider>
        <Settings />
      </ThemeProvider>,
      '/settings',
    )
    await waitFor(() =>
      expect(screen.getByText(/Showing defaults — you have not saved preferences yet/)).toBeInTheDocument(),
    )
    expect(screen.getByRole('button', { name: /Density/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save settings' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Save settings' }).className).not.toMatch(/opacity-50/)
    await user.click(screen.getByRole('button', { name: /Theme/ }))
    await user.click(await screen.findByRole('option', { name: 'Dark' }))
    // Theme applies immediately and saves itself — it does not dirty
    // the form, so Save stays disabled until another setting changes.
    await waitFor(() => expect(screen.getByText(/Theme applied and saved/)).toBeInTheDocument())
    expect(screen.getByRole('button', { name: 'Save settings' })).toBeDisabled()
    const puts = fetchMock.mock.calls.filter(
      ([u, i]) => (u as string).includes('/admin/settings') && (i as RequestInit).method === 'PUT',
    )
    expect(puts).toHaveLength(1)
    expect(new Headers((puts[0][1] as RequestInit).headers).get('Idempotency-Key')).toBeTruthy()
    expect(JSON.parse((puts[0][1] as RequestInit).body as string)).toMatchObject({ theme: 'dark' })
  })

  it('surfaces the backend error when settings cannot be persisted', async () => {
    fetchMock.mockImplementation(() =>
      Promise.resolve(
        errorResponse('settings unavailable', 'Settings storage is not migrated yet (migration 000006).', 503),
      ),
    )
    renderWithRouter(
      <ThemeProvider>
        <Settings />
      </ThemeProvider>,
      '/settings',
    )
    // Profile and preferences are separate resources; both report
    // their own failure instead of one hiding the other.
    await waitFor(() => expect(screen.getAllByText(/migration 000006/).length).toBeGreaterThan(0))
    expect(screen.queryByText(/Settings saved/)).not.toBeInTheDocument()
  })

  it('backend defaults never reset a dark choice made with the header toggle', async () => {
    localStorage.setItem('supacore-theme', 'dark')
    fetchMock.mockImplementation(() =>
      Promise.resolve(jsonResponse({ data: DEFAULTS })),
    )
    renderWithRouter(
      <ThemeProvider>
        <Settings />
      </ThemeProvider>,
      '/settings',
    )
    await waitFor(() =>
      expect(screen.getByText(/Showing defaults/)).toBeInTheDocument(),
    )
    expect(document.documentElement.classList.contains('dark')).toBe(true)
    expect(localStorage.getItem('supacore-theme')).toBe('dark')
    expect(screen.getByRole('button', { name: /Theme/ })).toHaveTextContent('Dark')
  })

  it('a stale persisted account theme never resets a local dark choice (22 Dec)', async () => {
    localStorage.setItem('supacore-theme', 'dark')
    fetchMock.mockImplementation(() =>
      Promise.resolve(
        jsonResponse({ data: { ...DEFAULTS, theme: 'light', persisted: true, updatedAt: '2026-12-01T00:00:00Z' } }),
      ),
    )
    renderWithRouter(
      <ThemeProvider>
        <Settings />
      </ThemeProvider>,
      '/settings',
    )
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /Theme/ })).toHaveTextContent('Dark'),
    )
    expect(document.documentElement.classList.contains('dark')).toBe(true)
    expect(localStorage.getItem('supacore-theme')).toBe('dark')
  })
})

describe('plain role names', () => {
  it('raw role tokens become plain names', () => {
    expect(plainRoleName('ROLE_SUPER_ADMIN')).toBe('Super admin')
    expect(plainRoleName('compliance-officer')).toBe('Compliance officer')
    expect(plainRoleName('read_only')).toBe('Read-only')
    expect(plainRoleName('admin')).toBe('Admin')
    expect(plainRoleName('operator')).toBe('Operator')
  })

  it('internal identity-provider roles are hidden, never shown plain or raw', () => {
    expect(plainRoleName('offline_access')).toBe('')
    expect(plainRoleName('uma_authorization')).toBe('')
    expect(plainRoleName('default-roles-supacore-staging')).toBe('')
    expect(
      visibleRoleNames([
        'admin',
        'operator',
        'offline_access',
        'uma_authorization',
        'default-roles-supacore-staging',
        'issuer',
        'developer',
        'admin',
      ]),
    ).toEqual(['Admin', 'Operator'])
  })

  it('profile shows only plain console roles', async () => {
    const fetchMock = installFetchMock()
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse({ data: DEFAULTS })))
    renderWithRouter(
      <ThemeProvider>
        <Settings />
      </ThemeProvider>,
      '/settings',
      sessionUserWithRoles([
        'admin',
        'operator',
        'offline_access',
        'uma_authorization',
        'default-roles-supacore-staging',
      ]),
    )
    await waitFor(() => expect(screen.getByText(/Admin, Operator/)).toBeInTheDocument())
    expect(document.body.textContent).not.toMatch(/offline|uma|default[- ]roles/i)
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })
})
