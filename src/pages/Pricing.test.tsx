import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { configure, screen, waitFor } from '@testing-library/react'

// Slow shared-CPU runner: the default 1s waitFor flakes on first paint
// (vitest.config already gives interaction tests a 15s testTimeout).
configure({ asyncUtilTimeout: 10000 })
import userEvent from '@testing-library/user-event'
import Pricing from './Pricing'
import {
  errorResponse,
  installFetchMock,
  jsonResponse,
  renderWithRouter,
} from '../test-helpers'

const PAGE = { page: 1, pageSize: 25, totalItems: 0, totalPages: 0 }

const FX = [
  {
    pair: 'NGN/USD',
    fromCurrency: 'NGN',
    toCurrency: 'USD',
    rate: '0.00065',
    source: 'sandbox-feed',
    quotedAt: '2026-12-04T20:00:00Z',
    expiresAt: '2099-01-01T00:00:00Z',
  },
  {
    pair: 'NGN/EUR',
    fromCurrency: 'NGN',
    toCurrency: 'EUR',
    rate: '0.00060',
    source: 'sandbox-feed',
    quotedAt: '2026-12-04T19:00:00Z',
    expiresAt: '2026-12-04T19:05:00Z',
  },
]

const FEES = [
  { scheduleId: 'fee_1', name: 'Standard', currency: 'NGN', effectiveFrom: '2026-11-01T00:00:00Z', effectiveTo: null },
]

const ROUTING = [
  { ruleId: 'rt_1', name: 'NG-USD primary', corridor: 'NG-USD', rail: 'circle', priority: 1, condition: 'amount < 1000000', action: 'route:circle' },
]

const CREATED = {
  id: 'cr_1',
  kind: 'fee',
  targetId: 'fee_1',
  proposedChange: { feeBps: 25 },
  reason: 'align with corridor pricing',
  status: 'pending',
  createdAt: '2026-12-04T20:10:00Z',
}

describe('FX, fees & routing (A13)', () => {
  let fetchMock: ReturnType<typeof vi.fn>

  beforeEach(() => {
    fetchMock = installFetchMock()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  function mockPricing() {
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/api/v1/admin/change-requests') && init?.method === 'POST') {
        return Promise.resolve(jsonResponse({ data: CREATED }))
      }
      if (url.includes('/api/v1/admin/change-requests')) {
        return Promise.resolve(jsonResponse({ data: [], page: PAGE }))
      }
      if (url.includes('/api/v1/admin/pricing/fx')) {
        return Promise.resolve(jsonResponse({ data: FX }))
      }
      if (url.includes('/api/v1/fees/schedules')) {
        return Promise.resolve(jsonResponse({ data: FEES }))
      }
      if (url.includes('/api/v1/admin/pricing/routing')) {
        return Promise.resolve(jsonResponse({ data: ROUTING }))
      }
      return Promise.resolve(jsonResponse({ data: [] }))
    })
  }

  it('reads FX, fees and routing via E50/E51/E55 with source and expiry', async () => {
    mockPricing()
    renderWithRouter(<Pricing />, '/pricing')
    await waitFor(() => expect(screen.getByText('NGN/USD')).toBeInTheDocument())
    expect(screen.getByText('0.00065')).toBeInTheDocument()
    expect(screen.getAllByText('sandbox-feed')).toHaveLength(2)
    expect(screen.getByText('fee_1')).toBeInTheDocument()
    expect(screen.getByText('rt_1')).toBeInTheDocument()
  })

  it('a quote past expiry is shown as stale, never as current', async () => {
    mockPricing()
    renderWithRouter(<Pricing />, '/pricing')
    await waitFor(() => expect(screen.getByText('NGN/EUR')).toBeInTheDocument())
    expect(screen.getByText('expired — stale rate, do not use')).toBeInTheDocument()
    expect(screen.getByText('current')).toBeInTheDocument()
  })

  it('a change request posts E57, appears as pending, and never calls a direct live-rule edit', async () => {
    mockPricing()
    const user = userEvent.setup()
    renderWithRouter(<Pricing />, '/pricing')
    await waitFor(() => expect(screen.getByText('NGN/USD')).toBeInTheDocument())

    await user.click(screen.getByLabelText('Change request target'))
    await user.paste('fee_1')
    await user.click(screen.getByLabelText('Proposed change JSON'))
    await user.paste('{"feeBps": 25}')
    await user.click(screen.getByLabelText('Change request reason'))
    await user.paste('align with corridor pricing')
    await user.click(screen.getByText('Review & request change'))
    await user.click(screen.getByText('Confirm request'))

    await waitFor(() => expect(screen.getByText(/Change request cr_1 submitted/)).toBeInTheDocument())
    expect(screen.getByText(/The live rule is unchanged/)).toBeInTheDocument()
    const calls = fetchMock.mock.calls.map(([url]) => url as string)
    expect(calls.some((url) => url.includes('/api/v1/admin/change-requests'))).toBe(true)
    // No direct live-rule edit: never PUT /risk/limits (E62), never POST
    // /fees/schedules (E63). (GET /fees/schedules is the read, E51.)
    const mutations = fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST' || init?.method === 'PUT')
    expect(mutations.some(([url]) => (url as string).includes('/api/v1/risk/limits'))).toBe(false)
    expect(mutations.some(([url]) => (url as string).includes('/api/v1/fees/schedules'))).toBe(false)
  })

  it('shows the 403 state', async () => {
    fetchMock.mockImplementation(() =>
      Promise.resolve(errorResponse('insufficient role', 'Admin Console requires the admin role', 403)),
    )
    renderWithRouter(<Pricing />, '/pricing')
    await waitFor(() => expect(screen.getByText('Access denied')).toBeInTheDocument())
  })
})
