import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import Oncall from './Oncall'
import { errorResponse, installFetchMock, jsonResponse, renderWithRouter } from '../test-helpers'

const PAGE = { page: 1, pageSize: 25, totalItems: 1, totalPages: 1 }

const CONTACTS = [
  {
    id: 'oc_1',
    institutionId: 'inst-1',
    severity: 'P1',
    role: 'primary',
    channel: 'sms',
    address: 'primary@example.invalid',
    displayName: 'Primary on-call',
    enabled: true,
  },
]

const POLICIES = [
  { institutionId: '', severity: 'P1', ackSeconds: 300, escalationSeconds: 600, escalationNextBusinessDay: false, source: 'default' },
  { institutionId: '', severity: 'P2', ackSeconds: 900, escalationSeconds: 1800, escalationNextBusinessDay: false, source: 'default' },
  { institutionId: '', severity: 'P3', ackSeconds: 14400, escalationNextBusinessDay: true, source: 'default' },
]

const ESCALATIONS = [
  {
    id: 'esc_1',
    alertId: 'alert_1',
    institutionId: 'inst-1',
    severity: 'P1',
    title: 'Settlement backlog',
    status: 'escalated',
    raisedAt: '2026-12-07T10:00:00Z',
    ackDeadline: '2026-12-07T10:05:00Z',
    escalationDeadline: '2026-12-07T10:10:00Z',
  },
]

describe('On-call escalation (A5 chunk 4)', () => {
  let fetchMock: ReturnType<typeof vi.fn>

  beforeEach(() => {
    fetchMock = installFetchMock()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  function mockAll() {
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/oncall/contacts') && init?.method === 'POST') {
        return Promise.resolve(jsonResponse({ data: { ...CONTACTS[0], id: 'oc_2' } }, 201))
      }
      if (url.includes('/oncall/contacts/') && init?.method === 'PATCH') {
        return Promise.resolve(jsonResponse({ data: { ...CONTACTS[0], enabled: false } }))
      }
      if (url.includes('/oncall/contacts')) {
        return Promise.resolve(jsonResponse({ data: CONTACTS, page: PAGE }))
      }
      if (url.includes('/oncall/policies/P1') && init?.method === 'PUT') {
        return Promise.resolve(
          jsonResponse({ data: { severity: 'P1', ackSeconds: 300, escalationSeconds: 600, escalationNextBusinessDay: false, source: 'global' } }),
        )
      }
      if (url.includes('/oncall/policies')) {
        return Promise.resolve(jsonResponse({ data: POLICIES }))
      }
      if (url.includes('/ack') && init?.method === 'POST') {
        return Promise.resolve(jsonResponse({ data: { ...ESCALATIONS[0], status: 'acknowledged' } }))
      }
      if (url.includes('/oncall/escalations')) {
        return Promise.resolve(jsonResponse({ data: ESCALATIONS, page: PAGE }))
      }
      return Promise.resolve(errorResponse('not found', 'no route', 404))
    })
  }

  it('lists contacts, effective D-57 policies and escalations, with the delivery-seam banner', async () => {
    const user = userEvent.setup()
    mockAll()
    renderWithRouter(<Oncall />, '/oncall')
    await waitFor(() => expect(screen.getByText('pr•••@example.invalid')).toBeInTheDocument())
    expect(screen.getByText(/Email paging is configured/)).toBeInTheDocument()
    expect(screen.getAllByText('SMS').length).toBeGreaterThan(0)
    expect(screen.getByText('SMS channel')).toBeInTheDocument()
    expect(screen.queryByText('Sms')).not.toBeInTheDocument()
    await user.click(screen.getByRole('tab', { name: 'Policies' }))
    await waitFor(() => expect(screen.getByText('next business day')).toBeInTheDocument())
    expect(screen.getByText('5m')).toBeInTheDocument()
    expect(screen.getByText('10m')).toBeInTheDocument()
    await user.click(screen.getByRole('tab', { name: 'Escalations' }))
    await waitFor(() => expect(screen.getByText(/Settlement backlog/)).toBeInTheDocument())
    expect(screen.getAllByText('Escalated').length).toBeGreaterThan(0)
  })

  it('creates a contact with an idempotency key', async () => {
    const user = userEvent.setup()
    mockAll()
    renderWithRouter(<Oncall />, '/oncall')
    await waitFor(() => expect(screen.getByText('pr•••@example.invalid')).toBeInTheDocument())
    fireEvent.change(screen.getByLabelText('Contact institution ID'), { target: { value: 'inst-1' } })
    fireEvent.change(screen.getByLabelText('Contact address'), {
      target: { value: 'secondary@example.invalid' },
    })
    await user.click(screen.getByRole('button', { name: 'Create contact' }))
    await waitFor(() => expect(screen.getByText(/Contact created/)).toBeInTheDocument())
    const calls = fetchMock.mock.calls.filter(
      ([u, i]) => (u as string).includes('/oncall/contacts') && (i as RequestInit).method === 'POST',
    )
    expect(calls).toHaveLength(1)
    expect(new Headers((calls[0][1] as RequestInit).headers).get('Idempotency-Key')).toBeTruthy()
    const body = JSON.parse((calls[0][1] as RequestInit).body as string)
    expect(body).toMatchObject({ institutionId: 'inst-1', severity: 'P1', role: 'primary', channel: 'email' })
  })

  it('disables a contact and acknowledges an escalation', async () => {
    const user = userEvent.setup()
    mockAll()
    renderWithRouter(<Oncall />, '/oncall')
    await waitFor(() => expect(screen.getByText('pr•••@example.invalid')).toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: 'Disable' }))
    await waitFor(() => {
      const calls = fetchMock.mock.calls.filter(
        ([u, i]) => (u as string).includes('/oncall/contacts/oc_1') && (i as RequestInit).method === 'PATCH',
      )
      expect(calls).toHaveLength(1)
      expect(JSON.parse((calls[0][1] as RequestInit).body as string)).toEqual({ enabled: false })
    })
    await user.click(screen.getByRole('tab', { name: 'Escalations' }))
    await waitFor(() => expect(screen.getByText(/Settlement backlog/)).toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: 'Acknowledge' }))
    await waitFor(() => expect(screen.getByText(/Escalation acknowledged/)).toBeInTheDocument())
  })

  it('saves a timer policy in seconds', async () => {
    const user = userEvent.setup()
    mockAll()
    renderWithRouter(<Oncall />, '/oncall')
    await waitFor(() => expect(screen.getByText('pr•••@example.invalid')).toBeInTheDocument())
    await user.click(screen.getByRole('tab', { name: 'Policies' }))
    await waitFor(() => expect(screen.getByText('next business day')).toBeInTheDocument())
    // No prefills: minutes are entered explicitly.
    await user.type(screen.getByLabelText('Policy ack minutes'), '5')
    await user.type(screen.getByLabelText('Policy escalation minutes'), '10')
    await user.click(screen.getByRole('button', { name: 'Save policy' }))
    await waitFor(() => expect(screen.getByText(/P1 policy saved/)).toBeInTheDocument())
    const calls = fetchMock.mock.calls.filter(
      ([u, i]) => (u as string).includes('/oncall/policies/P1') && (i as RequestInit).method === 'PUT',
    )
    expect(calls).toHaveLength(1)
    expect(JSON.parse((calls[0][1] as RequestInit).body as string)).toMatchObject({
      ackSeconds: 300,
      escalationSeconds: 600,
      escalationNextBusinessDay: false,
    })
  })

  it('renders the honest backend error when the on-call API is unavailable', async () => {
    fetchMock.mockImplementation(() =>
      Promise.resolve(errorResponse('not implemented', 'notification-service not configured', 404)),
    )
    renderWithRouter(<Oncall />, '/oncall')
    await waitFor(() => expect(screen.getAllByText('Not found').length).toBeGreaterThan(0))
  })
})
