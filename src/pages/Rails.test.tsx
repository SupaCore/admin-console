import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { configure, screen, waitFor } from '@testing-library/react'
configure({ asyncUtilTimeout: 10000 })
import userEvent from '@testing-library/user-event'
import { errorResponse, installFetchMock, jsonResponse, renderWithRouter } from '../test-helpers'

import Rails, { plainGateReason, plainHealth } from './Rails'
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
    await waitFor(() => expect(screen.getByText('Circle')).toBeInTheDocument())
    expect(screen.getByText('Missing: Circle API Key')).toBeInTheDocument()
    expect(screen.getAllByText('Sandbox')[0]).toBeInTheDocument()
    expect(screen.queryByText('Live', { selector: 'td *' })).not.toBeInTheDocument()
    expect(screen.getAllByText('Routes by health')[0]).toBeInTheDocument()
    // Stat-card labels are fully visible, never truncated
    // ("Live rou…", "Down r…", "Need att…").
    // No word breaks: corridor cell stays on one line, never split mid-word.
    const corridorCell = screen.getByText('NG-US').closest('td') as HTMLElement
    expect(corridorCell.style.whiteSpace).not.toBe('nowrap')
    expect(screen.getAllByText('Working').length).toBeGreaterThan(0)
    expect(screen.queryByText('Up')).not.toBeInTheDocument()
    expect(corridorCell.style.overflowWrap).toBe('normal')
    expect(corridorCell.style.wordBreak).toBe('normal')
    for (const text of ['Live routes', 'Down routes']) {
      const el = screen.getByText(text)
      expect(el).toBeInTheDocument()
      expect(el.className).not.toContain('truncate')
    }
  })
  it('search filters routes', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ data: RAILS }))
    const user = userEvent.setup(); renderWithRouter(<Rails />, '/rails')
    await waitFor(() => expect(screen.getByText('Circle')).toBeInTheDocument())
    await user.type(screen.getByLabelText('Search rails'), 'zzz')
    await waitFor(() => expect(screen.getByText(/Showing 0 of \d+ rows · 2 rails/)).toBeInTheDocument())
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

describe('Rails all-returned fallback (no summary total)', () => {
  let fetchMock: ReturnType<typeof vi.fn>
  beforeEach(() => { fetchMock = installFetchMock() })
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

  it('100 returned rails with no summary/page total is not assumed complete', async () => {
    const rails = Array.from({ length: 100 }, (_, i) => ({
      rail: `rail-${i}`,
      corridors: [{ corridor: 'NG-US', environment: 'sandbox', health: 'down', goLiveGate: 'sandbox' }],
    }))
    fetchMock.mockResolvedValue(jsonResponse({ data: rails }))
    renderWithRouter(<Rails />, '/rails')
    await waitFor(() => expect(screen.getByText('Routes').parentElement?.textContent).toContain('Returned rails only'))
    expect(screen.getByText('Down routes').parentElement?.textContent).toContain('Returned rails only')
  })

  it('page.totalItems beyond the returned rows means returned-only', async () => {
    fetchMock.mockResolvedValue(jsonResponse({
      data: RAILS,
      page: { page: 1, pageSize: 100, totalItems: 120, totalPages: 2 },
    }))
    renderWithRouter(<Rails />, '/rails')
    await waitFor(() => expect(screen.getByText('Circle')).toBeInTheDocument())
    expect(screen.getByText('Routes').parentElement?.textContent).toContain('Returned rails only')
  })

  it('fewer than the 100 cap with no summary is the whole set', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ data: RAILS }))
    renderWithRouter(<Rails />, '/rails')
    await waitFor(() => expect(screen.getByText('Circle')).toBeInTheDocument())
    expect(screen.getByText('Routes').parentElement?.textContent).toContain('All rails')
  })
})

describe('plain rail labels', () => {
  it('health and gate reasons are plain, with no UUID or snake_case', () => {
    expect(plainHealth('up')).toBe('Working')
    expect(plainHealth('unknown')).toBe('Health not reported')
    expect(plainGateReason('credential_missing for 123e4567-e89b-12d3-a456-426614174000')).toBe('Credential missing for')
  })
})
