import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { configure, screen, waitFor } from '@testing-library/react'
configure({ asyncUtilTimeout: 10000 })
import userEvent from '@testing-library/user-event'
import { errorResponse, installFetchMock, jsonResponse, renderWithRouter } from '../test-helpers'

import Rails from './Rails'
const RAILS = [
  { rail: 'circle', corridors: [{ corridor: 'NG-US', environment: 'sandbox', health: 'up', getStatus: 'stored-only', lastPollAt: null, credential: { present: false, missingCredentialName: 'CIRCLE_API_KEY' }, goLiveGate: 'sandbox', gateBlockingReason: 'sandbox only' }] },
  { rail: 'stellar', corridors: null },
]
describe('Rails (Wave 3)', () => {
  let fetchMock: ReturnType<typeof vi.fn>
  beforeEach(() => { fetchMock = installFetchMock() })
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })
  it('lists rails, never live unless gate live, names missing credential', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ data: RAILS }))
    renderWithRouter(<Rails />, '/rails')
    await waitFor(() => expect(screen.getByText('circle')).toBeInTheDocument())
    expect(screen.getByText('Missing: CIRCLE_API_KEY')).toBeInTheDocument()
    expect(screen.getAllByText('sandbox')[0]).toBeInTheDocument()
    expect(screen.queryByText('live')).not.toBeInTheDocument()
    expect(screen.getAllByText('Routes by health')[0]).toBeInTheDocument()
    // Stat-card labels are fully visible, never truncated
    // ("Live rou…", "Down r…", "Need att…").
    for (const text of ['Live routes', 'Down routes', 'Need attention']) {
      const el = screen.getByText(text)
      expect(el).toBeInTheDocument()
      expect(el.className).not.toContain('truncate')
    }
  })
  it('search filters routes', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ data: RAILS }))
    const user = userEvent.setup(); renderWithRouter(<Rails />, '/rails')
    await waitFor(() => expect(screen.getByText('circle')).toBeInTheDocument())
    await user.type(screen.getByLabelText('Search rails'), 'zzz')
    await waitFor(() => expect(screen.getByText(/Showing 0 of 2 rails/)).toBeInTheDocument())
  })
  it('empty and 403 states', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ data: [] }))
    const { unmount } = renderWithRouter(<Rails />, '/rails')
    await waitFor(() => expect(screen.getByText('No rails configured')).toBeInTheDocument())
    unmount()
    fetchMock.mockResolvedValue(errorResponse('insufficient role', 'no', 403))
    renderWithRouter(<Rails />, '/rails')
    await waitFor(() => expect(screen.getByText('Access denied')).toBeInTheDocument())
  })
})
