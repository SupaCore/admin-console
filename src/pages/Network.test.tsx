import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { configure, screen, waitFor } from '@testing-library/react'

// Slow shared-CPU runner: the default 1s waitFor flakes on first paint
// (vitest.config already gives interaction tests a 15s testTimeout).
configure({ asyncUtilTimeout: 10000 })
import userEvent from '@testing-library/user-event'
import Network from './Network'
import {
  errorResponse,
  installFetchMock,
  jsonResponse,
  renderWithRouter,
} from '../test-helpers'

const PAGE = { page: 1, pageSize: 25, totalItems: 2, totalPages: 1 }

const INTEGRATIONS = [
  {
    integrationId: 'int_circle',
    category: 'stablecoin',
    networkOrRail: 'circle',
    type: 'rail',
    supportedAssets: ['USDC'],
    supportedCurrencies: ['USD', 'NGN'],
    supportedJurisdictions: ['NG', 'US'],
    supportedCorridors: ['NG-USD'],
    adapterId: 'adapter_circle',
    health: 'up',
    capabilities: { retry: true, reversal: false, finalityModel: 'probabilistic' },
    complianceRequirements: ['SANCTIONS_SCREENING'],
    activationStatus: 'planned',
    environment: 'sandbox',
    version: '1.0.0',
  },
  {
    integrationId: 'int_swift',
    category: 'traditional',
    networkOrRail: 'swift',
    type: 'messaging',
    supportedAssets: [],
    supportedCurrencies: ['USD', 'EUR'],
    supportedJurisdictions: ['NG', 'US'],
    supportedCorridors: ['NG-USD'],
    adapterId: 'adapter_swift',
    health: 'up',
    capabilities: { retry: false, reversal: false, finalityModel: 'settlement-final' },
    complianceRequirements: ['SANCTIONS_SCREENING', 'TRAVEL_RULE'],
    activationStatus: 'active',
    environment: 'sandbox',
    version: '2.1.0',
  },
]

const SUMMARY = {
  countsByCategory: { stablecoin: 1, traditional: 1 },
  countsByStatus: { planned: 1, active: 1 },
  corridors: 1,
  institutions: 2,
}

const DETAIL = {
  ...INTEGRATIONS[0],
  linkedCorridors: ['NG-USD'],
  linkedInstitutions: ['inst_a'],
}

const HEALTH = {
  integrationId: 'int_circle',
  getStatus: 'stored-only',
  lastPollAt: '2026-12-04T10:00:00Z',
  credential: { present: false, missingCredentialName: 'CIRCLE_API_KEY' },
  goLiveGate: 'sandbox',
  gateBlockingReason: 'UAT not started',
}

const CAPABILITIES = { retry: true, idempotency: true, cancellation: false, reversal: false, finalityModel: 'probabilistic' }

describe('Network & Integration Management (A25)', () => {
  let fetchMock: ReturnType<typeof vi.fn>

  beforeEach(() => {
    fetchMock = installFetchMock()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  function mockNetwork() {
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/api/v1/admin/integrations/int_circle/health')) {
        return Promise.resolve(jsonResponse({ data: HEALTH }))
      }
      if (url.includes('/api/v1/admin/integrations/int_circle/capabilities')) {
        return Promise.resolve(jsonResponse({ data: CAPABILITIES }))
      }
      if (url.includes('/api/v1/admin/integrations/int_circle')) {
        return Promise.resolve(jsonResponse({ data: DETAIL }))
      }
      if (url.includes('/api/v1/admin/network/summary')) {
        return Promise.resolve(jsonResponse({ data: SUMMARY }))
      }
      if (url.includes('/api/v1/admin/integrations')) {
        return Promise.resolve(jsonResponse({ data: INTEGRATIONS, page: PAGE }))
      }
      return Promise.resolve(jsonResponse({ data: {} }))
    })
  }

  it('lists integrations via E115 with the full field set', async () => {
    mockNetwork()
    renderWithRouter(<Network />, '/network')
    await waitFor(() => expect(screen.getByText('int_circle')).toBeInTheDocument())
    const calls = fetchMock.mock.calls.map(([url]) => url as string)
    expect(calls.some((url) => url.includes('/api/v1/admin/integrations?page=1'))).toBe(true)
    expect(screen.getByText('int_swift')).toBeInTheDocument()
    expect(screen.getByText('stablecoin')).toBeInTheDocument()
  })

  it('planned integrations display as planned, never as live', async () => {
    mockNetwork()
    renderWithRouter(<Network />, '/network')
    await waitFor(() => expect(screen.getByText('int_circle')).toBeInTheDocument())
    expect(screen.getByText('planned — not live')).toBeInTheDocument()
    // "active" appears exactly once — the swift row. The planned row never
    // renders it, and the summary shows counts as numbers, not words.
    expect(screen.getAllByText('active')).toHaveLength(1)
    expect(screen.queryByText('live')).not.toBeInTheDocument()
  })

  it('summary keeps planned and active counts separate', async () => {
    mockNetwork()
    renderWithRouter(<Network />, '/network')
    await waitFor(() => expect(screen.getByText('Planned integrations')).toBeInTheDocument())
    expect(screen.getByText('Active integrations')).toBeInTheDocument()
  })

  it('detail shows health, missing credential and adapter capabilities (E116/E121/E122)', async () => {
    mockNetwork()
    const user = userEvent.setup()
    renderWithRouter(<Network />, '/network')
    await waitFor(() => expect(screen.getByText('int_circle')).toBeInTheDocument())
    await user.click(screen.getAllByText('View detail')[0])
    await waitFor(() => expect(screen.getByText('Adapter capabilities (B-48)')).toBeInTheDocument())
    expect(screen.getByText('CIRCLE_API_KEY')).toBeInTheDocument()
    expect(screen.getByText('adapter_circle')).toBeInTheDocument()
    expect(screen.getByText('probabilistic')).toBeInTheDocument()
  })

  it('no activation or suspension controls exist in A2', async () => {
    mockNetwork()
    renderWithRouter(<Network />, '/network')
    await waitFor(() => expect(screen.getByText('int_circle')).toBeInTheDocument())
    expect(screen.queryByRole('button', { name: /activate/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /suspend/i })).not.toBeInTheDocument()
    expect(screen.getByText(/Read-only in Phase A2/)).toBeInTheDocument()
  })

  it('shows the 403 state', async () => {
    fetchMock.mockResolvedValue(errorResponse('insufficient role', 'Admin Console requires the admin role', 403))
    renderWithRouter(<Network />, '/network')
    await waitFor(() => expect(screen.getByText('Access denied')).toBeInTheDocument())
  })
})
