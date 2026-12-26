import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { configure, screen, waitFor } from '@testing-library/react'
configure({ asyncUtilTimeout: 10000 })
import userEvent from '@testing-library/user-event'
import { errorResponse, installFetchMock, jsonResponse, renderWithRouter } from '../test-helpers'

import Network from './Network'
const PAGE = { page: 1, pageSize: 25, totalItems: 1, totalPages: 1 }
const ROW = {
  integrationId: 'circle-usdc', name: 'Circle USDC', category: 'stablecoins',
  networkOrRail: 'Circle', type: 'api', environment: 'sandbox', health: 'unknown',
  activationStatus: 'planned', supportedCurrencies: ['USD'], supportedCorridors: ['NG-US'],
  supportedJurisdictions: ['US'], supportedAssets: ['USDC'], complianceRequirements: [], version: '1',
}
const SUMMARY = { countsByStatus: { planned: 3, active: 1 }, countsByCategory: { stablecoins: 2 }, corridors: 4, corridorsByStatus: { planned: 4 }, institutions: 2 }
const APPROVAL = { approvalId: 'appr_2', status: 'pending', decisions: [], requiredSignoffs: 1, expiresAt: '2026-12-15T00:00:00Z' }
describe('Network (Wave 3)', () => {
  let fetchMock: ReturnType<typeof vi.fn>
  beforeEach(() => { fetchMock = installFetchMock() })
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })
  function mockAll() {
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (init?.method === 'POST' && url.includes('/activate')) return Promise.resolve(jsonResponse({ data: APPROVAL }, 202))
      if (init?.method === 'POST') return Promise.resolve(jsonResponse({ data: { ...APPROVAL, action: 'integration.create' } }, 202))
      if (init?.method === 'PATCH') {
        const body = JSON.parse(String(init.body))
        return Promise.resolve(
          body.supportedCurrencies || body.category
            ? jsonResponse({ data: { ...APPROVAL, action: 'integration.update' } }, 202)
            : jsonResponse({ data: { ...ROW, name: body.name ?? ROW.name } }),
        )
      }
      if (url.includes('/network/summary')) return Promise.resolve(jsonResponse({ data: SUMMARY }))
      if (url.includes('/integrations/circle-usdc/health')) return Promise.resolve(jsonResponse({ data: { integrationId: 'circle-usdc', getStatus: 'stored-only', credential: { present: false, missingCredentialName: 'CIRCLE_API_KEY' }, goLiveGate: 'not-started' } }))
      if (url.includes('/integrations/circle-usdc/capabilities')) return Promise.resolve(jsonResponse({ data: { retry: true, reversal: false } }))
      if (url.includes('/integrations/circle-usdc')) return Promise.resolve(jsonResponse({ data: ROW }))
      if (url.includes('/admin/integrations')) return Promise.resolve(jsonResponse({ data: [ROW], page: PAGE }))
      return Promise.resolve(jsonResponse({ data: {} }))
    })
  }
  it('lists name-first, no planned card, counts separate + charts', async () => {
    mockAll(); renderWithRouter(<Network />, '/network')
    await waitFor(() => expect(screen.getByText('Circle USDC')).toBeInTheDocument())
    expect(screen.getAllByText('Planned — Not Activated').length).toBeGreaterThan(0)
    expect(screen.queryByText('Planned (not activated)')).not.toBeInTheDocument()
    expect(screen.getAllByText(/Integrations by status/)[0]).toBeInTheDocument()
  })
  it('register files dual-control approval (202), not a created entry', async () => {
    mockAll(); const user = userEvent.setup(); renderWithRouter(<Network />, '/network')
    await waitFor(() => expect(screen.getByText('Register integration')).toBeInTheDocument())
    await user.click(screen.getByText('Register integration'))
    await user.type(screen.getByLabelText('Name'), 'New Rail')
    await user.type(screen.getByLabelText('Code'), 'new-rail')
    await user.type(screen.getByLabelText('Category (new integration)'), 'banking')
    await user.type(screen.getByLabelText('Network / rail'), 'NewRail')
    await user.type(screen.getByLabelText('Register integration reason'), 'catalogue')
    await user.click(screen.getByText('Review & file registration'))
    await user.click(screen.getByText('Confirm'))
    await waitFor(() => expect(screen.getByText(/Filed — waiting for a second admin/)).toBeInTheDocument())
    expect(screen.queryByText('Registered')).not.toBeInTheDocument()
    const post = fetchMock.mock.calls.find(([, init]) => (init as RequestInit)?.method === 'POST')
    expect(JSON.parse(String((post?.[1] as RequestInit).body))).toMatchObject({ id: 'new-rail', reason: 'catalogue' })
  })
  it('detail: edit material field files approval, activate files approval', async () => {
    mockAll(); const user = userEvent.setup(); renderWithRouter(<Network />, '/network')
    await waitFor(() => expect(screen.getByText('View detail')).toBeInTheDocument())
    await user.click(screen.getByText('View detail'))
    await waitFor(() => expect(screen.getByText(/credential missing: Circle API Key/)).toBeInTheDocument())
    expect(screen.getByText('What this connection can do')).toBeInTheDocument()
    await user.type(screen.getByLabelText('Activate integration reason'), 'ready')
    await user.click(screen.getByText('Review & file activation'))
    await user.click(screen.getByText('Confirm'))
    await waitFor(() => expect(screen.getByText(/Filed — waiting for a second admin/)).toBeInTheDocument())
  })
  it('edit: scope change files approval; name-only edit applies and sends no scope fields', async () => {
    mockAll(); const user = userEvent.setup(); renderWithRouter(<Network />, '/network')
    await waitFor(() => expect(screen.getByText('View detail')).toBeInTheDocument())
    await user.click(screen.getByText('View detail'))
    await waitFor(() => expect(screen.getByText('Edit integration')).toBeInTheDocument())
    const name = screen.getByLabelText('Name (applies at once)')
    await user.clear(name)
    await user.type(name, 'Circle USDC renamed')
    await user.type(screen.getByLabelText('Edit integration reason'), 'rename')
    await user.click(screen.getByText('Review & save edit'))
    await user.click(screen.getByText('Confirm'))
    await waitFor(() => expect(screen.getByText('Edit applied')).toBeInTheDocument())
    const patch = fetchMock.mock.calls.find(([, init]) => (init as RequestInit)?.method === 'PATCH')
    expect(JSON.parse(String((patch?.[1] as RequestInit).body))).toEqual({ reason: 'rename', name: 'Circle USDC renamed' })
  })
  it('filters default to all, actually apply, and clear back to all', async () => {
    const user = userEvent.setup()
    const activeRow = {
      ...ROW,
      integrationId: 'swift-gbp',
      name: 'SWIFT GBP',
      category: 'banking',
      networkOrRail: 'SWIFT',
      environment: 'production',
      activationStatus: 'active',
      supportedCorridors: ['GH-GB'],
      supportedJurisdictions: ['GB'],
    }
    // Backend returns both rows whatever the query says: the page
    // must still only show rows matching the chosen filters.
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/network/summary')) return Promise.resolve(jsonResponse({ data: SUMMARY }))
      if (url.includes('/admin/integrations'))
        return Promise.resolve(jsonResponse({ data: [ROW, activeRow], page: { ...PAGE, totalItems: 2 } }))
      return Promise.resolve(jsonResponse({ data: {} }))
    })
    renderWithRouter(<Network />, '/network')
    await waitFor(() => expect(screen.getByText('Circle USDC')).toBeInTheDocument())
    expect(screen.getByText('SWIFT GBP')).toBeInTheDocument()
    // Default is clear/all, labelled as such, with no filter params sent.
    expect(screen.getByRole('button', { name: /Category filter/ })).toHaveTextContent('All categories')
    expect(screen.getByRole('button', { name: /Status filter/ })).toHaveTextContent('All statuses')
    expect(screen.getByRole('button', { name: /Environment filter/ })).toHaveTextContent('All environments')
    const firstListCall = fetchMock.mock.calls
      .map(([url]) => String(url))
      .find((url) => url.includes('/admin/integrations'))
    expect(firstListCall).not.toMatch(/[?&](category|status|environment|jurisdiction|corridorId)=/)

    // Status filter: sent to the backend and applied to the rows shown.
    await user.click(screen.getByRole('button', { name: /Status filter/ }))
    await user.click(await screen.findByRole('option', { name: 'Active' }))
    await waitFor(() => expect(screen.queryByText('Circle USDC')).not.toBeInTheDocument())
    expect(screen.getByText('SWIFT GBP')).toBeInTheDocument()
    expect(
      fetchMock.mock.calls.some(([url]) => String(url).includes('status=active')),
    ).toBe(true)

    // Back to All statuses: both rows return, no status param sent.
    await user.click(screen.getByRole('button', { name: /Status filter/ }))
    await user.click(await screen.findByRole('option', { name: 'All statuses' }))
    await waitFor(() => expect(screen.getByText('Circle USDC')).toBeInTheDocument())
    expect(screen.getByText('SWIFT GBP')).toBeInTheDocument()

    // Country filter applies too.
    await user.type(screen.getByLabelText('Jurisdiction filter'), 'GB')
    await waitFor(() => expect(screen.queryByText('Circle USDC')).not.toBeInTheDocument())
    expect(screen.getByText('SWIFT GBP')).toBeInTheDocument()
    expect(
      fetchMock.mock.calls.some(([url]) => String(url).includes('jurisdiction=GB')),
    ).toBe(true)

    // Clear all filters restores the all/default view.
    await user.click(screen.getByRole('button', { name: 'Clear all filters' }))
    await waitFor(() => expect(screen.getByText('Circle USDC')).toBeInTheDocument())
    expect(screen.getByText('SWIFT GBP')).toBeInTheDocument()
    expect(screen.getByLabelText('Jurisdiction filter')).toHaveValue('')
    expect(screen.getByRole('button', { name: /Status filter/ })).toHaveTextContent('All statuses')
  })

  // Missing-field decision: no filter field is "not applicable" to
  // an integration, so a row missing/blank on the filtered field
  // (or with an empty supported list) is excluded, never shown as
  // matching. The matching count is the visible rows on this page,
  // not the backend totalItems (99 here), which counts rows this
  // page filtered out / rows on other pages.
  it.each([
    ['status', 'status=planned'],
    ['category', 'category=stablecoins'],
    ['environment', 'environment=sandbox'],
    ['country', 'jurisdiction=US'],
    ['corridor', 'corridorId=NG-US'],
  ])(
    'count agrees with visible rows and missing-field rows are excluded (%s filter)',
    async (_label, query) => {
      const missingRow = { integrationId: 'mystery-rail', name: 'Mystery Rail' }
      const blankRow = {
        integrationId: 'blank-rail', name: 'Blank Fields Rail', category: '',
        environment: '', activationStatus: '', supportedJurisdictions: [], supportedCorridors: [],
      }
      fetchMock.mockImplementation((url: string) => {
        if (url.includes('/network/summary')) return Promise.resolve(jsonResponse({ data: SUMMARY }))
        if (url.includes('/admin/integrations'))
          return Promise.resolve(jsonResponse({
            data: [ROW, missingRow, blankRow],
            page: { ...PAGE, totalItems: 99, totalPages: 4 },
          }))
        return Promise.resolve(jsonResponse({ data: {} }))
      })
      renderWithRouter(<Network />, `/network?${query}`)
      await waitFor(() => expect(screen.getByText('Circle USDC')).toBeInTheDocument())
      expect(screen.queryByText('Mystery Rail')).not.toBeInTheDocument()
      expect(screen.queryByText('Blank Fields Rail')).not.toBeInTheDocument()
      // Metric = the 1 visible row, page-scoped — not backend 99.
      expect(screen.getByText('Matching filters on this page').parentElement?.textContent)
        .toBe('Integrations1Matching filters on this page')
      expect(screen.getByText('Showing 1 of 3 on this page matching the chosen filters'))
        .toBeInTheDocument()
      expect(screen.queryByText(/99 matching filters/)).not.toBeInTheDocument()
    },
  )

  it('search count agrees with visible rows on this page, not backend totalItems', async () => {
    const user = userEvent.setup()
    const otherRow = { ...ROW, integrationId: 'swift-gbp', name: 'SWIFT GBP', networkOrRail: 'SWIFT' }
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/network/summary')) return Promise.resolve(jsonResponse({ data: SUMMARY }))
      if (url.includes('/admin/integrations'))
        return Promise.resolve(jsonResponse({
          data: [ROW, otherRow],
          page: { ...PAGE, totalItems: 99, totalPages: 4 },
        }))
      return Promise.resolve(jsonResponse({ data: {} }))
    })
    renderWithRouter(<Network />, '/network')
    await waitFor(() => expect(screen.getByText('SWIFT GBP')).toBeInTheDocument())
    await user.type(screen.getByLabelText('Search integrations'), 'Circle')
    await waitFor(() => expect(screen.queryByText('SWIFT GBP')).not.toBeInTheDocument())
    expect(screen.getByText('Circle USDC')).toBeInTheDocument()
    expect(screen.getByText('Matching search on this page').parentElement?.textContent)
      .toBe('Integrations1Matching search on this page')
    expect(screen.getByText('Showing 1 of 2 on this page matching “Circle”')).toBeInTheDocument()
    expect(screen.queryByText(/99 matching filters/)).not.toBeInTheDocument()
  })

  it('403 state', async () => {
    fetchMock.mockResolvedValue(errorResponse('insufficient role', 'no', 403))
    renderWithRouter(<Network />, '/network')
    await waitFor(() => expect(screen.getByText('Access denied')).toBeInTheDocument())
  })
})

describe('Network summary disclosure', () => {
  let fetchMock: ReturnType<typeof vi.fn>
  beforeEach(() => { fetchMock = installFetchMock() })
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

  it('labels a truncated summary and discloses filters ignored on charts', async () => {
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/network/summary')) return Promise.resolve(jsonResponse({ data: SUMMARY }))
      if (url.includes('/admin/integrations')) {
        return Promise.resolve(jsonResponse({
          data: [ROW],
          page: PAGE,
          meta: { summary: { total: 4, truncated: true, byStatus: { planned: 3, active: 1 } } },
        }))
      }
      return Promise.resolve(jsonResponse({ data: {} }))
    })
    renderWithRouter(<Network />, '/network?status=active')
    await waitFor(() => expect(screen.getByText(/Counts truncated/)).toBeInTheDocument())
    expect(screen.getAllByText(/Integrations by category/).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/Corridors by status/).length).toBeGreaterThan(0)
    expect(screen.queryByText(/filters below change the table/)).not.toBeInTheDocument()
  })

  it('empty corridors chart is one compact line, not a long empty card', async () => {
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/network/summary')) {
        return Promise.resolve(jsonResponse({ data: { ...SUMMARY, corridorsByStatus: {} } }))
      }
      if (url.includes('/admin/integrations')) return Promise.resolve(jsonResponse({ data: [ROW], page: PAGE }))
      return Promise.resolve(jsonResponse({ data: {} }))
    })
    renderWithRouter(<Network />, '/network')
    await waitFor(() => expect(screen.getByText('No corridor counts returned.')).toBeInTheDocument())
    expect(screen.getByText('Corridors by status')).toBeInTheDocument()
    expect(screen.queryByText(/No counts returned yet/)).not.toBeInTheDocument()
  })
})
