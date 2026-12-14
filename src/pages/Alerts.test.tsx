import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import Alerts from './Alerts'
import {
  errorResponse,
  installFetchMock,
  jsonResponse,
  renderWithRouter,
} from '../test-helpers'

const PAGE = { page: 1, pageSize: 25, totalItems: 1, totalPages: 1 }

const ALERTS = [
  {
    id: 'al_1',
    severity: 'Critical',
    status: 'open',
    source: 'settlement-engine',
    title: 'Settlement st_9 failed at Rail dispatch.',
    message: 'Rail dispatch failed.',
    settlementId: 'st_9',
    ledgerJournalId: null,
    reconciliationId: null,
    createdAt: '2026-12-04T08:00:00Z',
  },
]

const INCIDENTS = [
  {
    id: 'inc_1',
    title: 'Settlement st_9 failed at Rail dispatch.',
    status: 'open',
    owner: null,
    assignedBy: null,
    assignedAt: null,
    note: null,
    severity: 'Critical',
    createdAt: '2026-12-04T08:05:00Z',
  },
]

const NOTIFICATIONS = [
  {
    id: 'nt_1',
    institutionId: 'inst_1',
    category: 'settlement-failure',
    channel: 'email',
    status: 'delivered',
    severity: 'Critical',
    recipient: 'ops@supacore.example',
    createdAt: '2026-12-04T08:06:00Z',
  },
]

describe('Alerts & incidents (A19, E92/E93/E93a/E94/E95a)', () => {
  let fetchMock: ReturnType<typeof vi.fn>

  beforeEach(() => {
    fetchMock = installFetchMock()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  function mockAll(alertsResponse: Response) {
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/incidents') && init?.method === 'POST') {
        return Promise.resolve(jsonResponse({ data: { ...INCIDENTS[0], owner: 'ops_alice' } }))
      }
      if (url.includes('/incidents')) {
        return Promise.resolve(jsonResponse({ data: INCIDENTS, page: PAGE }))
      }
      if (url.includes('/notifications')) {
        return Promise.resolve(jsonResponse({ data: NOTIFICATIONS, page: PAGE }))
      }
      return Promise.resolve(alertsResponse)
    })
  }

  it('lists alerts with severity, status and a link to the settlement record', async () => {
    mockAll(jsonResponse({ data: ALERTS, page: PAGE }))
    renderWithRouter(<Alerts />, '/alerts')
    await waitFor(() => expect(screen.getByText('al_1')).toBeInTheDocument())
    expect(screen.getAllByText('Critical').length).toBeGreaterThan(0)
    expect(screen.getByRole('link', { name: 'Open record' })).toHaveAttribute('href', '/settlements/st_9')
    const user = userEvent.setup()
    await user.click(screen.getByRole('tab', { name: /^Incidents/ }))
    await waitFor(() => expect(screen.getByText('inc_1')).toBeInTheDocument())
    await user.click(screen.getByRole('tab', { name: /^Notifications/ }))
    await waitFor(() => expect(screen.getByText('nt_1')).toBeInTheDocument())
    expect(screen.getByText('ops@supacore.example')).toBeInTheDocument()
  })

  it('shows Not found for the alert list while E92 is missing, but incidents still load', async () => {
    mockAll(errorResponse('not implemented', 'not implemented', 404))
    renderWithRouter(<Alerts />, '/alerts')
    await waitFor(() => expect(screen.getByText('Not found')).toBeInTheDocument())
    const user = userEvent.setup()
    await user.click(screen.getByRole('tab', { name: /^Incidents/ }))
    await waitFor(() => expect(screen.getByText('inc_1')).toBeInTheDocument())
  })

  it('assigns an incident owner (E94)', async () => {
    const user = userEvent.setup()
    mockAll(jsonResponse({ data: ALERTS, page: PAGE }))
    renderWithRouter(<Alerts />, '/alerts')
    await waitFor(() => expect(screen.getByText('al_1')).toBeInTheDocument())
    await user.click(screen.getByRole('tab', { name: /^Incidents/ }))
    await waitFor(() => expect(screen.getByText('inc_1')).toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: 'Assign' }))
    // Single change event, not per-keystroke typing (see Events.test.tsx).
    fireEvent.change(screen.getByLabelText('Incident owner ID'), { target: { value: 'ops_alice' } })
    await user.click(screen.getByRole('button', { name: 'Save assignment' }))
    await waitFor(() =>
      expect(screen.getByText(/Incident inc_1 assigned to ops_alice/)).toBeInTheDocument(),
    )
    const assignCalls = fetchMock.mock.calls.filter(([u, i]) => (u as string).includes('/assign') && (i as RequestInit).method === 'POST')
    expect(assignCalls).toHaveLength(1)
    expect(new Headers((assignCalls[0][1] as RequestInit).headers).get('Idempotency-Key')).toBeTruthy()
  })

  it('creates an incident from an alert (E93a)', async () => {
    const user = userEvent.setup()
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/incidents') && init?.method === 'POST' && !url.includes('/assign')) {
        return Promise.resolve(jsonResponse({ data: { ...INCIDENTS[0], id: 'inc_2' } }, 201))
      }
      if (url.includes('/incidents')) {
        return Promise.resolve(jsonResponse({ data: INCIDENTS, page: PAGE }))
      }
      if (url.includes('/notifications')) {
        return Promise.resolve(jsonResponse({ data: NOTIFICATIONS, page: PAGE }))
      }
      return Promise.resolve(jsonResponse({ data: ALERTS, page: PAGE }))
    })
    renderWithRouter(<Alerts />, '/alerts')
    await waitFor(() => expect(screen.getByText('al_1')).toBeInTheDocument())
    await user.click(screen.getByRole('tab', { name: /^Incidents/ }))
    // Single change events, not per-keystroke typing (see Events.test.tsx).
    fireEvent.change(screen.getByLabelText('Incident title'), { target: { value: 'Stuck settlement.' } })
    fireEvent.change(screen.getByLabelText('Alert ID'), { target: { value: 'al_1' } })
    await user.click(screen.getByRole('button', { name: 'Create incident' }))
    await waitFor(() =>
      expect(screen.getByText(/Incident inc_2 created from alert al_1/)).toBeInTheDocument(),
    )
  })
})
