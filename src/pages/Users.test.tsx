import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import Users from './Users'
import {
  errorResponse,
  installFetchMock,
  jsonResponse,
  renderWithRouter,
} from '../test-helpers'

const PAGE = { page: 1, pageSize: 25, totalItems: 2, totalPages: 1 }

const USERS = [
  {
    id: 'u_alice',
    subject: 'ops_alice',
    roles: ['admin', 'ops'],
    mfa: true,
    lastLoginAt: '2026-12-04T07:00:00Z',
    lastSeenAt: '2026-12-04T08:00:00Z',
    liveSessionCount: 2,
  },
  {
    id: 'u_bob',
    subject: 'treasury_bob',
    roles: ['treasury'],
    mfa: false,
    lastLoginAt: '2026-12-03T10:00:00Z',
    lastSeenAt: '2026-12-03T11:00:00Z',
    liveSessionCount: 1,
  },
]

const SESSIONS = [
  {
    sessionId: 'sess_1',
    subject: 'ops_alice',
    roles: ['admin', 'ops'],
    mfa: true,
    createdAt: '2026-12-04T07:00:00Z',
    lastSeenAt: '2026-12-04T08:00:00Z',
    expiresAt: '2026-12-04T15:00:00Z',
  },
]

describe('Users & RBAC (A17, E80–E83, E87)', () => {
  let fetchMock: ReturnType<typeof vi.fn>

  beforeEach(() => {
    fetchMock = installFetchMock()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  function mockUsersAndMatrix(matrixStatus = 404) {
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/rbac/matrix')) {
        return Promise.resolve(errorResponse('not found', 'not implemented', matrixStatus))
      }
      return Promise.resolve(jsonResponse({ data: USERS, page: PAGE }))
    })
  }

  it('lists users from live sessions with roles, MFA and last login', async () => {
    mockUsersAndMatrix()
    renderWithRouter(<Users />, '/users')
    await waitFor(() => expect(screen.getByText('ops_alice')).toBeInTheDocument())
    expect(screen.getByText('treasury_bob')).toBeInTheDocument()
    expect(screen.getByText('admin')).toBeInTheDocument()
    expect(screen.getByText(/Last updated:/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeInTheDocument()
  })

  it('shows the honest unavailable state for the missing RBAC matrix (E87)', async () => {
    const user = userEvent.setup()
    mockUsersAndMatrix()
    renderWithRouter(<Users />, '/users')
    await waitFor(() => expect(screen.getByText('ops_alice')).toBeInTheDocument())
    await user.click(screen.getByRole('tab', { name: 'Matrix' }))
    await waitFor(() => expect(screen.getByText('Who can do what')).toBeInTheDocument())
    await waitFor(() =>
      expect(screen.getByText(/not available from the backend yet/)).toBeInTheDocument(),
    )
  })

  it('shows the 403 state for a non-admin role', async () => {
    fetchMock.mockResolvedValue(errorResponse('insufficient role', 'Admin Console requires the admin role', 403))
    renderWithRouter(<Users />, '/users')
    await waitFor(() => expect(screen.getByText('Access denied')).toBeInTheDocument())
  })

  it('role change creates a pending approval (E81, 202) and names the session revocation', async () => {
    const user = userEvent.setup()
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/rbac/matrix')) {
        return Promise.resolve(errorResponse('not found', 'not implemented', 404))
      }
      if (url.includes('/roles') && init?.method === 'POST') {
        return Promise.resolve(
          jsonResponse(
            {
              data: {
                approvalId: 'ap_role_1',
                action: 'role-change',
                targetType: 'user',
                targetId: 'u_alice',
                makerId: 'super_carol',
                status: 'PENDING',
                reason: 'Promote to ops.',
                createdAt: '2026-12-04T08:00:00Z',
                expiresAt: '2026-12-05T08:00:00Z',
                requiredSignoffs: 1,
                decisions: [],
              },
            },
            202,
          ),
        )
      }
      return Promise.resolve(jsonResponse({ data: USERS, page: PAGE }))
    })
    renderWithRouter(<Users />, '/users')
    await waitFor(() => expect(screen.getByText('ops_alice')).toBeInTheDocument())
    // Name-first picker: choose the person by name, never by typing an ID.
    await user.click(screen.getByLabelText('User ID'))
    await user.click(await screen.findByRole('option', { name: 'ops_alice' }))
    await user.click(screen.getByLabelText('New role'))
    await user.click(await screen.findByRole('option', { name: 'Settlement Operator' }))
    fireEvent.change(screen.getByLabelText('Role change reason'), { target: { value: 'Promote to ops.' } })
    await user.click(screen.getByRole('button', { name: 'Request role change' }))
    await waitFor(() =>
      expect(screen.getByText(/Role-change request created \(approval ap_role_1\)/)).toBeInTheDocument(),
    )
    // The result names the session revocation — but the same sentence also
    // appears in the role-change card's alert prose, so scope the check to
    // the result element itself instead of a page-wide getByText.
    const result = screen.getByText(/Role-change request created \(approval ap_role_1\)/)
    expect(result.textContent).toMatch(/all of the subject's live sessions are revoked/)
    const roleCalls = fetchMock.mock.calls.filter(([u, i]) => (u as string).includes('/roles') && (i as RequestInit).method === 'POST')
    expect(roleCalls).toHaveLength(1)
    expect(new Headers((roleCalls[0][1] as RequestInit).headers).get('Idempotency-Key')).toBeTruthy()
  })

  it('sessions load for a user and revoke takes effect on the next call', async () => {
    const user = userEvent.setup()
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/rbac/matrix')) {
        return Promise.resolve(errorResponse('not found', 'not implemented', 404))
      }
      if (url.includes('/revoke') && init?.method === 'POST') {
        return Promise.resolve(jsonResponse({ data: {} }))
      }
      if (url.includes('/sessions')) {
        return Promise.resolve(jsonResponse({ data: SESSIONS, page: PAGE }))
      }
      return Promise.resolve(jsonResponse({ data: USERS, page: PAGE }))
    })
    renderWithRouter(<Users />, '/users')
    await waitFor(() => expect(screen.getByText('ops_alice')).toBeInTheDocument())
    await user.click(screen.getAllByRole('button', { name: 'View sessions' })[0])
    await waitFor(() => expect(screen.getByText('sess_1')).toBeInTheDocument())
    expect(screen.getByText(/Newest last-seen first/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Revoke' }))
    await waitFor(() =>
      expect(screen.getByText(/Session sess_1 revoked/)).toBeInTheDocument(),
    )
    expect(screen.getByText(/fails on its next gateway call/)).toBeInTheDocument()
  })
})
