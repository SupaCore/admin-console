import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { configure, screen, waitFor } from '@testing-library/react'

// Slow shared-CPU runner: the default 1s waitFor flakes on first paint
// (vitest.config already gives interaction tests a 15s testTimeout).
configure({ asyncUtilTimeout: 10000 })
import userEvent from '@testing-library/user-event'
import Corridors from './Corridors'
import {
  errorResponse,
  installFetchMock,
  jsonResponse,
  renderWithRouter,
} from '../test-helpers'

const PAGE = { page: 1, pageSize: 25, totalItems: 1, totalPages: 1 }

const CORRIDORS = [
  {
    corridorId: 'NG-USD',
    originJurisdiction: 'NG',
    destinationJurisdiction: 'US',
    participatingInstitutions: ['inst_a'],
    supportedAssets: ['USDC'],
    supportedCurrencies: ['NGN', 'USD'],
    sourceRails: ['circle'],
    destinationRails: ['circle'],
    settlementMethods: ['instant'],
    fxRequirements: 'NGN/USD quote',
    liquidityProviders: ['lp_1'],
    complianceRequirements: ['SANCTIONS_SCREENING'],
    travelRuleRequirements: 'Travel Rule required above threshold',
    settlementLimits: { maxAmountMinor: 50000000 },
    operatingHours: '00:00-23:59 WAT',
    finalityWindow: 'T+0',
    activationStatus: 'planned',
  },
]

const DETAIL = { ...CORRIDORS[0], linkedSettlementsCount: 0 }

const RAILS = [
  { rail: 'circle', activationStatus: 'active', health: 'up', corridorsServed: ['NG-USD'] },
]

describe('Corridor Registry (A26)', () => {
  let fetchMock: ReturnType<typeof vi.fn>

  beforeEach(() => {
    fetchMock = installFetchMock()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  function mockCorridors() {
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/api/v1/admin/corridors/NG-USD/rails')) {
        return Promise.resolve(jsonResponse({ data: RAILS }))
      }
      if (url.includes('/api/v1/admin/corridors/NG-USD')) {
        return Promise.resolve(jsonResponse({ data: DETAIL }))
      }
      if (url.includes('/api/v1/admin/corridors')) {
        return Promise.resolve(jsonResponse({ data: CORRIDORS, page: PAGE }))
      }
      return Promise.resolve(jsonResponse({ data: {} }))
    })
  }

  it('lists corridors via E126 with jurisdictions, assets and currencies', async () => {
    mockCorridors()
    renderWithRouter(<Corridors />, '/corridors')
    await waitFor(() => expect(screen.getByText('NG-USD')).toBeInTheDocument())
    const calls = fetchMock.mock.calls.map(([url]) => url as string)
    expect(calls.some((url) => url.includes('/api/v1/admin/corridors?page=1'))).toBe(true)
    expect(screen.getByText('NG')).toBeInTheDocument()
    expect(screen.getByText('US')).toBeInTheDocument()
    expect(screen.getByText('USDC')).toBeInTheDocument()
  })

  it('a planned corridor displays as planned, never as live', async () => {
    mockCorridors()
    renderWithRouter(<Corridors />, '/corridors')
    await waitFor(() => expect(screen.getByText('NG-USD')).toBeInTheDocument())
    expect(screen.getByText('planned — not live')).toBeInTheDocument()
    expect(screen.queryByText('live')).not.toBeInTheDocument()
  })

  it('detail shows the full field set plus the rail-to-corridor mapping (E127/E131)', async () => {
    mockCorridors()
    const user = userEvent.setup()
    renderWithRouter(<Corridors />, '/corridors')
    await waitFor(() => expect(screen.getByText('NG-USD')).toBeInTheDocument())
    await user.click(screen.getByText('View detail'))
    await waitFor(() => expect(screen.getByText('Rails serving this corridor')).toBeInTheDocument())
    expect(screen.getByText('NGN/USD quote')).toBeInTheDocument()
    expect(screen.getByText('Travel Rule required above threshold')).toBeInTheDocument()
    expect(screen.getByText('T+0')).toBeInTheDocument()
    expect(screen.getAllByText('circle')).toHaveLength(3)
  })

  it('no activation or suspension controls exist in A2', async () => {
    mockCorridors()
    renderWithRouter(<Corridors />, '/corridors')
    await waitFor(() => expect(screen.getByText('NG-USD')).toBeInTheDocument())
    expect(screen.queryByRole('button', { name: /activate/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /suspend/i })).not.toBeInTheDocument()
    expect(screen.getByText(/Read-only in Phase A2/)).toBeInTheDocument()
  })

  it('shows the empty and 403 states', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ data: [], page: { page: 1, pageSize: 25, totalItems: 0, totalPages: 0 } }))
    const { unmount } = renderWithRouter(<Corridors />, '/corridors')
    await waitFor(() => expect(screen.getByText('No corridors match')).toBeInTheDocument())
    unmount()

    fetchMock.mockResolvedValue(errorResponse('insufficient role', 'Admin Console requires the admin role', 403))
    renderWithRouter(<Corridors />, '/corridors')
    await waitFor(() => expect(screen.getByText('Access denied')).toBeInTheDocument())
  })
})
