import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { configure, screen, waitFor } from '@testing-library/react'
configure({ asyncUtilTimeout: 10000 })
import userEvent from '@testing-library/user-event'
import { errorResponse, installFetchMock, jsonResponse, renderAt, renderWithRouter } from '../test-helpers'

import RailDetail from './RailDetail'
const DETAIL = {
  rail: 'circle',
  corridors: [{ corridor: 'NG-US', environment: 'sandbox', health: 'up', getStatus: 'stored-only', lastPollAt: null, credential: null, goLiveGate: 'sandbox' }],
  pauseHistory: [{ action: 'pause', actorId: 'Ada Admin', reason: 'incident', createdAt: '2026-12-14T00:00:00Z' }],
  inFlightSettlements: [{ id: 'stl_1', status: 'processing', amountMinor: 1050, currency: 'USD' }],
  paused: false,
}
const APPROVAL = { approvalId: 'appr_3', status: 'pending', decisions: [], requiredSignoffs: 1, expiresAt: '2026-12-15T00:00:00Z' }
describe('Rail detail (Wave 3)', () => {
  let fetchMock: ReturnType<typeof vi.fn>
  beforeEach(() => { fetchMock = installFetchMock() })
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })
  function mockAll() {
    fetchMock.mockImplementation((_url: string, init?: RequestInit) => {
      if (init?.method === 'POST') return Promise.resolve(jsonResponse({ data: APPROVAL }, 202))
      return Promise.resolve(jsonResponse({ data: DETAIL }))
    })
  }
  it('shows corridors, in-flight, history, missing credential', async () => {
    mockAll(); renderAt(<RailDetail />, '/rails/:rail', '/rails/circle')
    await waitFor(() => expect(screen.getByText('Corridors on this rail')).toBeInTheDocument())
    expect(screen.getByText('Missing: unknown')).toBeInTheDocument()
    expect(screen.getByText('stl_1')).toBeInTheDocument()
    expect(screen.getByText('Ada Admin')).toBeInTheDocument()
  })
  it('pause files dual-control request, never claims paused', async () => {
    mockAll(); const user = userEvent.setup()
    renderAt(<RailDetail />, '/rails/:rail', '/rails/circle')
    await waitFor(() => expect(screen.getByText('Pause new settlements')).toBeInTheDocument())
    await user.type(screen.getByLabelText('Pause new settlements reason'), 'rail incident')
    await user.click(screen.getByText('Review & file pause'))
    await user.click(screen.getByText('Confirm'))
    await waitFor(() => expect(screen.getByText(/Filed — waiting for a second admin/)).toBeInTheDocument())
    expect(screen.queryByText('This rail is paused')).not.toBeInTheDocument()
    const post = fetchMock.mock.calls.find(([, init]) => (init as RequestInit)?.method === 'POST')
    expect(String(post?.[0])).toContain('/admin/rails/circle/pause')
  })
  it('pause without reason refused', async () => {
    mockAll(); const user = userEvent.setup()
    renderAt(<RailDetail />, '/rails/:rail', '/rails/circle')
    await waitFor(() => expect(screen.getByText('Review & file pause')).toBeInTheDocument())
    await user.click(screen.getByText('Review & file pause'))
    await waitFor(() => expect(screen.getByText(/Give a reason/)).toBeInTheDocument())
  })
  it('404 state', async () => {
    fetchMock.mockResolvedValue(errorResponse('not found', 'no such rail', 404))
    renderAt(<RailDetail />, '/rails/:rail', '/rails/nope')
    await waitFor(() => expect(screen.getByText('Not found')).toBeInTheDocument())
  })
})
