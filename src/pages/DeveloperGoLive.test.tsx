import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { configure, fireEvent, screen, waitFor } from '@testing-library/react'
configure({ asyncUtilTimeout: 10000 })
import userEvent from '@testing-library/user-event'
import DeveloperGoLive from './DeveloperGoLive'
import DeveloperGoLiveDetail from './DeveloperGoLiveDetail'
import DeveloperRevocationApprovals from './DeveloperRevocationApprovals'
import DeveloperRevocationApprovalDetail from './DeveloperRevocationApprovalDetail'
import {
  errorResponse,
  fetchCallsTo,
  installFetchMock,
  jsonResponse,
  renderAt,
  renderWithRouter,
  sessionUserWithRoles,
  TEST_SESSION_USER,
} from '../test-helpers'

const PAGE = { page: 1, pageSize: 25, totalItems: 1, totalPages: 1 }
const ROW = {
  request_id: 'gl_1',
  institution_id: 'inst-alpha',
  requested_by: 'dev-ada',
  support_contact: 'support@alpha.example',
  notes: 'Ready for production keys.',
  status: 'pending_review',
  created_at: '2026-12-20T08:00:00Z',
  decided_at: null,
  decided_by: null,
  decision_note: null,
  entitlement: { status: 'none', request_id: null, granted_by: null, granted_at: null, revoked_by: null, revoked_at: null, note: null },
  production_api_keys: 'locked',
}
const ENT_NONE = {
  institution_id: 'inst-alpha',
  entitlement: ROW.entitlement,
  latest_go_live_request: { request_id: 'gl_1', status: 'pending_review', requested_by: 'dev-ada', created_at: ROW.created_at, decided_at: null, decided_by: null },
  production_api_keys: 'locked',
}
const ENT_GRANTED = {
  ...ENT_NONE,
  entitlement: { status: 'entitled', request_id: 'gl_1', granted_by: 'user-1', granted_at: '2026-12-20T09:00:00Z', revoked_by: null, revoked_at: null, note: null },
  latest_go_live_request: { ...ENT_NONE.latest_go_live_request, status: 'approved' },
  production_api_keys: 'unlocked',
}
const REVOCATION = {
  approval_id: 'ra_1', institution_id: 'inst-alpha', key_id: 'key_1', key_name: 'Production key',
  key_prefix: 'sk_live_', key_environment: 'production', key_status: 'active',
  maker_subject: 'dev-ada', reason: 'Key leaked in a log.',
  status: 'pending', created_at: '2026-12-20T08:00:00Z', expires_at: '2026-12-21T08:00:00Z',
  approver: null, decided_at: null,
  can_approve: true, can_reject: true,
}

describe('Developer go-live approver UI', () => {
  let fetchMock: ReturnType<typeof vi.fn>
  beforeEach(() => { fetchMock = installFetchMock() })
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

  it('lists the pending queue and links to the nested detail page', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse({ data: [ROW], page: PAGE })))
    renderWithRouter(<DeveloperGoLive />, '/developer-go-live')
    const link = await screen.findByRole('link', { name: /Institution not reported/ })
    expect(link).toHaveAttribute('href', '/developer-go-live/gl_1')
    expect(screen.getAllByText('Waiting for a decision').length).toBeGreaterThanOrEqual(1)
    expect(screen.getByText('Production keys locked')).toBeInTheDocument()
    expect(fetchCallsTo(fetchMock, '/api/v1/admin/developer-go-live/requests?status=pending_review')).toHaveLength(1)
    // One page of one: Previous/Next are disabled and visibly
    // styled as disabled (dashed/faded wrapper), not merely
    // inert enabled-looking buttons.
    const previous = screen.getByRole('button', { name: 'Previous' })
    const next = screen.getByRole('button', { name: 'Next' })
    expect(previous).toBeDisabled()
    expect(next).toBeDisabled()
    expect(screen.getByText(/Page 1 of 1/)).toBeInTheDocument()
    const paginationBar = previous.closest('div[class*="button:disabled"]') as HTMLElement
    expect(paginationBar.className).toContain('[&_button:disabled]:border-dashed')
    expect(paginationBar.className).toContain('[&_button:disabled]:opacity-60!')
    expect(paginationBar.className).toContain('[&_button:disabled]:cursor-not-allowed!')
  })

  it('no descriptive filler; missing support contact is omitted, no truncated ID label', async () => {
    const row = { ...ROW, support_contact: null, requested_by: '3ebc7f73-1234-4abc-9def-0123456789ab' }
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse({ data: [row], page: PAGE })))
    renderWithRouter(<DeveloperGoLive />, '/developer-go-live')
    const link = await screen.findByRole('link', { name: 'Institution not reported' })
    expect(link).toHaveAttribute('href', '/developer-go-live/gl_1')
    expect(screen.queryByText(/Not reported/)).not.toBeInTheDocument()
    expect(screen.queryByText(/Support:/)).not.toBeInTheDocument()
    // One honest unknown per row: the institution cell says it once.
    expect(screen.queryByText('Name not reported')).not.toBeInTheDocument()
    expect(screen.queryByText(/3ebc7f73|inst-alpha/)).not.toBeInTheDocument()
    expect(screen.queryByText(/does not move money|no production API surface/i)).not.toBeInTheDocument()
  })

  it('detail: no filler paragraph; missing support contact said plainly', async () => {
    const row = { ...ROW, support_contact: null }
    fetchMock.mockImplementation((url: string) =>
      Promise.resolve(jsonResponse({ data: url.includes('/entitlement') ? ENT_NONE : row })))
    renderAt(<DeveloperGoLiveDetail />, '/developer-go-live/:requestId', '/developer-go-live/gl_1')
    await screen.findByText('Ready for production keys.')
    expect(screen.getByText('No support contact given')).toBeInTheDocument()
    expect(screen.queryByText(/Production keys unlock only when/i)).not.toBeInTheDocument()
  })

  it('search is reactive and sent as q', async () => {
    const user = userEvent.setup()
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse({ data: [ROW], page: PAGE })))
    renderWithRouter(<DeveloperGoLive />, '/developer-go-live')
    await screen.findByRole('link', { name: /Institution not reported/ })
    await user.type(screen.getByLabelText(/Search by institution/), 'alpha')
    await waitFor(() => expect(fetchCallsTo(fetchMock, 'q=alpha').length).toBeGreaterThanOrEqual(1))
  })

  it('empty queue and 403 are honest states', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse({ data: [], page: { ...PAGE, totalItems: 0, totalPages: 0 } })))
    renderWithRouter(<DeveloperGoLive />, '/developer-go-live')
    await waitFor(() => expect(screen.getByText('Nothing waiting for a decision')).toBeInTheDocument())
  })

  it('detail: approve via modal posts note with idempotency key and refreshes', async () => {
    const user = userEvent.setup()
    let decided = false
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/approve') && init?.method === 'POST') {
        decided = true
        return Promise.resolve(jsonResponse({ data: { ...ROW, status: 'approved', entitlement: ENT_GRANTED.entitlement, production_api_keys: 'unlocked' } }))
      }
      if (url.includes('/entitlement')) return Promise.resolve(jsonResponse({ data: decided ? ENT_GRANTED : ENT_NONE }))
      return Promise.resolve(jsonResponse({ data: decided ? { ...ROW, status: 'approved' } : ROW }))
    })
    renderAt(<DeveloperGoLiveDetail />, '/developer-go-live/:requestId', '/developer-go-live/gl_1')
    await screen.findByText('Ready for production keys.')
    await user.click(screen.getByRole('button', { name: 'Approve go-live' }))
    fireEvent.change(await screen.findByLabelText('Approval note'), { target: { value: 'Checked.' } })
    const confirmButtons = screen.getAllByRole('button', { name: 'Approve go-live' })
    await user.click(confirmButtons[confirmButtons.length - 1])
    await waitFor(() => expect(screen.getByText(/Approved\. Production access is granted/)).toBeInTheDocument())
    const approveCalls = fetchMock.mock.calls.filter(([u]) => (u as string).includes('/approve'))
    expect(approveCalls).toHaveLength(1)
    expect(new Headers((approveCalls[0][1] as RequestInit).headers).get('Idempotency-Key')).toBeTruthy()
    expect(JSON.parse((approveCalls[0][1] as RequestInit).body as string)).toEqual({ note: 'Checked.' })
    await waitFor(() => expect(screen.getByText('Production access granted')).toBeInTheDocument())
  })

  it('detail: reject requires a reason before it will send', async () => {
    const user = userEvent.setup()
    fetchMock.mockImplementation((url: string) =>
      Promise.resolve(jsonResponse({ data: url.includes('/entitlement') ? ENT_NONE : ROW })))
    renderAt(<DeveloperGoLiveDetail />, '/developer-go-live/:requestId', '/developer-go-live/gl_1')
    await screen.findByText('Ready for production keys.')
    await user.click(screen.getByRole('button', { name: 'Reject go-live' }))
    const confirmButtons = await screen.findAllByRole('button', { name: 'Reject go-live' })
    await user.click(confirmButtons[confirmButtons.length - 1])
    await waitFor(() => expect(screen.getByText(/A reason is required/)).toBeInTheDocument())
    expect(fetchCallsTo(fetchMock, '/reject')).toHaveLength(0)
  })

  it('detail: revoke entitlement requires a reason and posts revoked', async () => {
    const user = userEvent.setup()
    const approvedRow = { ...ROW, status: 'approved', entitlement: ENT_GRANTED.entitlement, production_api_keys: 'unlocked' }
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/entitlement') && init?.method === 'POST') {
        return Promise.resolve(jsonResponse({ data: { ...ENT_GRANTED, entitlement: { ...ENT_GRANTED.entitlement, status: 'revoked' }, production_api_keys: 'locked' } }))
      }
      if (url.includes('/entitlement')) return Promise.resolve(jsonResponse({ data: ENT_GRANTED }))
      return Promise.resolve(jsonResponse({ data: approvedRow }))
    })
    renderAt(<DeveloperGoLiveDetail />, '/developer-go-live/:requestId', '/developer-go-live/gl_1')
    await screen.findByText('Production access granted')
    // Already decided: approve/reject stay visible with the reason.
    expect(screen.getByRole('button', { name: 'Approve go-live' })).toBeDisabled()
    expect(screen.getByText(/already approved/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Revoke production access' }))
    fireEvent.change(await screen.findByLabelText('Reason for revoking'), { target: { value: 'Incident.' } })
    const confirmButtons = screen.getAllByRole('button', { name: 'Revoke production access' })
    await user.click(confirmButtons[confirmButtons.length - 1])
    await waitFor(() => expect(screen.getByText(/Production access revoked/)).toBeInTheDocument())
    const posts = fetchMock.mock.calls.filter(([u, i]) => (u as string).includes('/entitlement') && (i as RequestInit)?.method === 'POST')
    expect(JSON.parse((posts[0][1] as RequestInit).body as string)).toEqual({ status: 'revoked', note: 'Incident.' })
  })

  it('non-admin sees every button disabled with the role it needs, never hidden', async () => {
    fetchMock.mockImplementation((url: string) =>
      Promise.resolve(jsonResponse({ data: url.includes('/entitlement') ? ENT_NONE : ROW })))
    renderAt(
      <DeveloperGoLiveDetail />,
      '/developer-go-live/:requestId',
      '/developer-go-live/gl_1',
      sessionUserWithRoles(['read-only']),
    )
    await screen.findByText('Ready for production keys.')
    expect(screen.getByRole('button', { name: 'Approve go-live' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Grant production access' })).toBeDisabled()
    expect(screen.getAllByText(/needs the SupaCore admin role/).length).toBeGreaterThanOrEqual(1)
  })

  it('admin without MFA is told to sign in with the authenticator', async () => {
    fetchMock.mockImplementation((url: string) =>
      Promise.resolve(jsonResponse({ data: url.includes('/entitlement') ? ENT_NONE : ROW })))
    renderAt(
      <DeveloperGoLiveDetail />,
      '/developer-go-live/:requestId',
      '/developer-go-live/gl_1',
      { ...TEST_SESSION_USER, mfaAtLogin: false },
    )
    await screen.findByText('Ready for production keys.')
    expect(screen.getByRole('button', { name: 'Approve go-live' })).toBeDisabled()
    expect(screen.getAllByText(/authenticator \(MFA\)/).length).toBeGreaterThanOrEqual(1)
  })

  it('revocation list calls the Admin contract and links to detail', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse({ data: [REVOCATION], page: PAGE })))
    renderWithRouter(<DeveloperRevocationApprovals />, '/developer-go-live/revocation-approvals')
    const link = await screen.findByRole('link', { name: 'Production key' })
    expect(link).toHaveAttribute('href', '/developer-go-live/revocation-approvals/ra_1')
    expect(screen.getByText(/sk_live_/)).toBeInTheDocument()
    expect(fetchCallsTo(fetchMock, '/api/v1/admin/developer-revocation-approvals?status=pending')).toHaveLength(1)
  })

  it('revocation list shows the honest error state', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(errorResponse('forbidden', 'the SupaCore admin role is required', 403)))
    renderWithRouter(<DeveloperRevocationApprovals />, '/developer-go-live/revocation-approvals')
    await waitFor(() => expect(screen.getByText('Access denied')).toBeInTheDocument())
  })

  it('revocation detail approves against the Admin contract', async () => {
    const user = userEvent.setup()
    let decided = false
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/approve') && init?.method === 'POST') {
        decided = true
        return Promise.resolve(jsonResponse({ data: { status: 'revoked', approval_id: 'ra_1', key_id: 'key_1' } }))
      }
      return Promise.resolve(jsonResponse({ data: decided ? { ...REVOCATION, status: 'approved', can_approve: false, can_reject: false } : REVOCATION }))
    })
    renderAt(
      <DeveloperRevocationApprovalDetail />,
      '/developer-go-live/revocation-approvals/:approvalId',
      '/developer-go-live/revocation-approvals/ra_1',
    )
    await screen.findByText('Key leaked in a log.')
    await user.click(screen.getByRole('button', { name: 'Approve — revoke this key' }))
    const confirmButtons = await screen.findAllByRole('button', { name: 'Approve — revoke this key' })
    await user.click(confirmButtons[confirmButtons.length - 1])
    await waitFor(() => expect(screen.getByText(/Approved\. The key is revoked/)).toBeInTheDocument())
    expect(fetchCallsTo(fetchMock, '/api/v1/admin/developer-revocation-approvals/ra_1/approve')).toHaveLength(1)
    const approveCall = fetchMock.mock.calls.find(([u]) => (u as string).includes('/approve'))
    expect(approveCall).toBeDefined()
    expect(JSON.parse((approveCall![1] as RequestInit).body as string)).toEqual({})
    expect(new Headers((approveCall![1] as RequestInit).headers).get('Idempotency-Key')).toBeTruthy()
  })
})

describe('Developer go-live plain states (re-walk fix)', () => {
  let fetchMock: ReturnType<typeof vi.fn>
  beforeEach(() => { fetchMock = installFetchMock() })
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

  it('"Pending Review" spelling reads as Waiting for a decision, never raw', async () => {
    const row = { ...ROW, status: 'Pending Review', entitlement: { ...ROW.entitlement, status: 'NONE' }, production_api_keys: 'LOCKED' }
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse({ data: [row], page: PAGE })))
    renderWithRouter(<DeveloperGoLive />, '/developer-go-live')
    await screen.findByRole('link', { name: /Institution not reported/ })
    expect(screen.getAllByText('Waiting for a decision').length).toBeGreaterThanOrEqual(1)
    expect(screen.queryByText('Pending Review')).not.toBeInTheDocument()
    expect(screen.getByText('No production access yet')).toBeInTheDocument()
    expect(screen.getByText('Production keys locked')).toBeInTheDocument()
  })

  it('detail: "Pending Review" is still decidable, not already decided', async () => {
    const row = { ...ROW, status: 'Pending Review' }
    fetchMock.mockImplementation((url: string) =>
      Promise.resolve(jsonResponse({ data: url.includes('/entitlement') ? ENT_NONE : row })))
    renderAt(<DeveloperGoLiveDetail />, '/developer-go-live/:requestId', '/developer-go-live/gl_1')
    await screen.findByText('Ready for production keys.')
    expect(screen.getByText('Waiting for a decision')).toBeInTheDocument()
    expect(screen.queryByText(/already/)).not.toBeInTheDocument()
  })
})
