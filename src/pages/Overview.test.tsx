import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import Overview from './Overview'
import {
  errorResponse,
  fetchCallsTo,
  installFetchMock,
  jsonResponse,
  renderWithRouter,
  GATEWAY,
} from '../test-helpers'

const OVERVIEW_BODY = {
  settlementsByStatus: { pending: 3, accepted: 2, confirmed: 5, failed: 1, reversed: 0, cancelled: 0 },
  valueByRail: [{ rail: 'swift', currency: 'NGN', amountMinor: 125000 }],
  valueByCorridor: [{ corridor: 'NG-KE', currency: 'NGN', amountMinor: 50000 }],
  openBreaks: { count: 2, oldestAgeDays: 4 },
  failedEvents: { count: 1 },
  railHealth: { up: 2, down: 0, unknown: 1 },
}

describe('Overview (A1)', () => {
  let fetchMock: ReturnType<typeof vi.fn>

  beforeEach(() => {
    fetchMock = installFetchMock()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  it('shows a loading state, then every figure linked to its list', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ data: OVERVIEW_BODY }))
    renderWithRouter(<Overview />)
    expect(screen.getByText('Loading…')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByText('Settlements by status')).toBeInTheDocument())

    // Every status number links to the filtered settlements list.
    const ones = screen.getAllByRole('link', { name: '1' })
    expect(ones.map((link) => link.getAttribute('href'))).toContain('/settlements?status=failed')
    // Value by rail/corridor render exact minor-unit money, linked.
    expect(screen.getByText('NGN 1,250.00')).toBeInTheDocument()
    expect(screen.getByText('NGN 500.00')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'swift' })).toHaveAttribute('href', '/settlements?rail=swift')
    // Breaks count links to /reconciliation; rail health links to /rails (both count-only until A2).
    expect(screen.getAllByText(/count only until Phase A2/)).toHaveLength(2)
    // Rail health links to /rails (count only until A2).
    expect(screen.getByText(/2 up · 0 down · 1 unknown/)).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect((fetchMock.mock.calls[0][0] as string)).toBe(`${GATEWAY}/api/v1/admin/overview`)
  })

  it('renders "unavailable" — never a fake zero — for figures with no backend source', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ data: { settlementsByStatus: { pending: 3 } } }))
    renderWithRouter(<Overview />)
    await waitFor(() => expect(screen.getByText('Settlements by status')).toBeInTheDocument())
    // pending present; the other sections have no source.
    expect(screen.getAllByText('unavailable').length).toBeGreaterThan(0)
    expect(screen.queryByText('NGN 0.00')).not.toBeInTheDocument()
  })

  it('falls back to E02/E03 when E01 is unavailable, and says so in the UI', async () => {
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/api/v1/admin/overview')) {
        return Promise.resolve(errorResponse('not found', 'no such route', 404))
      }
      if (url.includes('/api/v1/analytics/executive')) {
        return Promise.resolve(jsonResponse({ data: { settlementsByStatus: { pending: 7 } } }))
      }
      return Promise.resolve(jsonResponse({ data: {} }))
    })
    renderWithRouter(<Overview />)
    await waitFor(() =>
      expect(screen.getByText('Overview source: analytics fallback — E01 unavailable')).toBeInTheDocument(),
    )
    expect(screen.getByText('7')).toBeInTheDocument()
    expect(fetchCallsTo(fetchMock, '/api/v1/analytics/executive').length).toBe(1)
    expect(fetchCallsTo(fetchMock, '/api/v1/analytics/settlement').length).toBe(1)
  })

  it('shows service-unavailable when E01 and the analytics fallback are both down', async () => {
    fetchMock.mockResolvedValue(errorResponse('service unavailable', 'down', 503))
    renderWithRouter(<Overview />)
    await waitFor(() => expect(screen.getByText('Service unavailable')).toBeInTheDocument())
    expect(screen.getByText(/they are not zero/)).toBeInTheDocument()
  })

  it('shows the 403 state with a plain message and no figures', async () => {
    fetchMock.mockResolvedValue(errorResponse('insufficient role', 'Admin Console requires the admin role', 403))
    renderWithRouter(<Overview />)
    await waitFor(() => expect(screen.getByText('Access denied')).toBeInTheDocument())
    expect(screen.queryByText('Settlements by status')).not.toBeInTheDocument()
  })

  it('shows "unavailable" everywhere when E01 returns an empty object — no invented figures', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ data: {} }))
    render(<Overview />)
    await waitFor(() => expect(screen.getByText('Settlements by status')).toBeInTheDocument())
    expect(screen.getAllByText('unavailable').length).toBe(6)
    expect(screen.queryByText(/NGN 0\.00/)).not.toBeInTheDocument()
  })
})
