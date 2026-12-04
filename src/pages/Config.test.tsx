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
    stops: ['New settlement initiations on all rails/corridors'],
    doesNotStop: ['In-flight settlements (listed, not hidden)', 'Ledger reads', 'Reconciliation runs', 'Webhook deliveries', 'Audit writes'],
  },
  whoCanAct: ['founder', 'CTO'],
  history: [
    { action: 'kill-switch', actorId: 'super_carol', reason: 'Rail outage.', at: '2026-11-30T10:00:00Z', approvalId: 'ap_ks_1' },
    { action: 'kill-switch.release', actorId: 'super_carol', reason: 'Rail restored.', at: '2026-11-30T12:00:00Z', approvalId: 'ap_ks_2' },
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
    await waitFor(() => expect(screen.getByText('Global pause state (E103)')).toBeInTheDocument())
    expect(screen.getByText(/Global pause:/)).toBeInTheDocument()
    expect(screen.getByText('not active')).toBeInTheDocument()
    expect(screen.getByText(/New settlement initiations on all rails\/corridors/)).toBeInTheDocument()
    expect(screen.getByText(/In-flight settlements \(listed, not hidden\)/)).toBeInTheDocument()
    expect(screen.getByText(/founder, CTO/)).toBeInTheDocument()
    // History rows render with the table collection — wait for them rather
    // than asserting synchronously (flaked under parallel load on a slow VM).
    await waitFor(() => expect(screen.getByText('ap_ks_1')).toBeInTheDocument())
    expect(screen.getByText('ap_ks_2')).toBeInTheDocument()
    expect(screen.getByText(/Last updated:/)).toBeInTheDocument()
  })

  it('kill-switch request creates a pending approval (E104, 202)', async () => {
    const user = userEvent.setup()
    mockAll()
    renderWithRouter(<Config />, '/config')
    await waitFor(() => expect(screen.getByText('Global pause state (E103)')).toBeInTheDocument())
    await user.type(screen.getByLabelText('Kill-switch reason'), 'Rail outage.')
    await user.click(screen.getByRole('button', { name: 'Request kill-switch' }))
    await waitFor(() =>
      expect(screen.getByText(/Kill-switch request created \(approval ap_ks_3\)/)).toBeInTheDocument(),
    )
    const ksCalls = fetchMock.mock.calls.filter(([u, i]) => (u as string).endsWith('/kill-switch') && (i as RequestInit).method === 'POST')
    expect(ksCalls).toHaveLength(1)
    expect(new Headers((ksCalls[0][1] as RequestInit).headers).get('Idempotency-Key')).toBeTruthy()
  })

  it('emergency suspension without an incident reference is refused locally', async () => {
    const user = userEvent.setup()
    mockAll()
    renderWithRouter(<Config />, '/config')
    await waitFor(() => expect(screen.getByText('Global pause state (E103)')).toBeInTheDocument())
    await user.type(screen.getByLabelText('Kill-switch reason'), 'Rail outage.')
    await user.click(screen.getByLabelText('Emergency suspension (break-glass, 1-hour maximum)'))
    await user.click(screen.getByRole('button', { name: 'Request kill-switch' }))
    await waitFor(() =>
      expect(screen.getByText('Emergency suspension requires an incident reference.')).toBeInTheDocument(),
    )
    expect(fetchMock.mock.calls.some(([u, i]) => (u as string).includes('/kill-switch') && (i as RequestInit).method === 'POST')).toBe(false)
  })

  it('release request creates a pending approval (E105, 202)', async () => {
    const user = userEvent.setup()
    mockAll()
    renderWithRouter(<Config />, '/config')
    await waitFor(() => expect(screen.getByText('Global pause state (E103)')).toBeInTheDocument())
    await user.type(screen.getByLabelText('Kill-switch release reason'), 'Rail restored.')
    await user.click(screen.getByRole('button', { name: 'Request release' }))
    await waitFor(() =>
      expect(screen.getByText(/Kill-switch release requested \(approval ap_ks_rel\)/)).toBeInTheDocument(),
    )
  })

  it('shows the 403 state for a non-admin role', async () => {
    fetchMock.mockResolvedValue(errorResponse('insufficient role', 'Admin Console requires the admin role', 403))
    renderWithRouter(<Config />, '/config')
    await waitFor(() => expect(screen.getByText('Access denied')).toBeInTheDocument())
  })
})
