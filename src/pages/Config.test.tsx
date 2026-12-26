import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import Config from './Config'
import {
  errorResponse,
  installFetchMock,
  jsonResponse,
  renderWithRouter,
} from '../test-helpers'

const PAUSE_STATE = {
  globalPause: {
    active: false,
    reason: null,
    incidentId: null,
    makerId: null,
    approverId: null,
    approvalId: null,
    activatedAt: null,
    releasedAt: null,
    emergency: false,
    emergencyExpiresAt: null,
    inFlightSuspension: 'not-enforced',
    inFlightSuspensionNote: 'No engine mechanism stops in-flight processing today.',
  },
  blastRadius: {
    stops: ['new settlement initiations (gateway POST /api/v1/settlements, Kafka InitiateSettlement commands — via the durable engine flag)'],
    doesNotStop: ['In-flight settlements (listed, not hidden)', 'Ledger reads'],
  },
  whoCanAct: { killSwitch: 'admin role, dual control (admin role + second approver enforced in the BFF; founder/CTO identity claim is a trailing item — see pause.go)', release: 'founder/CTO only, dual control', emergency: 'founder/CTO only, break-glass' },
  enginePause: { verified: true, active: false },
  history: [
    { action: 'kill-switch', actor: 'super_carol', reason: 'Rail outage.', at: '2026-11-30T10:00:00Z', approvalId: 'ap_ks_1' },
    { action: 'kill-switch.release', actor: 'super_carol', reason: 'Rail restored.', at: '2026-11-30T12:00:00Z', approvalId: 'ap_ks_2' },
  ],
}

describe('Configuration & kill-switch (A22, E103–E105)', () => {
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
      if (url.includes('/kill-switch/release') && init?.method === 'POST') {
        return Promise.resolve(
          jsonResponse(
            {
              data: {
                approvalId: 'ap_ks_rel',
                action: 'kill-switch.release',
                targetType: 'global',
                targetId: 'pause',
                makerId: 'super_carol',
                status: 'PENDING',
                reason: 'Rail restored.',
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
      if (url.includes('/kill-switch') && init?.method === 'POST') {
        return Promise.resolve(
          jsonResponse(
            {
              data: {
                approvalId: 'ap_ks_3',
                action: 'kill-switch',
                targetType: 'global',
                targetId: 'pause',
                makerId: 'super_carol',
                status: 'PENDING',
                reason: 'Rail outage.',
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
      return Promise.resolve(jsonResponse({ data: PAUSE_STATE }))
    })
  }

  it('shows pause state, blast radius and history', async () => {
    mockAll()
    renderWithRouter(<Config />, '/config')
    await waitFor(() => expect(screen.getByText(/Environment & settlement pause/)).toBeInTheDocument())
    expect(screen.getByText(/New settlements:/)).toBeInTheDocument()
    expect(screen.getAllByText('Running').length).toBeGreaterThan(0)
    expect(screen.getByText(/A pause stops new settlements only/)).toBeInTheDocument()
    expect(screen.getByText(/in-progress settlements, balances, reports and notifications continue/)).toBeInTheDocument()
    expect(screen.getAllByText(/A different admin must approve/).length).toBeGreaterThan(0)
    // History actions/people plain — raw keys never shown.
    expect(screen.getAllByText('Pause new settlements').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Release the pause').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Super Carol').length).toBeGreaterThan(0)
    expect(screen.queryByText('kill-switch')).not.toBeInTheDocument()
    expect(screen.queryByText('super_carol')).not.toBeInTheDocument()
    // Backend/descriptive terms are never rendered, even when the
    // API returns them.
    expect(screen.queryByText(/pause\.go|BFF|Kafka|\/api\/v1|durable engine|founder\/CTO/)).not.toBeInTheDocument()
    // Release is only offered while a pause is actually active.
    expect(screen.queryByRole('button', { name: 'Request release' })).not.toBeInTheDocument()
    expect(screen.getByText(/confirmed running\./)).toBeInTheDocument()
    // History rows render with the table collection — wait for them rather
    // than asserting synchronously (flaked under parallel load on a slow VM).
    await waitFor(() => expect(screen.getAllByText('Approved').length).toBeGreaterThan(0))
    expect(screen.queryByText(/ap_ks_/)).not.toBeInTheDocument()
    expect(screen.getAllByText(/Environment & settlement pause/)).toHaveLength(1)
    expect(screen.getByText(/Last updated:/)).toBeInTheDocument()
  })

  it('kill-switch request creates a pending approval (E104, 202)', async () => {
    const user = userEvent.setup()
    mockAll()
    renderWithRouter(<Config />, '/config')
    await waitFor(() => expect(screen.getByText(/Environment & settlement pause/)).toBeInTheDocument())
    await user.type(screen.getByLabelText('Kill-switch reason'), 'Rail outage.')
    await user.type(screen.getByLabelText('Type PAUSE to confirm'), 'PAUSE')
    await user.click(screen.getByRole('button', { name: 'Request pause' }))
    await waitFor(() =>
      expect(screen.getByText(/Pause requested\. A different admin must approve/)).toBeInTheDocument(),
    )
    const ksCalls = fetchMock.mock.calls.filter(([u, i]) => (u as string).endsWith('/kill-switch') && (i as RequestInit).method === 'POST')
    expect(ksCalls).toHaveLength(1)
    expect(new Headers((ksCalls[0][1] as RequestInit).headers).get('Idempotency-Key')).toBeTruthy()
  })

  it('two kill-switch requests from one mounted page carry different Idempotency-Keys', async () => {
    // Regression: the kill-switch key used to be generated once per
    // component mount, so a second distinct request reused the first key.
    const user = userEvent.setup()
    mockAll()
    renderWithRouter(<Config />, '/config')
    await waitFor(() => expect(screen.getByText(/Environment & settlement pause/)).toBeInTheDocument())
    const ksCalls = () =>
      fetchMock.mock.calls.filter(([u, i]) => (u as string).endsWith('/kill-switch') && (i as RequestInit).method === 'POST')
    await user.type(screen.getByLabelText('Kill-switch reason'), 'Rail outage.')
    await user.type(screen.getByLabelText('Type PAUSE to confirm'), 'PAUSE')
    await user.click(screen.getByRole('button', { name: 'Request pause' }))
    await waitFor(() => expect(ksCalls()).toHaveLength(1))
    await user.clear(screen.getByLabelText('Kill-switch reason'))
    await user.type(screen.getByLabelText('Kill-switch reason'), 'Second outage.')
    await user.type(screen.getByLabelText('Type PAUSE to confirm'), 'PAUSE')
    await user.click(screen.getByRole('button', { name: 'Request pause' }))
    await waitFor(() => expect(ksCalls()).toHaveLength(2))
    const keys = ksCalls().map(([, init]) =>
      new Headers((init as RequestInit).headers).get('Idempotency-Key'),
    )
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
    expect(keys[0]).toMatch(uuid)
    expect(keys[1]).toMatch(uuid)
    expect(keys[0]).not.toBe(keys[1])
  })

  it('emergency suspension without an incident reference is refused locally', async () => {
    const user = userEvent.setup()
    mockAll()
    renderWithRouter(<Config />, '/config')
    await waitFor(() => expect(screen.getByText(/Environment & settlement pause/)).toBeInTheDocument())
    await user.type(screen.getByLabelText('Kill-switch reason'), 'Rail outage.')
    await user.type(screen.getByLabelText('Type PAUSE to confirm'), 'PAUSE')
    await user.click(screen.getByLabelText('Emergency pause (1 hour maximum)'))
    await user.click(screen.getByRole('button', { name: 'Request pause' }))
    await waitFor(() =>
      expect(screen.getByText('Emergency pause requires an incident reference.')).toBeInTheDocument(),
    )
    expect(fetchMock.mock.calls.some(([u, i]) => (u as string).includes('/kill-switch') && (i as RequestInit).method === 'POST')).toBe(false)
  })

  it('release request creates a pending approval (E105, 202)', async () => {
    const user = userEvent.setup()
    mockAll()
    const base = fetchMock.getMockImplementation() as (url: string, init?: RequestInit) => Promise<Response>
    fetchMock.mockImplementation((url: string, init?: RequestInit) =>
      init?.method === 'POST' ? base(url, init) : Promise.resolve(jsonResponse({ data: { ...PAUSE_STATE, globalPause: { ...PAUSE_STATE.globalPause, active: true, reason: 'Rail outage.' } } })),
    )
    renderWithRouter(<Config />, '/config')
    await waitFor(() => expect(screen.getAllByText('Release the pause').length).toBeGreaterThan(0))
    expect(screen.queryByRole('button', { name: 'Request pause' })).not.toBeInTheDocument()
    await user.type(screen.getByLabelText('Kill-switch release reason'), 'Rail restored.')
    await user.type(screen.getByLabelText('Type RELEASE to confirm'), 'RELEASE')
    await user.click(screen.getByRole('button', { name: 'Request release' }))
    await waitFor(() =>
      expect(screen.getByText(/Release requested\. A different admin must approve/)).toBeInTheDocument(),
    )
  })

  it('shows the 403 state for a non-admin role', async () => {
    fetchMock.mockResolvedValue(errorResponse('insufficient role', 'Admin Console requires the admin role', 403))
    renderWithRouter(<Config />, '/config')
    await waitFor(() => expect(screen.getByText('Access denied')).toBeInTheDocument())
  })
})
