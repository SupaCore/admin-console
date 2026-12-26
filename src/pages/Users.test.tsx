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
      if (url.includes('/users/invite') && init?.method === 'POST') return Promise.resolve(jsonResponse({ data: { approvalId: 'ap_inv_1', action: 'user.invite', targetType: 'user', targetId: 'new@example.com', makerId: 'super_carol', status: 'PENDING', reason: 'join', createdAt: '2026-12-19T00:00:00Z', expiresAt: '2026-12-20T00:00:00Z', requiredSignoffs: ['admin'], decisions: [] } }, 202))
      if (url.includes('/disable') && init?.method === 'POST') return Promise.resolve(jsonResponse({ data: { approvalId: 'ap_dis_1', action: 'user.disable', targetType: 'user', targetId: 'u_alice', makerId: 'super_carol', status: 'PENDING', reason: 'left', createdAt: '2026-12-19T00:00:00Z', expiresAt: '2026-12-20T00:00:00Z', requiredSignoffs: ['admin'], decisions: [] } }, 202))
      if (url.includes('/mfa-reset') && init?.method === 'POST') return Promise.resolve(jsonResponse({ data: { approvalId: 'ap_mfa_1', action: 'user.mfa-reset', targetType: 'user', targetId: 'u_bob', makerId: 'super_carol', status: 'PENDING', reason: 'lost phone', createdAt: '2026-12-19T00:00:00Z', expiresAt: '2026-12-20T00:00:00Z', requiredSignoffs: ['admin'], decisions: [] } }, 202))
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
    // Count and noun keep their space ("2 people", never "2people"):
    // JSX trims the leading space of a text chunk that ends in a
    // newline before the next expression.
    expect(screen.getByText(/2 people/)).toBeInTheDocument()
    expect(screen.queryByText(/2people/)).not.toBeInTheDocument()
    await waitFor(() => expect(screen.getByText('Who can do what')).toBeInTheDocument())
    expect(screen.queryByText(/Planned/)).not.toBeInTheDocument()
    // Narrow-width overlap (slice C): Actions pins from sm up
    // only, header and cell together; below sm neither pins
    // over Sessions/Last-seen, and the row menu opens in
    // flow instead of overlaying neighbouring columns.
    const actionsHeader = screen.getByRole('columnheader', { name: 'Actions' })
    expect(actionsHeader.className).toContain('sm:sticky')
    expect(actionsHeader.className).toContain('sm:right-0')
    expect(actionsHeader.className).not.toMatch(/(^|\s)sticky(\s|$)/)
    const actionsCell = screen.getByLabelText('Actions for Alice Ops').closest('td') as HTMLElement
    expect(actionsCell.className).toContain('sm:sticky')
    expect(actionsCell.className).toContain('sm:right-0')
    expect(actionsCell.className).not.toMatch(/(^|\s)sticky(\s|$)/)
    const menu = screen.getAllByRole('button', { name: 'View sessions' })[0].closest('span') as HTMLElement
    expect(menu.className).toContain('max-sm:static')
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

  it('invite files dual control with read-only only', async () => {
    mockUsers()
    const user = userEvent.setup()
    renderWithRouter(<Users />, '/users')
    await waitFor(() => expect(screen.getByText('Alice Ops')).toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: 'Invite user' }))
    await screen.findByRole('dialog', { name: 'Invite user' })
    await user.type(screen.getByLabelText('Email'), 'new@example.com')
    await user.type(screen.getByLabelText('Invite reason'), 'joining ops')
    await user.click(screen.getByRole('button', { name: 'Request invite' }))
    await waitFor(() => expect(screen.getByText(/Invite request created for new@example.com \(approval ap_inv_1\)/)).toBeInTheDocument())
    const call = fetchMock.mock.calls.find(([u]) => (u as string).includes('/users/invite'))
    expect(JSON.parse(String((call?.[1] as RequestInit).body))).toEqual({ email: 'new@example.com', roles: ['read-only'], reason: 'joining ops' })
    expect(new Headers((call?.[1] as RequestInit).headers).get('Idempotency-Key')).toBeTruthy()
  })

  it('disable and MFA reset file from the row, naming the person', async () => {
    mockUsers()
    const user = userEvent.setup()
    renderWithRouter(<Users />, '/users')
    await waitFor(() => expect(screen.getByText('Alice Ops')).toBeInTheDocument())
    await user.click(screen.getAllByRole('button', { name: 'Disable' })[0])
    await screen.findByRole('dialog', { name: 'Disable account' })
    await user.type(screen.getByLabelText('Disable reason'), 'left the company')
    await user.click(screen.getByRole('button', { name: 'Request disable' }))
    await waitFor(() => expect(screen.getByText(/Disable request created for Alice Ops \(approval ap_dis_1\)/)).toBeInTheDocument())
    const disableCall = fetchMock.mock.calls.find(([u]) => (u as string).includes('/disable'))
    expect(disableCall?.[0]).toContain('/users/u_alice/disable')

    // Bob has MFA off, so his Reset MFA is disabled with a reason;
    // Alice (MFA on) can be reset.
    expect(screen.getAllByRole('button', { name: 'Reset MFA' })[2]).toBeDisabled()
    expect(screen.getByText(/MFA is off — there is nothing to reset/)).toBeInTheDocument()
    await user.click(screen.getAllByRole('button', { name: 'Reset MFA' })[1])
    await screen.findByRole('dialog', { name: 'Reset MFA' })
    await user.type(screen.getByLabelText('MFA reset reason'), 'lost phone')
    await user.click(screen.getByRole('button', { name: 'Request MFA reset' }))
    await waitFor(() => expect(screen.getByText(/MFA reset request created for Alice Ops \(approval ap_mfa_1\)/)).toBeInTheDocument())
    const mfaCall = fetchMock.mock.calls.find(([u]) => (u as string).includes('/mfa-reset'))
    expect(mfaCall?.[0]).toContain('/users/u_alice/mfa-reset')
  })

  it('unconfigured Keycloak 503 is shown as-is, no fake filing', async () => {
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/users/invite') && init?.method === 'POST')
        return Promise.resolve(errorResponse('keycloak admin not configured', 'user lifecycle actions need a Keycloak Admin service account; KEYCLOAK_ADMIN_URL is not configured on this gateway — no approval was filed and nothing was changed in Keycloak', 503))
      if (url.includes('/rbac/matrix')) return Promise.resolve(jsonResponse({ data: { roles: [], actions: [] } }))
      return Promise.resolve(jsonResponse({ data: USERS, page: PAGE }))
    })
    const user = userEvent.setup()
    renderWithRouter(<Users />, '/users')
    await waitFor(() => expect(screen.getByText('Alice Ops')).toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: 'Invite user' }))
    await screen.findByRole('dialog', { name: 'Invite user' })
    await user.type(screen.getByLabelText('Email'), 'new@example.com')
    await user.type(screen.getByLabelText('Invite reason'), 'joining')
    await user.click(screen.getByRole('button', { name: 'Request invite' }))
    await waitFor(() => expect(screen.getByText(/KEYCLOAK_ADMIN_URL is not configured/)).toBeInTheDocument())
    expect(screen.getByText(/no approval was filed/)).toBeInTheDocument()
  })

  it('no raw UUID under each user and no all-accounts/all-pages scope text', async () => {
    const uuidUsers = [
      { id: '3ebc7f73-1234-4abc-9def-0123456789ab', subject: '3ebc7f73-1234-4abc-9def-0123456789ab', name: 'Alice Ops', email: 'alice@example.com', roles: ['admin', 'offline_access'], mfa: true, liveSessions: 1 },
      { id: '9f8e7d6c-1234-4abc-9def-0123456789ab', subject: '9f8e7d6c-1234-4abc-9def-0123456789ab', name: 'Bob Treasury', email: 'bob@example.com', roles: ['treasury'], mfa: false, liveSessions: 0 },
    ]
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/rbac/matrix')) return Promise.resolve(jsonResponse({ data: { roles: [], actions: [] } }))
      return Promise.resolve(jsonResponse({ data: uuidUsers, page: PAGE }))
    })
    renderWithRouter(<Users />, '/users')
    await waitFor(() => expect(screen.getByText('Alice Ops')).toBeInTheDocument())
    expect(screen.getByText('alice@example.com')).toBeInTheDocument()
    expect(screen.queryByText(/3ebc7f73|9f8e7d6c/)).not.toBeInTheDocument()
    expect(screen.queryByText(/offline_access/)).not.toBeInTheDocument()
    expect(screen.queryByText(/all accounts|all pages/i)).not.toBeInTheDocument()
  })

  it('shows the 403 state', async () => {
    fetchMock.mockResolvedValue(errorResponse('insufficient role', 'no', 403))
    renderWithRouter(<Users />, '/users')
    await waitFor(() => expect(screen.getByText('Access denied')).toBeInTheDocument())
  })
})
