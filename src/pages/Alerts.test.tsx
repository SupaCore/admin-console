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
    category: 'settlement',
    detail: 'Rail dispatch failed.',
    relatedEntity: '99999999-9999-4999-8999-999999999999',
    suppressed: false,
    acknowledgedAt: null,
    resolvedAt: null,
    updatedAt: '2026-12-04T08:00:00Z',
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
    institutionName: 'Beta Bank',
    category: 'settlement-failure',
    eventType: 'settlement.failed',
    subject: 'Settlement failed',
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
      if (url.includes('/institutions')) return Promise.resolve(jsonResponse({ data: [], page: PAGE }))
      return Promise.resolve(alertsResponse.clone())
    })
  }

  it('lists alerts with severity, status and a link to the settlement record', async () => {
    mockAll(jsonResponse({ data: ALERTS, page: PAGE }))
    renderWithRouter(<Alerts />, '/alerts')
    await waitFor(() => expect(screen.getByText('Settlement st_9 failed at Rail dispatch.')).toBeInTheDocument())
    expect(screen.getAllByText('Critical').length).toBeGreaterThan(0)
    expect(screen.getByRole('link', { name: 'Open linked record' })).toHaveAttribute('href', '/settlements/99999999-9999-4999-8999-999999999999')
    const user = userEvent.setup()
    await user.click(screen.getByRole('tab', { name: /^Incidents/ }))
    await waitFor(() => expect(screen.getByText('inc_1')).toBeInTheDocument())
    await user.click(screen.getByRole('tab', { name: /^Notifications/ }))
    await waitFor(() => expect(screen.getByText('Settlement failed')).toBeInTheDocument())
    expect(screen.getByText('o***@supacore.example')).toBeInTheDocument()
    // Plain event/category labels — raw codes never shown.
    expect(screen.getByText('Settlement failed')).toBeInTheDocument()
    expect(screen.getByText('Settlement Failure')).toBeInTheDocument()
    expect(screen.queryByText('settlement.failed')).not.toBeInTheDocument()
    expect(screen.queryByText('settlement-failure')).not.toBeInTheDocument()
    expect(screen.getByText('Beta Bank')).toBeInTheDocument()
  })

  it('filters the notification log by institution and category (lifecycle mail evidence)', async () => {
    const user = userEvent.setup()
    const lifecycle = [{
      id: 'nt_life',
      institutionId: 'inst_1',
      institutionName: 'Beta Bank',
      category: 'lifecycle',
      eventType: 'institution.activated',
      subject: 'Your institution is now active',
      channel: 'email',
      status: 'delivered',
      recipient: 'admin@beta.example',
      createdAt: '2026-12-04T09:00:00Z',
    }]
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/notifications')) {
        return Promise.resolve(jsonResponse({
          data: url.includes('category=lifecycle') ? lifecycle : NOTIFICATIONS,
          page: PAGE,
        }))
      }
      if (url.includes('/incidents')) return Promise.resolve(jsonResponse({ data: INCIDENTS, page: PAGE }))
      if (url.includes('/institutions')) {
        return Promise.resolve(jsonResponse({
          data: [{ id: 'inst_1', name: 'Beta Bank', status: 'ACTIVE' }],
          page: PAGE,
        }))
      }
      return Promise.resolve(jsonResponse({ data: ALERTS, page: PAGE }))
    })
    renderWithRouter(<Alerts />, '/alerts')
    await waitFor(() => expect(screen.getByText('Settlement st_9 failed at Rail dispatch.')).toBeInTheDocument())
    await user.click(screen.getByRole('tab', { name: /^Notifications/ }))
    await waitFor(() => expect(screen.getByText('Settlement failed')).toBeInTheDocument())

    // Institution by name, then the lifecycle category.
    await user.click(await screen.findByRole('button', { name: /Notification institution filter/ }))
    await user.click(await screen.findByRole('option', { name: 'Beta Bank' }))
    fireEvent.change(screen.getByLabelText('Notification category filter'), {
      target: { value: 'lifecycle' },
    })

    await waitFor(() =>
      expect(screen.getByText('Your institution is now active')).toBeInTheDocument(),
    )
    expect(screen.getByText('Institution activated')).toBeInTheDocument()
    expect(screen.queryByText('institution.activated')).not.toBeInTheDocument()
    const filtered = fetchMock.mock.calls
      .map(([u]) => String(u))
      .filter((u) => u.includes('/notifications'))
      .at(-1)
    expect(filtered).toContain('institutionId=inst_1')
    expect(filtered).toContain('category=lifecycle')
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
    await waitFor(() => expect(screen.getByText('Settlement st_9 failed at Rail dispatch.')).toBeInTheDocument())
    await user.click(screen.getByRole('tab', { name: /^Incidents/ }))
    await waitFor(() => expect(screen.getByText('inc_1')).toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: 'Assign' }))
    // Single change event, not per-keystroke typing (see Events.test.tsx).
    fireEvent.change(screen.getByLabelText('Incident owner ID'), { target: { value: 'ops_alice' } })
    await user.click(screen.getByRole('button', { name: 'Save assignment' }))
    await waitFor(() =>
      expect(screen.getByText(/Incident inc_1 assigned to Ops Alice/)).toBeInTheDocument(),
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
    await waitFor(() => expect(screen.getByText('Settlement st_9 failed at Rail dispatch.')).toBeInTheDocument())
    await user.click(screen.getByRole('tab', { name: /^Incidents/ }))
    // Single change events, not per-keystroke typing (see Events.test.tsx).
    fireEvent.change(screen.getByLabelText('Incident title'), { target: { value: 'Stuck settlement.' } })
    fireEvent.change(screen.getByLabelText('Alert ID'), { target: { value: 'al_1' } })
    await user.click(screen.getByRole('button', { name: 'Create incident' }))
    await waitFor(() =>
      expect(screen.getByText(/Incident inc_2 created from alert al_1/)).toBeInTheDocument(),
    )
  })

  it('acknowledges an open alert through the BFF with an Idempotency-Key', async () => {
    const user = userEvent.setup()
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/alerts/al_1/ack') && init?.method === 'POST') {
        return Promise.resolve(jsonResponse({ data: { id: 'al_1', status: 'acknowledged' } }))
      }
      if (url.includes('/institutions')) return Promise.resolve(jsonResponse({ data: [], page: PAGE }))
      if (url.includes('/incidents')) return Promise.resolve(jsonResponse({ data: INCIDENTS, page: PAGE }))
      if (url.includes('/notifications')) return Promise.resolve(jsonResponse({ data: NOTIFICATIONS, page: PAGE }))
      return Promise.resolve(jsonResponse({ data: ALERTS, page: PAGE }))
    })
    renderWithRouter(<Alerts />, '/alerts')
    await waitFor(() => expect(screen.getByText('Settlement st_9 failed at Rail dispatch.')).toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: 'Acknowledge' }))
    await waitFor(() => expect(screen.getByText(/Alert acknowledged/)).toBeInTheDocument())
    const calls = fetchMock.mock.calls.filter(([u, i]) => (u as string).includes('/ack') && (i as RequestInit).method === 'POST')
    expect(calls).toHaveLength(1)
    expect(new Headers((calls[0][1] as RequestInit).headers).get('Idempotency-Key')).toBeTruthy()
  })

  it('manual send is review-gated, reason-required and idempotent', async () => {
    const user = userEvent.setup()
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/notifications/manual-send') && init?.method === 'POST') {
        return Promise.resolve(
          jsonResponse({ data: { notification: { id: 'nt_2' }, origin: 'manual', replayed: false } }, 201),
        )
      }
      if (url.includes('/institutions')) return Promise.resolve(jsonResponse({ data: [], page: PAGE }))
      if (url.includes('/incidents')) return Promise.resolve(jsonResponse({ data: INCIDENTS, page: PAGE }))
      if (url.includes('/notifications')) return Promise.resolve(jsonResponse({ data: NOTIFICATIONS, page: PAGE }))
      return Promise.resolve(jsonResponse({ data: ALERTS, page: PAGE }))
    })
    renderWithRouter(<Alerts />, '/alerts')
    await waitFor(() => expect(screen.getByText('Settlement st_9 failed at Rail dispatch.')).toBeInTheDocument())
    await user.click(screen.getByRole('tab', { name: /^Notifications/ }))
    await waitFor(() => expect(screen.getByText('Send a message manually')).toBeInTheDocument())
    fireEvent.change(screen.getByLabelText('Message institution ID'), { target: { value: 'inst_1' } })
    fireEvent.change(screen.getByLabelText('Message recipient'), { target: { value: 'ops@supacore.example' } })
    fireEvent.change(screen.getByLabelText('Message subject'), { target: { value: 'Planned maintenance' } })
    fireEvent.change(screen.getByLabelText('Message body'), { target: { value: 'Tonight 22:00 WAT.' } })
    fireEvent.change(screen.getByLabelText('Message reason'), { target: { value: 'Operator notice.' } })
    await user.click(screen.getByRole('button', { name: /Review & send/ }))
    await waitFor(() => expect(screen.getByText('Send this message?')).toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: 'Confirm send' }))
    await waitFor(() => expect(screen.getByText(/Message sent/)).toBeInTheDocument())
    const calls = fetchMock.mock.calls.filter(
      ([u, i]) => (u as string).includes('/manual-send') && (i as RequestInit).method === 'POST',
    )
    expect(calls).toHaveLength(1)
    expect(new Headers((calls[0][1] as RequestInit).headers).get('Idempotency-Key')).toBeTruthy()
    expect(JSON.parse((calls[0][1] as RequestInit).body as string)).toMatchObject({
      institutionId: 'inst_1',
      category: 'operational',
      reason: 'Operator notice.',
    })
  })
})

describe('Alerts Open count (summary.open definition)', () => {
  let fetchMock: ReturnType<typeof vi.fn>
  beforeEach(() => { fetchMock = installFetchMock() })
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

  function mock(alertsResponse: () => Response) {
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/incidents')) return Promise.resolve(jsonResponse({ data: INCIDENTS, page: PAGE }))
      if (url.includes('/notifications')) return Promise.resolve(jsonResponse({ data: NOTIFICATIONS, page: PAGE }))
      if (url.includes('/institutions')) return Promise.resolve(jsonResponse({ data: [], page: PAGE }))
      return Promise.resolve(alertsResponse())
    })
  }

  it('reads summary.open, not byStatus open/firing/active', async () => {
    mock(() => jsonResponse({
      data: ALERTS,
      page: PAGE,
      meta: { summary: { open: 7, byStatus: { open: 1, acknowledged: 6, resolved: 3 } } },
    }))
    renderWithRouter(<Alerts />, '/alerts')
    // Summary open (7, all alerts) vs matching total (1): scopes named, never "of 1".
    await waitFor(() => expect(screen.getByText('Open alerts (all alerts)')).toBeInTheDocument())
    expect(screen.getByText('Open alerts (all alerts)').parentElement?.textContent).toContain('7')
    expect(screen.getByText('Open alerts (all alerts)').parentElement?.textContent).toContain('1 match current filters')
  })

  it('page fallback counts not-resolved, not-suppressed (acknowledged counts)', async () => {
    const rows = [
      { ...ALERTS[0], id: 'al_open', status: 'open', title: 'Open one' },
      { ...ALERTS[0], id: 'al_ack', status: 'acknowledged', title: 'Acked one' },
      { ...ALERTS[0], id: 'al_res', status: 'resolved', title: 'Resolved one' },
      { ...ALERTS[0], id: 'al_sup', status: 'open', suppressed: true, title: 'Suppressed one' },
    ]
    mock(() => jsonResponse({ data: rows, page: { ...PAGE, totalItems: 4 } }))
    renderWithRouter(<Alerts />, '/alerts')
    await waitFor(() => expect(screen.getByText('Open one')).toBeInTheDocument())
    expect(screen.getAllByText('Open alerts')[0].parentElement?.textContent).toContain('2')
    expect(screen.getAllByText('Open alerts')[0].parentElement?.textContent).toContain('On this page')
  })

  it('Critical total vs matching filters are reconciled from the same dataset (13 vs 2)', async () => {
    const rows = [
      { ...ALERTS[0], id: 'al_crit', severity: 'critical', title: 'Critical one' },
      { ...ALERTS[0], id: 'al_warn', severity: 'warning', title: 'Warning one' },
    ]
    mock(() => jsonResponse({
      data: rows,
      page: { ...PAGE, totalItems: 2 },
      meta: { summary: { open: 13, bySeverity: { critical: 13, warning: 4 } } },
    }))
    renderWithRouter(<Alerts />, '/alerts')
    await waitFor(() => expect(screen.getByText('Critical (all alerts)')).toBeInTheDocument())
    const card = screen.getByText('Critical (all alerts)').parentElement?.textContent ?? ''
    expect(card).toContain('13')
    expect(card).toContain('2 match current filters')
    expect(card).toContain('1 of those are critical')
    expect(screen.getByText('Alerts matching filters').parentElement?.textContent).toContain('2')
    expect(screen.queryByText(/Someone is on it\. The alert stays open/)).not.toBeInTheDocument()
  })
})
