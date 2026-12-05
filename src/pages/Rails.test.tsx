import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { configure, screen, waitFor } from '@testing-library/react'

// Slow shared-CPU runner: the default 1s waitFor flakes on first paint
// (vitest.config already gives interaction tests a 15s testTimeout).
configure({ asyncUtilTimeout: 10000 })
import Rails from './Rails'
import {
  errorResponse,
  installFetchMock,
  jsonResponse,
  lastFetchCall,
  renderWithRouter,
} from '../test-helpers'

const RAILS = [
  {
    rail: 'circle',
    corridors: [
      {
        corridor: 'NG-USD',
        environment: 'sandbox',
        health: 'up',
        getStatus: 'live',
        lastPollAt: '2026-12-04T10:00:00Z',
        credential: { present: true },
        goLiveGate: 'sandbox',
        gateBlockingReason: 'UAT not started',
      },
      {
        corridor: 'NG-EUR',
        environment: 'sandbox',
        health: 'down',
        getStatus: 'stored-only',
        lastPollAt: '2026-12-04T09:00:00Z',
        credential: { present: false, missingCredentialName: 'CIRCLE_API_KEY' },
        goLiveGate: 'not-started',
        gateBlockingReason: null,
      },
    ],
  },
  {
    rail: 'swift',
    corridors: [
      {
        corridor: 'NG-USD',
        environment: 'testnet',
        health: 'up',
        getStatus: 'live',
        lastPollAt: '2026-12-04T10:00:00Z',
        credential: { present: true },
        goLiveGate: 'live',
        gateBlockingReason: null,
      },
    ],
  },
]

describe('Rails & corridors (A7)', () => {
  let fetchMock: ReturnType<typeof vi.fn>

  beforeEach(() => {
    fetchMock = installFetchMock()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  it('lists rails via E23 with environment, health, GetStatus and gate state', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ data: RAILS }))
    renderWithRouter(<Rails />, '/rails')
    // One rail link per corridor row: circle appears twice, swift once.
    await waitFor(() => expect(screen.getAllByText('circle')).toHaveLength(2))
    expect(lastFetchCall(fetchMock).url).toContain('/api/v1/admin/rails')
    expect(screen.getByText('swift')).toBeInTheDocument()
    expect(screen.getByText('stored-only')).toBeInTheDocument()
  })

  it('never shows a rail as live unless its go-live gate is live', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ data: RAILS }))
    renderWithRouter(<Rails />, '/rails')
    await waitFor(() => expect(screen.getAllByText('circle')).toHaveLength(2))
    // "sandbox" appears 3 times: 2 environment cells + the sandbox gate.
    // The sandbox-gated corridor also shows its blocking reason, not "live".
    expect(screen.getAllByText('sandbox')).toHaveLength(3)
    expect(screen.getByText('UAT not started')).toBeInTheDocument()
    // "live" appears exactly 3 times: GetStatus "live" on both up rails
    // plus the go-live gate "live" on the swift corridor only. If a
    // non-live gate ever rendered "live", this count would grow.
    expect(screen.getAllByText('live')).toHaveLength(3)
  })

  it('names a missing credential, never the secret', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ data: RAILS }))
    renderWithRouter(<Rails />, '/rails')
    await waitFor(() => expect(screen.getByText('CIRCLE_API_KEY')).toBeInTheDocument())
    expect(screen.getByText(/missing:/)).toBeInTheDocument()
  })

  it('renders a rail whose corridors are null (Go nil slice) without crashing', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ data: [{ rail: 'circle', corridors: null }] }))
    renderWithRouter(<Rails />, '/rails')
    // The page loads and renders its shell; the null corridors become
    // zero rows instead of a TypeError on `corridors.map`.
    await waitFor(() => expect(screen.getByText('Go-live gate, not a status light')).toBeInTheDocument())
    expect(screen.queryByText('NG-USD')).not.toBeInTheDocument()
  })

  it('renders "missing: unknown" for a corridor whose credential is null', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({
        data: [{ rail: 'circle', corridors: [{ ...RAILS[0].corridors[0], credential: null }] }],
      }),
    )
    renderWithRouter(<Rails />, '/rails')
    await waitFor(() => expect(screen.getByText('NG-USD')).toBeInTheDocument())
    expect(screen.getByText(/missing:/)).toBeInTheDocument()
    expect(screen.getByText('unknown')).toBeInTheDocument()
  })

  it('shows the empty state when no rails are configured', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ data: [] }))
    renderWithRouter(<Rails />, '/rails')
    await waitFor(() => expect(screen.getByText('No rails configured')).toBeInTheDocument())
  })

  it('shows the 403 and service-unavailable states', async () => {
    fetchMock.mockResolvedValue(errorResponse('insufficient role', 'Admin Console requires the admin role', 403))
    const { unmount } = renderWithRouter(<Rails />, '/rails')
    await waitFor(() => expect(screen.getByText('Access denied')).toBeInTheDocument())
    unmount()

    fetchMock.mockResolvedValue(errorResponse('service unavailable', 'down', 503))
    renderWithRouter(<Rails />, '/rails')
    await waitFor(() => expect(screen.getByText('Service unavailable')).toBeInTheDocument())
  })
})
