import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { configure, screen, waitFor } from '@testing-library/react'
configure({ asyncUtilTimeout: 10000 })
import userEvent from '@testing-library/user-event'
import Users from './Users'
import { errorResponse, installFetchMock, jsonResponse, renderWithRouter } from '../test-helpers'

const PAGE = { page: 1, pageSize: 25, totalItems: 2, totalPages: 1 }
const USERS = [
  { subject: 'u_alice', name: 'Alice Ops', roles: ['admin', 'ops', 'offline_access', 'uma_authorization', 'default-roles-supacore-staging'], mfa: true, lastLogin: '2026-12-04T07:00:00Z', lastSeenAt: '2026-12-04T08:00:00Z', liveSessions: 2 },
  { subject: 'u_bob', name: 'Bob Treasury', roles: ['treasury'], mfa: false, lastLogin: '2026-12-03T10:00:00Z', lastSeenAt: '2026-12-03T11:00:00Z', liveSessions: 1 },
]
const SESSIONS = [
  { sessionId: 'sess_1', subject: 'ops_alice', roles: ['admin', 'ops'], mfa: true, createdAt: '2026-12-04T07:00:00Z', lastSeenAt: '2026-12-04T08:00:00Z', expiresAt: '2026-12-04T15:00:00Z' },
]

describe('Users & roles (Wave B)', () => {
  let fetchMock: ReturnType<typeof vi.fn>
  beforeEach(() => { fetchMock = installFetchMock() })
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

  function mockUsers() {
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/rbac/matrix')) return Promise.resolve(jsonResponse({ data: { roles: ['admin'], actions: [{ action: 'settlement.retry', roles: { admin: true } }] } }))
      if (url.includes('/roles') && init?.method === 'POST') return Promise.resolve(jsonResponse({ data: { approvalId: 'ap_role_1', action: 'role-change', targetType: 'user', targetId: 'u_alice', makerId: 'super_carol', status: 'PENDING', reason: 'Promote.', createdAt: '2026-12-04T08:00:00Z', expiresAt: '2026-12-05T08:00:00Z', requiredSignoffs: 1, decisions: [] } }, 202))
      if (url.includes('/revoke') && init?.method === 'POST') return Promise.resolve(jsonResponse({ data: {} }))
      if (url.includes('/sessions')) return Promise.resolve(jsonResponse({ data: SESSIONS, page: PAGE }))
      return Promise.resolve(jsonResponse({ data: USERS, page: PAGE }))
    })
  }

  it('lists people by name, searches reactively, shows the role matrix', async () => {
    mockUsers()
    const user = userEvent.setup()
    renderWithRouter(<Users />, '/users')
    await waitFor(() => expect(screen.getByText('Alice Ops')).toBeInTheDocument())
    expect(screen.getByText('Bob Treasury')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByText('Who can do what')).toBeInTheDocument())
    expect(screen.queryByText(/Planned/)).not.toBeInTheDocument()
    await user.type(screen.getByLabelText('Search people'), 'u_bob')
    await waitFor(() => expect(screen.queryByText('Alice Ops')).not.toBeInTheDocument())
    expect(screen.getByText('Bob Treasury')).toBeInTheDocument()
  })

  it('role change files via the form modal with the person picked by name', async () => {
    mockUsers()
    const user = userEvent.setup()
    renderWithRouter(<Users />, '/users')
    await waitFor(() => expect(screen.getByText('Alice Ops')).toBeInTheDocument())
    await user.click(screen.getAllByRole('button', { name: 'Change role' })[1])
    await screen.findByRole('dialog', { name: 'Change role' })
    await user.click(screen.getByLabelText('New role'))
    await user.click(await screen.findByRole('option', { name: 'Settlement Operator' }))
    await user.type(screen.getByLabelText('Reason'), 'Promote to ops.')
    await user.click(screen.getByRole('button', { name: 'Request role change' }))
    await waitFor(() => expect(screen.getByText(/Role-change request created \(approval ap_role_1\)/)).toBeInTheDocument())
    const roleCalls = fetchMock.mock.calls.filter(([u, i]) => (u as string).includes('/roles') && (i as RequestInit).method === 'POST')
    expect(roleCalls).toHaveLength(1)
    expect((roleCalls[0][0] as string)).toContain('/users/u_alice/roles')
    expect(new Headers((roleCalls[0][1] as RequestInit).headers).get('Idempotency-Key')).toBeTruthy()
  })

  it('sessions load inline and revoke takes effect on the next call', async () => {
    mockUsers()
    const user = userEvent.setup()
    renderWithRouter(<Users />, '/users')
    await waitFor(() => expect(screen.getByText('Alice Ops')).toBeInTheDocument())
    await user.click(screen.getAllByRole('button', { name: 'View sessions' })[0])
    await waitFor(() => expect(screen.getByText('sess_1')).toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: 'Revoke' }))
    await waitFor(() => expect(screen.getByText(/Session sess_1 revoked/)).toBeInTheDocument())
  })

  it('shows the 403 state', async () => {
    fetchMock.mockResolvedValue(errorResponse('insufficient role', 'no', 403))
    renderWithRouter(<Users />, '/users')
    await waitFor(() => expect(screen.getByText('Access denied')).toBeInTheDocument())
  })
})
