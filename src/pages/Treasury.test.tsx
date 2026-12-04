import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { configure, screen, waitFor } from '@testing-library/react'

// Slow shared-CPU runner: the default 1s waitFor flakes on first paint
// (vitest.config already gives interaction tests a 15s testTimeout).
configure({ asyncUtilTimeout: 10000 })
import Treasury from './Treasury'
import {
  errorResponse,
  installFetchMock,
  jsonResponse,
  lastFetchCall,
  renderWithRouter,
} from '../test-helpers'

const TREASURY = {
  positions: [
    { accountId: 'acct_t1', institutionId: 'inst_a', currency: 'NGN', availableMinor: 5000000, reservedMinor: 100000, creditLineMinor: 10000000 },
    { accountId: 'acct_t2', institutionId: 'inst_a', currency: 'USD', availableMinor: null, reservedMinor: null, creditLineMinor: null },
  ],
  movements: [
    { movementId: 'mv_1', type: 'fund', amountMinor: 1000000, currency: 'NGN', journalId: 'jrn_1', status: 'completed', createdAt: '2026-12-04T08:00:00Z' },
    { movementId: 'mv_2', type: 'transfer', amountMinor: 250000, currency: 'NGN', journalId: null, status: 'completed', createdAt: '2026-12-04T09:00:00Z' },
  ],
  exposure: { totalExposureMinor: 6000000, currency: 'NGN' },
}

describe('Treasury & liquidity (A11)', () => {
  let fetchMock: ReturnType<typeof vi.fn>

  beforeEach(() => {
    fetchMock = installFetchMock()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  it('shows prefunded balances and funding movements via E45', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ data: TREASURY }))
    renderWithRouter(<Treasury />, '/treasury')
    await waitFor(() => expect(screen.getByText('acct_t1')).toBeInTheDocument())
    expect(lastFetchCall(fetchMock).url).toContain('/api/v1/admin/treasury')
    expect(screen.getByText('NGN 50,000.00')).toBeInTheDocument()
    expect(screen.getByText('NGN 10,000.00')).toBeInTheDocument()
    expect(screen.getByText('mv_1')).toBeInTheDocument()
    // A movement with a journal links to it.
    expect(screen.getByText('jrn_1')).toBeInTheDocument()
  })

  it('a movement with no journal link shows "unlinked — investigate", never as funded', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ data: TREASURY }))
    renderWithRouter(<Treasury />, '/treasury')
    await waitFor(() => expect(screen.getByText('mv_2')).toBeInTheDocument())
    expect(screen.getByText('unlinked — investigate')).toBeInTheDocument()
  })

  it('funding actions are read-only in A2 — no fund or transfer button exists', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ data: TREASURY }))
    renderWithRouter(<Treasury />, '/treasury')
    await waitFor(() => expect(screen.getByText('acct_t1')).toBeInTheDocument())
    expect(screen.queryByRole('button', { name: /^fund$/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^transfer$/i })).not.toBeInTheDocument()
    expect(screen.getByText(/Read-only in Phase A2/)).toBeInTheDocument()
  })

  it('shows the 403 state', async () => {
    fetchMock.mockResolvedValue(errorResponse('insufficient role', 'Admin Console requires the admin role', 403))
    renderWithRouter(<Treasury />, '/treasury')
    await waitFor(() => expect(screen.getByText('Access denied')).toBeInTheDocument())
  })
})
