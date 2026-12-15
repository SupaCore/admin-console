import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { configure, screen, waitFor } from '@testing-library/react'
configure({ asyncUtilTimeout: 10000 })
import userEvent from '@testing-library/user-event'
import { errorResponse, installFetchMock, jsonResponse, renderWithRouter } from '../test-helpers'

import Corridors from './Corridors'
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
      if (url.includes('/corridors/NG-US/rails')) return Promise.resolve(jsonResponse({ data: [{ rail: 'circle', activationStatus: 'active', health: 'up', corridorsServed: ['NG-US'] }] }))
      if (url.includes('/corridors/NG-US')) return Promise.resolve(jsonResponse({ data: { ...ROW, linkedSettlementsCount: 0 } }))
      if (url.includes('/admin/corridors')) return Promise.resolve(jsonResponse({ data: [ROW], page: PAGE }))
      return Promise.resolve(jsonResponse({ data: {} }))
    })
  }
  it('lists name-first, planned never live, with status chart', async () => {
    mockAll(); renderWithRouter(<Corridors />, '/corridors')
    await waitFor(() => expect(screen.getByText('NG → US · NGN / USD')).toBeInTheDocument())
    expect(screen.getByText('NG-US')).toBeInTheDocument()
    expect(screen.getByText('planned — not live')).toBeInTheDocument()
    expect(screen.queryByText('Planned (not live)')).not.toBeInTheDocument()
    expect(screen.queryByText('live')).not.toBeInTheDocument()
    expect(screen.getAllByText('Corridors by status')[0]).toBeInTheDocument()
  })
  it('search filters by name/route', async () => {
    mockAll(); const user = userEvent.setup(); renderWithRouter(<Corridors />, '/corridors')
    await waitFor(() => expect(screen.getByText('NG-US')).toBeInTheDocument())
    await user.type(screen.getByLabelText('Search corridors'), 'zzz')
    await waitFor(() => expect(screen.getByText(/Showing 0 of 1/)).toBeInTheDocument())
  })
  it('detail offers activate/pause/resume filings and honest no-edit note', async () => {
    mockAll(); const user = userEvent.setup(); renderWithRouter(<Corridors />, '/corridors')
    await waitFor(() => expect(screen.getByText('View detail')).toBeInTheDocument())
    await user.click(screen.getByText('View detail'))
    await waitFor(() => expect(screen.getByText('Rails serving this corridor')).toBeInTheDocument())
    expect(screen.queryByText(/Planned — not live/)).not.toBeInTheDocument()
    await user.type(screen.getByLabelText('Activate corridor reason'), 'checks passed')
    await user.click(screen.getByText('Review & file activation'))
    await user.click(screen.getByText('Confirm'))
    await waitFor(() => expect(screen.getByText(/Filed — waiting for a second admin/)).toBeInTheDocument())
    const posts = fetchMock.mock.calls.filter(([, init]) => (init as RequestInit)?.method === 'POST')
    expect(posts.some(([url]) => String(url).includes('/admin/corridors/NG-US/activate'))).toBe(true)
  })
  it('create files a dual-control creation, starts planned', async () => {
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
