import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { configure, screen, waitFor } from '@testing-library/react'

// Slow shared-CPU runner: the default 1s waitFor flakes on first paint
// (vitest.config already gives interaction tests a 15s testTimeout).
configure({ asyncUtilTimeout: 10000 })
import userEvent from '@testing-library/user-event'
import Policy from './Policy'
import {
  errorResponse,
  installFetchMock,
  jsonResponse,
  renderWithRouter,
} from '../test-helpers'

const PAGE = { page: 1, pageSize: 25, totalItems: 0, totalPages: 0 }

const POLICY = [
  {
    policyId: 'pol_1',
    name: 'Settlement limits',
    description: 'Per-institution settlement caps',
    version: 'v3',
    effectiveFrom: '2026-11-15T00:00:00Z',
    limits: [
      { scope: 'institution', institutionId: 'inst_a', currency: 'NGN', maxAmountMinor: 50000000, minAmountMinor: 1000 },
    ],
  },
]

const RISK_LIMITS = [
  { limitId: 'rl_1', institutionId: 'inst_a', currency: 'NGN', maxAmountMinor: 50000000 },
]

const CREATED = {
  id: 'cr_2',
  kind: 'policy',
  targetId: 'pol_1',
  proposedChange: { maxAmountMinor: 75000000 },
  reason: 'raise the cap for inst_a',
  status: 'pending',
  createdAt: '2026-12-04T20:12:00Z',
}

describe('Policy & limits (A14)', () => {
  let fetchMock: ReturnType<typeof vi.fn>

  beforeEach(() => {
    fetchMock = installFetchMock()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  function mockPolicy() {
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/api/v1/admin/change-requests') && init?.method === 'POST') {
        return Promise.resolve(jsonResponse({ data: CREATED }))
      }
      if (url.includes('/api/v1/admin/change-requests')) {
        return Promise.resolve(jsonResponse({ data: [], page: PAGE }))
      }
      if (url.includes('/api/v1/admin/policy')) {
        return Promise.resolve(jsonResponse({ data: POLICY }))
      }
      if (url.includes('/api/v1/risk/limits')) {
        return Promise.resolve(jsonResponse({ data: RISK_LIMITS }))
      }
      return Promise.resolve(jsonResponse({ data: [] }))
    })
  }

  it('reads policy rules and limits via E60/E61 with version and effective date', async () => {
    mockPolicy()
    renderWithRouter(<Policy />, '/policy')
    await waitFor(() => expect(screen.getByText('Settlement limits')).toBeInTheDocument())
    expect(screen.getByText('pol_1')).toBeInTheDocument()
    expect(screen.getByText('v3')).toBeInTheDocument()
    // Max appears twice: once in the policy limit row, once in the risk limit row.
    expect(screen.getAllByText('NGN 500,000.00')).toHaveLength(2)
    expect(screen.getByText('NGN 10.00')).toBeInTheDocument()
  })

  it('a policy change request posts E57 as pending and never edits the live rule', async () => {
    mockPolicy()
    const user = userEvent.setup()
    renderWithRouter(<Policy />, '/policy')
    await waitFor(() => expect(screen.getByText('Settlement limits')).toBeInTheDocument())

    await user.click(screen.getByLabelText('Change request target'))
    await user.paste('pol_1')
    await user.click(screen.getByLabelText('Proposed change JSON'))
    await user.paste('{"maxAmountMinor": 75000000}')
    await user.click(screen.getByLabelText('Change request reason'))
    await user.paste('raise the cap for inst_a')
    await user.click(screen.getByText('Review & request change'))
    await user.click(screen.getByText('Confirm request'))

    await waitFor(() => expect(screen.getByText(/Change request cr_2 submitted/)).toBeInTheDocument())
    const mutations = fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST' || init?.method === 'PUT')
    expect(mutations.some(([url]) => (url as string).includes('/api/v1/risk/limits'))).toBe(false)
    expect(mutations.some(([url]) => (url as string).includes('/api/v1/admin/change-requests'))).toBe(true)
  })

  it('shows the 403 state', async () => {
    fetchMock.mockImplementation(() =>
      Promise.resolve(errorResponse('insufficient role', 'Admin Console requires the admin role', 403)),
    )
    renderWithRouter(<Policy />, '/policy')
    await waitFor(() => expect(screen.getByText('Access denied')).toBeInTheDocument())
  })
})
