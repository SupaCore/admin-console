import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { configure, screen, waitFor } from '@testing-library/react'
configure({ asyncUtilTimeout: 10000 })
import userEvent from '@testing-library/user-event'
import { errorResponse, installFetchMock, jsonResponse, renderWithRouter } from '../test-helpers'

import Corridors, { corridorCurrencyLabels, currencyDisplayLabel, plainListText } from './Corridors'
const PAGE = { page: 1, pageSize: 25, totalItems: 1, totalPages: 1 }
const ROW = {
  corridorId: 'NG-US', originJurisdiction: 'NG', destinationJurisdiction: 'US',
  participatingInstitutions: ['inst_a'], supportedAssets: ['USDC'],
  supportedCurrencies: ['NGN', 'USD'], sourceRails: ['circle'], destinationRails: ['circle'],
  settlementMethods: ['instant'], fxRequirements: ['NGN/USD quote'],
  liquidityProviders: ['lp_1'], complianceRequirements: ['SANCTIONS_SCREENING'],
  travelRuleRequirements: ['Travel Rule required'], operatingHours: '00:00-23:59 WAT',
  finalityWindow: 'T+0', activationStatus: 'planned',
}
const APPROVAL = { approvalId: 'appr_1', status: 'pending', decisions: [], requiredSignoffs: 1, expiresAt: '2026-12-15T00:00:00Z' }
describe('Corridors (Wave 3)', () => {
  let fetchMock: ReturnType<typeof vi.fn>
  beforeEach(() => { fetchMock = installFetchMock() })
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })
  function mockAll() {
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (init?.method === 'POST') return Promise.resolve(jsonResponse({ data: APPROVAL }, 202))
      if (init?.method === 'PATCH') {
        const body = JSON.parse(String(init.body))
        return Promise.resolve(
          body.supportedCurrencies
            ? jsonResponse({ data: { ...APPROVAL, action: 'corridor.update' } }, 202)
            : jsonResponse({ data: { ...ROW, notes: body.notes } }),
        )
      }
      if (url.includes('/corridors/NG-US/rails')) return Promise.resolve(jsonResponse({ data: [{ rail: 'circle', activationStatus: 'active', health: 'up', corridorsServed: ['NG-US'] }] }))
      if (url.includes('/corridors/NG-US')) return Promise.resolve(jsonResponse({ data: { ...ROW, linkedSettlementsCount: 0 } }))
      if (url.includes('/admin/corridors')) return Promise.resolve(jsonResponse({ data: [ROW], page: PAGE }))
      return Promise.resolve(jsonResponse({ data: {} }))
    })
  }
  it('lists name-first, no planned card, with status chart', async () => {
    mockAll(); renderWithRouter(<Corridors />, '/corridors')
    await waitFor(() => expect(screen.getByText('NG → US · NGN / USD')).toBeInTheDocument())
    expect(screen.getByText('NG-US')).toBeInTheDocument()
    expect(screen.getAllByText('Planned — Not Activated').length).toBeGreaterThan(0)
    expect(screen.queryByText('Planned (not activated)')).not.toBeInTheDocument()
    expect(screen.queryByText('live')).not.toBeInTheDocument()
    expect(screen.getAllByText('Corridors by status')[0]).toBeInTheDocument()
  })
  it('long corridor code is shown in full, never cut to 8 characters', async () => {
    const longRow = { ...ROW, corridorId: 'NGN-USD-STELLAR-SANDBOX-01' }
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/admin/corridors')) return Promise.resolve(jsonResponse({ data: [longRow], page: PAGE }))
      return Promise.resolve(jsonResponse({ data: {} }))
    })
    renderWithRouter(<Corridors />, '/corridors')
    await waitFor(() => expect(screen.getByText('NGN-USD-STELLAR-SANDBOX-01')).toBeInTheDocument())
    expect(screen.queryByText('NGN-USD-…')).not.toBeInTheDocument()
  })
  it('search filters by name/route', async () => {
    mockAll(); const user = userEvent.setup(); renderWithRouter(<Corridors />, '/corridors')
    await waitFor(() => expect(screen.getByText('NG-US')).toBeInTheDocument())
    await user.type(screen.getByLabelText('Search corridors'), 'zzz')
    await waitFor(() => expect(screen.queryByText('NG-US')).not.toBeInTheDocument())
  })
  it('detail offers activate/pause/resume filings and the edit form', async () => {
    mockAll(); const user = userEvent.setup(); renderWithRouter(<Corridors />, '/corridors')
    await waitFor(() => expect(screen.getByText('View detail')).toBeInTheDocument())
    await user.click(screen.getByText('View detail'))
    await waitFor(() => expect(screen.getByText('Rails serving this corridor')).toBeInTheDocument())
    expect(screen.getAllByText(/Planned — Not Activated/).length).toBeGreaterThan(0)
    await user.type(screen.getByLabelText('Activate corridor reason'), 'checks passed')
    await user.click(screen.getByText('Review & file activation'))
    await user.click(screen.getByText('Confirm'))
    await waitFor(() => expect(screen.getByText(/Filed — waiting for a second admin/)).toBeInTheDocument())
    const posts = fetchMock.mock.calls.filter(([, init]) => (init as RequestInit)?.method === 'POST')
    expect(posts.some(([url]) => String(url).includes('/admin/corridors/NG-US/activate'))).toBe(true)
  })
  it('create files a dual-control creation', async () => {
    mockAll(); const user = userEvent.setup(); renderWithRouter(<Corridors />, '/corridors')
    await waitFor(() => expect(screen.getByText('Create corridor')).toBeInTheDocument())
    await user.click(screen.getByText('Create corridor'))
    await user.type(screen.getByLabelText('Corridor code'), 'GH-GB')
    await user.type(screen.getByLabelText('From country code (new corridor)'), 'GH')
    await user.type(screen.getByLabelText('To country code (new corridor)'), 'GB')
    await user.type(screen.getByLabelText('Create corridor reason'), 'new route')
    await user.click(screen.getByText('Review & file creation'))
    await user.click(screen.getByText('Confirm'))
    await waitFor(() => expect(screen.getByText(/Filed — waiting for a second admin/)).toBeInTheDocument())
    const post = fetchMock.mock.calls.find(([, init]) => (init as RequestInit)?.method === 'POST')
    expect(JSON.parse(String((post?.[1] as RequestInit).body))).toMatchObject({ id: 'GH-GB', originJurisdiction: 'GH', destinationJurisdiction: 'GB' })
  })
  it('edit: material change files dual approval, only changed fields sent', async () => {
    mockAll(); const user = userEvent.setup(); renderWithRouter(<Corridors />, '/corridors')
    await waitFor(() => expect(screen.getByText('View detail')).toBeInTheDocument())
    await user.click(screen.getByText('View detail'))
    await waitFor(() => expect(screen.getByText('Edit corridor')).toBeInTheDocument())
    const currencies = screen.getByLabelText('Currencies (needs second admin)')
    await user.clear(currencies)
    await user.type(currencies, 'NGN, USD, EUR')
    await user.type(screen.getByLabelText('Edit corridor reason'), 'widen route')
    await user.click(screen.getByText('Review & save edit'))
    await user.click(screen.getByText('Confirm'))
    await waitFor(() => expect(screen.getByText(/Filed — waiting for a second admin/)).toBeInTheDocument())
    const patch = fetchMock.mock.calls.find(([, init]) => (init as RequestInit)?.method === 'PATCH')
    expect(String(patch?.[0])).toContain('/admin/corridors/NG-US')
    const body = JSON.parse(String((patch?.[1] as RequestInit).body))
    expect(body).toEqual({ reason: 'widen route', supportedCurrencies: ['NGN', 'USD', 'EUR'] })
  })
  it('edit: notes-only applies at once, no approval claimed', async () => {
    mockAll(); const user = userEvent.setup(); renderWithRouter(<Corridors />, '/corridors')
    await waitFor(() => expect(screen.getByText('View detail')).toBeInTheDocument())
    await user.click(screen.getByText('View detail'))
    await waitFor(() => expect(screen.getByText('Edit corridor')).toBeInTheDocument())
    await user.type(screen.getByLabelText('Notes (applies at once)'), 'reviewed')
    await user.type(screen.getByLabelText('Edit corridor reason'), 'note')
    await user.click(screen.getByText('Review & save edit'))
    await user.click(screen.getByText('Confirm'))
    await waitFor(() => expect(screen.getByText(/Edit applied to corridor NG-US/)).toBeInTheDocument())
    const patch = fetchMock.mock.calls.find(([, init]) => (init as RequestInit)?.method === 'PATCH')
    expect(JSON.parse(String((patch?.[1] as RequestInit).body))).toEqual({ reason: 'note', notes: 'reviewed' })
  })
  it('live registry shape: route/assets/rails/settled value joined, status scoped as configured', async () => {
    const liveRow = {
      corridorId: 'NGN-USD', supportedCurrencies: ['NGN', 'USD'], supportedAssets: [],
      sourceRails: [], destinationRails: [], settlementAsset: 'USDC',
      activationStatus: 'not-activated',
    }
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/admin/rails')) return Promise.resolve(jsonResponse({ data: [{ rail: 'stellar', corridors: [{ corridor: 'NGN-USD', environment: 'sandbox', health: 'up', getStatus: 'live', credential: { present: true }, goLiveGate: 'sandbox' }] }] }))
      if (url.includes('/admin/overview')) return Promise.resolve(jsonResponse({ data: { valueByCorridor: [{ corridor: 'NGN-USD', currency: 'NGN', amountMinor: 1234500 }] } }))
      if (url.includes('/admin/corridors')) return Promise.resolve(jsonResponse({ data: [liveRow], page: PAGE }))
      return Promise.resolve(jsonResponse({ data: {} }))
    })
    renderWithRouter(<Corridors />, '/corridors')
    await waitFor(() => expect(screen.getByText('NGN-USD')).toBeInTheDocument())
    // Route derived from the corridor code, never a bare arrow.
    expect(screen.getAllByText('NGN → USD').length).toBeGreaterThanOrEqual(2)
    expect(screen.getByText('USDC')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByText('Stellar')).toBeInTheDocument())
    expect(screen.getByRole('columnheader', { name: 'Status' })).toBeInTheDocument()
    expect(screen.getAllByText('Planned — Not Activated').length).toBeGreaterThanOrEqual(1)
    expect(screen.queryByText('Not activated')).not.toBeInTheDocument()
    await waitFor(() => expect(screen.getByText('NGN 12,345.00')).toBeInTheDocument())
    expect(screen.getByRole('columnheader', { name: 'Settled value' })).toBeInTheDocument()
    // From/To filters are empty optional filters, not entered NG/US values.
    const from = screen.getByLabelText('Origin jurisdiction filter') as HTMLInputElement
    const to = screen.getByLabelText('Destination jurisdiction filter') as HTMLInputElement
    expect(from.value).toBe('')
    expect(to.value).toBe('')
    expect(from.placeholder).toBe('Any country code')
    expect(to.placeholder).toBe('Any country code')
  })
  it('settled value: USD from the corridor code / currency name, never Unknown currency; cards compact, no scope wording', async () => {
    const liveRow = {
      corridorId: 'NGN-USD', supportedCurrencies: ['Nigerian Naira', 'US Dollar'], supportedAssets: [],
      sourceRails: [], destinationRails: [], settlementAsset: 'USDC',
      activationStatus: 'active',
    }
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/admin/overview')) return Promise.resolve(jsonResponse({ data: { valueByCorridor: [
        { corridor: 'NGN-USD', currency: 'XXX', amountMinor: 10000 },
        { corridor: 'NGN-USD', currency: 'US Dollar', amountMinor: 500 },
      ] } }))
      if (url.includes('/admin/corridors')) return Promise.resolve(jsonResponse({ data: [liveRow], page: PAGE }))
      return Promise.resolve(jsonResponse({ data: {} }))
    })
    renderWithRouter(<Corridors />, '/corridors')
    // Placeholder + name rows for the same USD leg sum under USD.
    await waitFor(() => expect(screen.getByText('USD 105.00')).toBeInTheDocument())
    expect(screen.queryByText(/Unknown currency/)).not.toBeInTheDocument()
    expect(screen.getByText('Nigerian naira (NGN), US dollar (USD)')).toBeInTheDocument()
    for (const wording of ['All pages', 'On this page', 'Current filters', 'All corridors']) {
      expect(screen.queryByText(wording)).not.toBeInTheDocument()
    }
    // Compact metric value (no stretched long-empty card bottom).
    const shown = screen.getByText('Corridors shown')
    expect(shown.parentElement?.querySelector('.text-base')).not.toBeNull()
    expect(shown.closest('.items-start')).not.toBeNull()
  })
  it('empty and 403 states', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse({ data: [], page: { page: 1, pageSize: 25, totalItems: 0, totalPages: 0 } })))
    const { unmount } = renderWithRouter(<Corridors />, '/corridors')
    await waitFor(() => expect(screen.getByText('No corridors match')).toBeInTheDocument())
    unmount()
    fetchMock.mockImplementation(() => Promise.resolve(errorResponse('insufficient role', 'no', 403)))
    renderWithRouter(<Corridors />, '/corridors')
    await waitFor(() => expect(screen.getByText('Access denied')).toBeInTheDocument())
  })
})

describe('Corridors summary disclosure', () => {
  let fetchMock: ReturnType<typeof vi.fn>
  beforeEach(() => { fetchMock = installFetchMock() })
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

  it('labels a truncated summary and discloses filters ignored', async () => {
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/admin/corridors')) {
        return Promise.resolve(jsonResponse({
          data: [ROW],
          page: PAGE,
          meta: { summary: { total: 1, truncated: true, byStatus: { planned: 1 } } },
        }))
      }
      return Promise.resolve(jsonResponse({ data: {} }))
    })
    renderWithRouter(<Corridors />, '/corridors?status=active')
    await waitFor(() => expect(screen.getByText(/Counts truncated/)).toBeInTheDocument())
    expect(screen.getAllByText('Corridors by status').length).toBeGreaterThan(0)
  })
})

describe('Corridor currency names (re-walk fix)', () => {
  it('full name + code, backend labels win, never Unknown for a sent code', () => {
    expect(currencyDisplayLabel('NGN')).toBe('Nigerian naira (NGN)')
    expect(currencyDisplayLabel('USD', 'US dollar (USD)')).toBe('US dollar (USD)')
    expect(currencyDisplayLabel('TESTUSD')).toBe('Test US dollar (TESTUSD)')
    expect(corridorCurrencyLabels({
      corridorId: 'NG-US', activationStatus: 'planned',
      supportedCurrencies: ['NGN', 'USD'],
      supportedCurrencyLabels: ['Nigerian naira (NGN)', 'US dollar (USD)'],
    } as never)).toEqual(['Nigerian naira (NGN)', 'US dollar (USD)'])
    expect(plainListText(['SANCTIONS_SCREENING'])).toBe('Sanctions screening')
  })
})

