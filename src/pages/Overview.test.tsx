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
      if (
        url.includes('/api/v1/admin/settlements') ||
        url.includes('/api/v1/admin/approvals') ||
        url.includes('/api/v1/admin/alerts') ||
        url.includes('/api/v1/admin/audit') ||
        url.includes('/api/v1/admin/users')
      ) {
        return Promise.resolve(
          jsonResponse({ data: [], page: { page: 1, pageSize: 6, totalItems: 0, totalPages: 0 } }),
        )
      }
      if (url.includes('/api/v1/admin/health')) return Promise.resolve(jsonResponse({ data: { services: [], gateway: { status: 'ok' } } }))
      if (url.includes('/api/v1/admin/institutions') || url.includes('/api/v1/admin/rails')) {
        return Promise.resolve(jsonResponse({ data: [] }))
      }
      if (url.includes('/api/v1/admin/treasury')) {
        return Promise.resolve(jsonResponse({ data: { positions: [] } }))
      }
      return Promise.resolve(errorResponse('not found', 'missing', 404))
    })
  }

  it('shows skeletons, then KPI metrics linked to lists', async () => {
    mockOverviewAndExecutive()
    renderWithRouter(<Overview />)
    expect(screen.getByLabelText('Loading metrics')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByText('Completed settlements')).toBeInTheDocument())

    const confirmed = screen.getByText('Completed settlements').closest('a')
    expect(confirmed).toHaveAttribute('href', '/settlements?status=confirmed')
    expect(screen.getByText('Settlements by status')).toBeInTheDocument()
    expect(screen.getByText('Settlement volume by day')).toBeInTheDocument()
    // Founder walk: horizontal gap was fine, cards were choked
    // vertically — row gap is larger than the column gap.
    const grid = screen.getByTestId('overview-grid')
    expect(grid.className).toContain('gap-x-6')
    expect(grid.className).toContain('gap-y-8')
    expect(grid.className).toContain('md:gap-y-10')
    expect(screen.getByText('NGN 1,250.00')).toBeInTheDocument()
    expect(screen.getByText('NGN 500.00')).toBeInTheDocument()
    expect(screen.getByText(/Open breaks: 2/).closest('a')).toHaveAttribute('href', '/reconciliation')
    expect(within(screen.getByText('Rail health').closest('section') as HTMLElement).getByRole('link', { name: /view all/i })).toHaveAttribute('href', '/rails')
    expect(fetchCallsTo(fetchMock, '/api/v1/admin/overview')).toHaveLength(1)
    expect(fetchCallsTo(fetchMock, '/api/v1/analytics/executive')).toHaveLength(1)
  })

  it('settled volume today comes from the BFF today block, per currency', async () => {
    mockOverviewAndExecutive(
      {
        ...OVERVIEW_BODY,
        today: {
          date: '2026-12-23',
          timezone: 'UTC',
          settlements: 4,
          settledCount: 3,
          settledVolumeByCurrency: [
            { currency: 'NGN', amountMinor: 125000 },
            { currency: 'USD', amountMinor: 5000 },
          ],
          source: 'settlement-engine',
        },
      },
      { dailyVolume: 0, daily: [] },
    )
    renderWithRouter(<Overview />)
    await waitFor(() =>
      expect(screen.getAllByText('NGN 1,250.00 · USD 50.00').length).toBeGreaterThan(0),
    )
    expect(screen.getByText('3 settled · 4 today (UTC)')).toBeInTheDocument()
  })

  it('uses BFF-embedded analyticsExecutive without the direct analytics proxy', async () => {
    // Direct proxy fails; embedded figures must still render.
    fetchMock.mockImplementation((input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/api/v1/analytics/executive')) {
        return Promise.resolve(errorResponse('unavailable', 'down', 502))
      }
      if (url.includes('/api/v1/admin/overview')) {
        return Promise.resolve(
          jsonResponse({
            data: {
              ...OVERVIEW_BODY,
              analyticsExecutive: { ...EXECUTIVE_BODY, settlementSuccessRate: 83.3 },
            },
          }),
        )
      }
      if (url.includes('/api/v1/admin/health')) return Promise.resolve(jsonResponse({ data: { services: [], gateway: { status: 'ok' } } }))
      if (url.includes('/api/v1/admin/institutions') || url.includes('/api/v1/admin/rails')) {
        return Promise.resolve(jsonResponse({ data: [] }))
      }
      if (url.includes('/api/v1/admin/treasury')) {
        return Promise.resolve(jsonResponse({ data: { positions: [] } }))
      }
      return Promise.resolve(
        jsonResponse({ data: [], page: { page: 1, pageSize: 6, totalItems: 0, totalPages: 0 } }),
      )
    })
    renderWithRouter(<Overview />)
    await waitFor(() => expect(screen.getByText('83.3%')).toBeInTheDocument())
    expect(screen.getAllByText('7,000').length).toBeGreaterThan(0)
    expect(fetchCallsTo(fetchMock, '/api/v1/analytics/executive')).toHaveLength(0)
  })

  it('renders horizontal status bars linked to filtered lists', async () => {
    mockOverviewAndExecutive()
    renderWithRouter(<Overview />)
    await waitFor(() => expect(screen.getByText('Settlements by status')).toBeInTheDocument())

    const byStatus = screen.getByText('Settlements by status').closest('section')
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
    await waitFor(() => expect(screen.getByText('Settlements by status')).toBeInTheDocument())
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
    await waitFor(() => expect(screen.getByText('Completed settlements')).toBeInTheDocument())
    expect(screen.queryByText(/analytics fallback/i)).not.toBeInTheDocument()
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

  it('renders every grid panel from its real endpoint, names first', async () => {
    const list = (items: unknown[], totalItems = items.length) =>
      jsonResponse({ data: items, page: { page: 1, pageSize: 6, totalItems, totalPages: 1 } })
    fetchMock.mockImplementation((input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/api/v1/admin/overview')) return Promise.resolve(jsonResponse({ data: OVERVIEW_BODY }))
      if (url.includes('/api/v1/analytics/executive'))
        return Promise.resolve(jsonResponse({ data: { ...EXECUTIVE_BODY, settlementSuccessRate: 0.986 } }))
      if (url.includes('/api/v1/admin/institutions'))
        return Promise.resolve(jsonResponse({ data: [{ id: 'inst-1', name: 'Atlas Payments Ltd', status: 'active' }] }))
      if (url.includes('/api/v1/admin/settlements') && url.includes('status=failed'))
        return Promise.resolve(list([{ id: 'stl-failed-1', institutionId: 'inst-1', rail: 'swift', corridor: 'NG-KE', amountMinor: 980050, currency: 'USD', status: 'failed', createdAt: '2026-12-14T09:00:00Z' }]))
      if (url.includes('/api/v1/admin/settlements'))
        return Promise.resolve(list([{ id: 'stl-1', institutionId: 'inst-1', rail: 'swift', corridor: 'NG-KE', amountMinor: 4825000, currency: 'USD', status: 'confirmed', createdAt: '2026-12-14T09:42:00Z' }]))
      if (url.includes('/api/v1/admin/approvals'))
        return Promise.resolve(list([{ approvalId: 'ap-1', action: 'treasury.transfer', actionLabel: 'Treasury Transfer Approval', targetType: 'treasury', targetId: 'inst-1', makerId: 'maker-1', status: 'PENDING', reason: 'fund', createdAt: '2026-12-14T09:18:00Z', expiresAt: '2026-12-15T09:18:00Z', requiredSignoffs: 1, decisions: [] }], 1))
      if (url.includes('/api/v1/admin/alerts'))
        return Promise.resolve(list([{ id: 'al-1', title: 'Settlement rail degraded', severity: 'critical', status: 'open', source: 'settlement-engine', createdAt: '2026-12-14T08:57:00Z' }]))
      if (url.includes('/api/v1/admin/health'))
        return Promise.resolve(jsonResponse({ data: { services: [{ name: 'api-gateway', status: 'up' }], gateway: { status: 'ok' } } }))
      if (url.includes('/api/v1/admin/treasury'))
        return Promise.resolve(jsonResponse({ data: { positions: [{ currency: 'USD', availableMinor: 84230000, reservedMinor: 120000 }] } }))
      if (url.includes('/api/v1/admin/rails'))
        return Promise.resolve(jsonResponse({ data: [{ rail: 'stellar-testnet', corridors: [{ corridor: 'NG-KE', environment: 'testnet', health: 'up', getStatus: 'live', credential: { present: true }, goLiveGate: 'sandbox' }] }] }))
      if (url.includes('/api/v1/admin/audit'))
        return Promise.resolve(list([{ recordId: 'aud-1', actorId: 'user-9', actorRole: 'admin', action: 'institution.suspend', targetType: 'institution', targetId: 'inst-1', result: 'approved', createdAt: '2026-12-14T09:31:00Z' }]))
      if (url.includes('/api/v1/admin/users')) return Promise.resolve(list([]))
      return Promise.resolve(errorResponse('not found', 'missing', 404))
    })
    renderWithRouter(<Overview />)
    // Institution name leads, not the raw ID; status is a semantic pill.
    expect((await screen.findAllByText('Atlas Payments Ltd')).length).toBeGreaterThan(0)
    // Success rate is derived from the by-status population
    // (5 completed of 5 + 1 failed), denominator labelled — not
    // the analytics 98.6% whose denominator was never stated.
    expect(screen.getByText('83.3%')).toBeInTheDocument()
    expect(screen.getByText('5 completed of 6 completed + failed settlements')).toBeInTheDocument()
    expect(screen.getByText('Treasury Transfer Approval')).toBeInTheDocument()
    expect(screen.getByText('Settlement rail degraded')).toBeInTheDocument()
    expect(screen.getByText('USD 842,300.00')).toBeInTheDocument()
    expect(screen.getByText(/USD 1,200\.00 reserved/)).toBeInTheDocument()
    expect(screen.getByText('Stellar Testnet')).toBeInTheDocument()
    expect(screen.getByText('Institution suspension')).toBeInTheDocument()
    expect(screen.getByText('Recent settlements')).toBeInTheDocument()
    expect(screen.getByText('Failed settlements')).toBeInTheDocument()
    expect(screen.getByText('Liquidity — your institution')).toBeInTheDocument()
    expect(screen.getByText('Recent audit activity')).toBeInTheDocument()
  })

  it('does not fall back on 403', async () => {
    fetchMock.mockResolvedValue(
      errorResponse('insufficient role', 'Admin Console requires the admin role', 403),
    )
    renderWithRouter(<Overview />)
    await waitFor(() => expect(screen.getByText('Access denied')).toBeInTheDocument())
    expect(fetchCallsTo(fetchMock, '/api/v1/analytics/executive')).toHaveLength(0)
  })

  it('overview error ends loading instead of skeleton forever', async () => {
    fetchMock.mockImplementation((input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/api/v1/admin/overview')) return Promise.resolve(errorResponse('forbidden', 'no', 403))
      return Promise.resolve(jsonResponse({ data: [], page: { page: 1, pageSize: 6, totalItems: 0, totalPages: 0 } }))
    })
    renderWithRouter(<Overview />)
    await waitFor(() => expect(screen.queryByLabelText('Loading metrics')).not.toBeInTheDocument())
  })

  it('hides XXX, names rails, and records unknown audit actors honestly', async () => {
    const list = (items: unknown[]) =>
      jsonResponse({ data: items, page: { page: 1, pageSize: 6, totalItems: items.length, totalPages: 1 } })
    fetchMock.mockImplementation((input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/api/v1/admin/overview'))
        return Promise.resolve(jsonResponse({ data: {
          ...OVERVIEW_BODY,
          valueByCorridor: [{ corridor: 'NGN-USD', currency: 'XXX', amountMinor: 10000 }],
          valueByRail: [{ rail: 'xrpl', currency: 'USD', amountMinor: 500 }],
        } }))
      if (url.includes('/api/v1/analytics/executive'))
        return Promise.resolve(jsonResponse({ data: { ...EXECUTIVE_BODY, settlementSuccessRate: 0.601 } }))
      if (url.includes('/api/v1/admin/rails'))
        return Promise.resolve(jsonResponse({ data: [{ rail: 'xrpl', corridors: [] }] }))
      if (url.includes('/api/v1/admin/audit'))
        return Promise.resolve(list([{ recordId: 'a1', actorId: '', action: 'issuer.access.denied', result: 'denied', createdAt: '2026-12-16T00:10:00Z' }]))
      if (url.includes('/api/v1/admin/treasury'))
        return Promise.resolve(jsonResponse({ data: { positions: [{ currency: 'USD', availableMinor: 3002200, reservedMinor: 0 }] } }))
      return Promise.resolve(list([]))
    })
    renderWithRouter(<Overview />)
    expect(await screen.findByText('Settled volume today')).toBeInTheDocument()
    expect(screen.getByText('Success rate')).toBeInTheDocument()
    expect(screen.getByText(/currency not reported/)).toBeInTheDocument()
    expect(screen.queryByText(/XXX/)).not.toBeInTheDocument()
    expect(screen.getAllByText('XRPL').length).toBeGreaterThan(0)
    expect(screen.getByText('No corridors configured')).toBeInTheDocument()
    expect(screen.getByText('Not recorded')).toBeInTheDocument()
    expect(screen.queryByText(/\d+ ms/)).not.toBeInTheDocument()
    expect(screen.queryByText(/Last updated: never/)).not.toBeInTheDocument()
  })
})

describe('Overview pending KYB definition', () => {
  let fetchMock: ReturnType<typeof vi.fn>
  beforeEach(() => { fetchMock = installFetchMock() })
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

  it('sums pending + waiting + additional-info from kybByStatus, matching Institutions/KYB-KYC', async () => {
    const overview = {
      ...OVERVIEW_BODY,
      counts: {
        institutions: 20,
        // kybPending alone (2) would disagree with the other surfaces.
        kybPending: 2,
        kybByStatus: { pending: 2, waiting: 3, additional_info_required: 4, approved: 11 },
        corridors: 3,
        network: 4,
        rails: 2,
      },
    }
    fetchMock.mockImplementation((input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/api/v1/admin/overview')) return Promise.resolve(jsonResponse({ data: overview }))
      if (url.includes('/api/v1/analytics/executive')) return Promise.resolve(jsonResponse({ data: EXECUTIVE_BODY }))
      if (url.includes('/api/v1/admin/health')) return Promise.resolve(jsonResponse({ data: { services: [], gateway: { status: 'ok' } } }))
      if (url.includes('/api/v1/admin/treasury')) return Promise.resolve(jsonResponse({ data: { positions: [] } }))
      return Promise.resolve(jsonResponse({ data: [], page: { page: 1, pageSize: 6, totalItems: 0, totalPages: 0 } }))
    })
    renderWithRouter(<Overview />)
    await waitFor(() => expect(screen.getByText('9 waiting for a KYB decision')).toBeInTheDocument())
    expect(screen.queryByText('2 waiting for a KYB decision')).not.toBeInTheDocument()
  })
})

describe('Overview compact cards + plain audit (seal25)', () => {
  let fetchMock: ReturnType<typeof vi.fn>
  beforeEach(() => { fetchMock = installFetchMock() })
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

  it('Pending approvals and Value by rail size to content; no all-time/scope wording; audit is name-first plain', async () => {
    const list = (items: unknown[]) =>
      jsonResponse({ data: items, page: { page: 1, pageSize: 6, totalItems: items.length, totalPages: 1 } })
    fetchMock.mockImplementation((input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/api/v1/admin/overview')) return Promise.resolve(jsonResponse({ data: OVERVIEW_BODY }))
      if (url.includes('/api/v1/analytics/executive')) return Promise.resolve(jsonResponse({ data: EXECUTIVE_BODY }))
      if (url.includes('/api/v1/admin/audit'))
        return Promise.resolve(list([
          { recordId: 'a1', actorId: '3ebc7f73-1234-4abc-9def-0123456789ab', actorRole: 'offline_access', action: 'offline_access', targetType: 'institution', targetId: '9f8e7d6c-1234-4abc-9def-0123456789ab', result: 'approved', createdAt: '2026-12-14T09:31:00Z' },
          { recordId: 'a2', actorId: 'ada@example.com', actorRole: 'admin', action: 'institution.suspend', targetType: 'institution', targetId: 'inst-1', result: 'approved', createdAt: '2026-12-14T09:32:00Z' },
        ]))
      if (url.includes('/api/v1/admin/institutions'))
        return Promise.resolve(jsonResponse({ data: [{ id: 'inst-1', name: 'Atlas Payments Ltd', status: 'active' }] }))
      if (url.includes('/api/v1/admin/health')) return Promise.resolve(jsonResponse({ data: { services: [], gateway: { status: 'ok' } } }))
      if (url.includes('/api/v1/admin/treasury')) return Promise.resolve(jsonResponse({ data: { positions: [] } }))
      return Promise.resolve(list([]))
    })
    renderWithRouter(<Overview />)
    const approvals = await screen.findByText('Pending approvals')
    const approvalsCard = approvals.closest('section') as HTMLElement
    // Compact: natural height, not stretched to the taller neighbour.
    expect(approvalsCard.className).toContain('h-auto')
    expect(approvalsCard.className).toContain('self-start')
    expect(within(approvalsCard).getByText('Nothing waiting for a checker.').className).not.toContain('min-h-24')
    const railCard = screen.getByText('Value by rail').closest('section') as HTMLElement
    expect(railCard.className).toContain('h-auto')
    expect(railCard.className).toContain('self-start')
    // No all-time / scope descriptive wording anywhere.
    expect(screen.queryByText(/all time/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/all pending|all sources|whole platform|all corridors|all integrations/i)).not.toBeInTheDocument()
    // Audit: plain labels, name first, no raw internal role, no truncated ID.
    const auditCard = screen.getByText('Recent audit activity').closest('section') as HTMLElement
    expect(within(auditCard).getByText('Offline access')).toBeInTheDocument()
    expect(within(auditCard).getByText('Name not reported')).toBeInTheDocument()
    expect(within(auditCard).getByText('Ada')).toBeInTheDocument()
    expect(within(auditCard).getByText('Super Admin')).toBeInTheDocument()
    expect(within(auditCard).getByText('Institution · Atlas Payments Ltd')).toBeInTheDocument()
    expect(within(auditCard).queryByText(/offline_access/)).not.toBeInTheDocument()
    expect(within(auditCard).queryByText(/3ebc7f73|9f8e7d6c/)).not.toBeInTheDocument()
  })
})

describe('Overview one settlement population (re-walk fix)', () => {
  let fetchMock: ReturnType<typeof vi.fn>
  beforeEach(() => { fetchMock = installFetchMock() })
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

  it('empty/zero daily series is a compact honest state, not a blank chart; counts share one population', async () => {
    fetchMock.mockImplementation((input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/api/v1/admin/overview')) {
        return Promise.resolve(jsonResponse({ data: {
          // completed + confirmed are one terminal state; processing
          // is a status the old donut silently dropped.
          settlementsByStatus: { completed: 400, confirmed: 165, pending: 10, failed: 5, processing: 15 },
          settlementsScope: 'all institutions',
          settlementsTotal: 610,
          valueByRail: [],
          valueByCorridor: [],
          analyticsExecutive: { daily: [{ date: '2026-12-25', volume: 0 }, { date: '2026-12-26', volume: 0 }] },
        } }))
      }
      if (url.includes('/api/v1/admin/health')) return Promise.resolve(jsonResponse({ data: { services: [], gateway: { status: 'ok' } } }))
      if (url.includes('/api/v1/admin/treasury')) return Promise.resolve(jsonResponse({ data: { positions: [] } }))
      return Promise.resolve(jsonResponse({ data: [], page: { page: 1, pageSize: 6, totalItems: 0, totalPages: 0 } }))
    })
    renderWithRouter(<Overview />)
    // No blank chart card for a zero series.
    expect(await screen.findByText('No daily settlement volume reported yet.')).toBeInTheDocument()
    expect(screen.queryByTestId('area-chart')).not.toBeInTheDocument()
    // Completed card merges both spellings; donut total includes
    // every status (565 + 10 + 5 + 15 = 595) and says whose it is.
    expect(screen.getAllByText('565').length).toBeGreaterThan(0)
    expect(screen.getAllByText(/595/).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/all institutions/).length).toBeGreaterThan(0)
    expect(screen.getByText('Processing')).toBeInTheDocument()
    // Backend total disagreement is explained, not hidden.
    expect(screen.getByText(/reports 610 settlements in total/)).toBeInTheDocument()
    // Empty rail/corridor value is compact text, not zero-width bars.
    expect(screen.getByText('No settlement value reported by rail yet.')).toBeInTheDocument()
    expect(screen.getByText('No settlement value reported by corridor yet.')).toBeInTheDocument()
  })
})

describe('Overview slice B: volume bars, rail buckets, success denominator', () => {
  let fetchMock: ReturnType<typeof vi.fn>
  beforeEach(() => { fetchMock = installFetchMock() })
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

  it('string volumes and a single active day still render real bars; rail buckets sum to total', async () => {
    const overview = {
      settlementsByStatus: { confirmed: 9, failed: 1, pending: 2 },
      settlementsTotal: 12,
      valueByRail: [],
      valueByCorridor: [],
      counts: { institutions: 3, corridors: 2, network: 8, rails: 6 },
      railHealth: {
        rails: 6,
        integrations: 8,
        byHealth: { healthy: 2, degraded: 1, unknown: 1, 'not-deployed': 1, 'not-activated': 1 },
        healthy: 2, degraded: 1, unhealthy: 0, unknown: 1,
      },
      analyticsExecutive: {
        settlementSuccessRate: 0.5,
        daily: [
          { date: '2026-12-25T00:00:00Z', volume: '0' },
          { date: '2026-12-26', volume: '7000' },
          { date: '2026-12-26', volume: '3000' },
        ],
      },
    }
    fetchMock.mockImplementation((input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/api/v1/admin/overview')) return Promise.resolve(jsonResponse({ data: overview }))
      if (url.includes('/api/v1/admin/health')) return Promise.resolve(jsonResponse({ data: { services: [], gateway: { status: 'ok' } } }))
      if (url.includes('/api/v1/admin/treasury')) return Promise.resolve(jsonResponse({ data: { positions: [] } }))
      return Promise.resolve(jsonResponse({ data: [], page: { page: 1, pageSize: 6, totalItems: 0, totalPages: 0 } }))
    })
    renderWithRouter(<Overview />)
    // Bars, not a blank area plot: duplicate day merged to 10,000.
    expect(await screen.findByTestId('volume-chart')).toBeInTheDocument()
    const bars = screen.getAllByTestId('volume-bar')
    expect(bars).toHaveLength(2)
    expect(bars[1].style.height).toBe('100%')
    expect(screen.getByText('2026-12-26: 10,000')).toBeInTheDocument()
    // Every rail bucket shown; parts sum to the 6-rail headline.
    expect(screen.getAllByText(/2 healthy · 1 degraded · 1 unknown · 1 not deployed · 1 not activated · of 6 rails/).length).toBeGreaterThan(0)
    // Success rate derived from the same population, denominator named:
    // 9 / (9 + 1) = 90.0%, not the unlabelled analytics 50%.
    expect(screen.getByText('90.0%')).toBeInTheDocument()
    expect(screen.getByText('9 completed of 10 completed + failed settlements')).toBeInTheDocument()
  })
})
