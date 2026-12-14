import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import Overview from './Overview'
import {
  errorResponse,
  fetchCallsTo,
  installFetchMock,
  jsonResponse,
  renderWithRouter,
} from '../test-helpers'

const OVERVIEW_BODY = {
  settlementsByStatus: { pending: 3, accepted: 2, confirmed: 5, failed: 1, reversed: 0, cancelled: 0 },
  valueByRail: [{ rail: 'swift', currency: 'NGN', amountMinor: 125000 }],
  valueByCorridor: [{ corridor: 'NG-KE', currency: 'NGN', amountMinor: 50000 }],
  openBreaks: { count: 2, oldestAgeDays: 4 },
  failedEvents: { count: 1 },
  railHealth: { up: 2, down: 0, unknown: 1 },
}

const EXECUTIVE_BODY = {
  dailyVolume: 7000,
  daily: [
    { date: '2026-11-10', volume: 4000, count: 10, success: 10, failed: 0 },
    { date: '2026-11-11', volume: 6000, count: 12, success: 11, failed: 1 },
  ],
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

  function mockOverviewAndExecutive(overview: unknown = OVERVIEW_BODY, executive: unknown = EXECUTIVE_BODY) {
    fetchMock.mockImplementation((input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/api/v1/admin/overview')) {
        return Promise.resolve(jsonResponse({ data: overview }))
      }
      if (url.includes('/api/v1/analytics/executive')) {
        return Promise.resolve(jsonResponse({ data: executive }))
      }
      return Promise.resolve(errorResponse('not found', 'missing', 404))
    })
  }

  it('shows skeletons, then KPI metrics linked to lists', async () => {
    mockOverviewAndExecutive()
    renderWithRouter(<Overview />)
    expect(screen.getByLabelText('Loading metrics')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByText('Confirmed')).toBeInTheDocument())

    const confirmed = screen.getByText('Confirmed').closest('a')
    expect(confirmed).toHaveAttribute('href', '/settlements?status=confirmed')
    expect(screen.getByText('By status')).toBeInTheDocument()
    expect(screen.getByText('Settlement volume')).toBeInTheDocument()
    expect(screen.getByText('NGN 1,250.00')).toBeInTheDocument()
    expect(screen.getByText('NGN 500.00')).toBeInTheDocument()
    expect(screen.getByText('Open breaks').closest('a')).toHaveAttribute('href', '/reconciliation')
    expect(screen.getByText('Rail health').closest('a')).toHaveAttribute('href', '/rails')
    expect(fetchCallsTo(fetchMock, '/api/v1/admin/overview')).toHaveLength(1)
    expect(fetchCallsTo(fetchMock, '/api/v1/analytics/executive')).toHaveLength(1)
  })

  it('renders horizontal status bars linked to filtered lists', async () => {
    mockOverviewAndExecutive()
    renderWithRouter(<Overview />)
    await waitFor(() => expect(screen.getByText('By status')).toBeInTheDocument())

    const byStatus = screen.getByText('By status').closest('section')
    expect(byStatus).not.toBeNull()
    expect(within(byStatus as HTMLElement).getByRole('link', { name: /failed/i })).toHaveAttribute(
      'href',
      '/settlements?status=failed',
    )

    const byRail = screen.getByText('Value by rail').closest('section')
    expect(within(byRail as HTMLElement).getByRole('link', { name: /swift/i })).toHaveAttribute(
      'href',
      '/settlements?rail=swift',
    )

    const byCorridor = screen.getByText('Value by corridor').closest('section')
    expect(within(byCorridor as HTMLElement).getByRole('link', { name: /NG-KE/i })).toHaveAttribute(
      'href',
      '/settlements?corridor=NG-KE',
    )
  })

  it('renders unavailable — never a fake zero — for figures with no backend source', async () => {
    mockOverviewAndExecutive({ settlementsByStatus: { pending: 3 } })
    renderWithRouter(<Overview />)
    await waitFor(() => expect(screen.getByText('By status')).toBeInTheDocument())
    expect(screen.getAllByText('unavailable').length).toBeGreaterThan(0)
    expect(screen.queryByText('NGN 0.00')).not.toBeInTheDocument()
  })

  it('falls back to analytics when E01 is unavailable and labels the source', async () => {
    fetchMock.mockImplementation((input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/api/v1/admin/overview')) {
        return Promise.resolve(errorResponse('unavailable', 'down', 503))
      }
      if (url.includes('/api/v1/analytics/executive') || url.includes('/api/v1/analytics/settlement')) {
        return Promise.resolve(
          jsonResponse({
            data: {
              ...EXECUTIVE_BODY,
              settlementsByStatus: OVERVIEW_BODY.settlementsByStatus,
              openBreaks: OVERVIEW_BODY.openBreaks,
              failedEvents: OVERVIEW_BODY.failedEvents,
              railHealth: OVERVIEW_BODY.railHealth,
              valueByRail: OVERVIEW_BODY.valueByRail,
              valueByCorridor: OVERVIEW_BODY.valueByCorridor,
            },
          }),
        )
      }
      return Promise.resolve(errorResponse('not found', 'missing', 404))
    })
    renderWithRouter(<Overview />)
    await waitFor(() =>
      expect(screen.getByText(/Overview source: analytics fallback/i)).toBeInTheDocument(),
    )
    expect(screen.getByText('Confirmed')).toBeInTheDocument()
  })

  it('shows series unavailable when executive daily fails after overview succeeds', async () => {
    fetchMock.mockImplementation((input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/api/v1/admin/overview')) {
        return Promise.resolve(jsonResponse({ data: OVERVIEW_BODY }))
      }
      if (url.includes('/api/v1/analytics/executive')) {
        return Promise.resolve(errorResponse('unavailable', 'down', 503))
      }
      return Promise.resolve(errorResponse('not found', 'missing', 404))
    })
    renderWithRouter(<Overview />)
    await waitFor(() => expect(screen.getByText(/Daily series unavailable/i)).toBeInTheDocument())
  })

  it('renders unavailable (no crash) when every overview field is null', async () => {
    // Regression 2026-12-14: backend sent railHealth: null and the page
    // crashed reading `.up`, white-screening the dashboard.
    mockOverviewAndExecutive(
      {
        settlementsByStatus: null,
        valueByRail: null,
        valueByCorridor: null,
        openBreaks: null,
        failedEvents: null,
        railHealth: null,
      },
      { dailyVolume: null, daily: null },
    )
    renderWithRouter(<Overview />)
    await waitFor(() => expect(screen.getByText('Rail health')).toBeInTheDocument())
    expect(screen.getAllByText('unavailable').length).toBeGreaterThan(0)
  })

  it('does not fall back on 403', async () => {
    fetchMock.mockResolvedValue(
      errorResponse('insufficient role', 'Admin Console requires the admin role', 403),
    )
    renderWithRouter(<Overview />)
    await waitFor(() => expect(screen.getByText('Access denied')).toBeInTheDocument())
    expect(fetchCallsTo(fetchMock, '/api/v1/analytics/executive')).toHaveLength(0)
  })
})
