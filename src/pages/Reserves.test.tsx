import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { configure, screen, waitFor } from '@testing-library/react'

// Slow shared-CPU runner: the default 1s waitFor flakes on first paint
// (vitest.config already gives interaction tests a 15s testTimeout).
configure({ asyncUtilTimeout: 10000 })
import userEvent from '@testing-library/user-event'
import Reserves from './Reserves'
import {
  errorResponse,
  installFetchMock,
  jsonResponse,
  renderWithRouter,
} from '../test-helpers'

const ATTESTATIONS = [
  {
    attestationId: 'att_1',
    assetId: 'asset_ngn',
    currency: 'NGN',
    ratio: '1.02',
    reserveMinor: 102000000,
    liabilityMinor: 100000000,
    verifier: 'auditor_1',
    status: 'verified',
    verifiedAt: '2026-12-04T07:00:00Z',
  },
]

const RATIO = {
  assetId: 'asset_ngn',
  ratio: '1.02',
  reserveMinor: 102000000,
  liabilityMinor: 100000000,
  currency: 'NGN',
  verifiedAt: '2026-12-04T07:00:00Z',
}

describe('Reserves & attestations (A12)', () => {
  let fetchMock: ReturnType<typeof vi.fn>

  beforeEach(() => {
    fetchMock = installFetchMock()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  it('lists attestations via E46 with ratio, reserves and liabilities', async () => {
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/api/v1/reserves/attestations')) {
        return Promise.resolve(jsonResponse({ data: ATTESTATIONS }))
      }
      return Promise.resolve(jsonResponse({ data: RATIO }))
    })
    renderWithRouter(<Reserves />, '/treasury/reserves')
    await waitFor(() => expect(screen.getByText('att_1')).toBeInTheDocument())
    expect(screen.getByText('1.02')).toBeInTheDocument()
    expect(screen.getByText('NGN 1,020,000.00')).toBeInTheDocument()
    expect(screen.getByText('NGN 1,000,000.00')).toBeInTheDocument()
  })

  it('checks the ratio per asset via E48', async () => {
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/api/v1/reserves/ratios/asset_ngn')) {
        return Promise.resolve(jsonResponse({ data: RATIO }))
      }
      return Promise.resolve(jsonResponse({ data: ATTESTATIONS }))
    })
    const user = userEvent.setup()
    renderWithRouter(<Reserves />, '/treasury/reserves')
    await waitFor(() => expect(screen.getByText('att_1')).toBeInTheDocument())
    await user.click(screen.getByLabelText('Asset ID'))
    await user.paste('asset_ngn')
    await user.click(screen.getByText('Check ratio'))
    await waitFor(() => {
      const calls = fetchMock.mock.calls.map(([url]) => url as string)
      expect(calls.some((url) => url.includes('/api/v1/reserves/ratios/asset_ngn'))).toBe(true)
    })
  })

  it('verify is confirm-gated and posts E47', async () => {
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/api/v1/reserves/verify') && init?.method === 'POST') {
        return Promise.resolve(jsonResponse({ data: { ok: true } }))
      }
      return Promise.resolve(jsonResponse({ data: ATTESTATIONS }))
    })
    const user = userEvent.setup()
    renderWithRouter(<Reserves />, '/treasury/reserves')
    await waitFor(() => expect(screen.getByText('att_1')).toBeInTheDocument())
    await user.click(screen.getByText('Review & verify'))
    await user.click(screen.getByText('Confirm verification'))
    await waitFor(() => expect(screen.getByText('Reserve verification requested.')).toBeInTheDocument())
    const calls = fetchMock.mock.calls.map(([url]) => url as string)
    expect(calls.some((url) => url.includes('/api/v1/reserves/verify'))).toBe(true)
  })

  it('shows the empty and 403 states', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ data: [] }))
    const { unmount } = renderWithRouter(<Reserves />, '/treasury/reserves')
    await waitFor(() => expect(screen.getByText('No attestations yet')).toBeInTheDocument())
    unmount()

    fetchMock.mockResolvedValue(errorResponse('insufficient role', 'Admin Console requires the admin role', 403))
    renderWithRouter(<Reserves />, '/treasury/reserves')
    await waitFor(() => expect(screen.getByText('Access denied')).toBeInTheDocument())
  })
})
