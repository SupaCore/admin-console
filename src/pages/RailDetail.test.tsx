import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { configure, screen, waitFor } from '@testing-library/react'

// Slow shared-CPU runner: the default 1s waitFor flakes on first paint
// (vitest.config already gives interaction tests a 15s testTimeout).
configure({ asyncUtilTimeout: 10000 })
import userEvent from '@testing-library/user-event'
import RailDetail from './RailDetail'
import {
  errorResponse,
  installFetchMock,
  jsonResponse,
  lastFetchCall,
  renderAt,
} from '../test-helpers'

const DETAIL = {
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
  ],
  pauseHistory: [
    { action: 'pause', actorId: 'op_1', reason: 'rail outage', createdAt: '2026-12-03T09:00:00Z' },
  ],
  inFlightSettlements: [
    { id: 'st_inflight', status: 'processing', amountMinor: 50000, currency: 'NGN' },
  ],
}

const APPROVAL = {
  approvalId: 'appr_1',
  action: 'rail.pause',
  targetType: 'rail',
  targetId: 'circle',
  status: 'PENDING',
  reason: 'rail outage',
  createdAt: '2026-12-04T20:00:00Z',
  expiresAt: '2026-12-05T20:00:00Z',
}

describe('Rail / corridor controls (A8)', () => {
  let fetchMock: ReturnType<typeof vi.fn>

  beforeEach(() => {
    fetchMock = installFetchMock()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  function mockDetailThenPause() {
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/api/v1/admin/rails/circle/pause') && init?.method === 'POST') {
        return Promise.resolve(jsonResponse({ data: APPROVAL }))
      }
      return Promise.resolve(jsonResponse({ data: DETAIL }))
    })
  }

  it('renders a rail whose corridors are null (Go nil slice) without crashing', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ data: { ...DETAIL, corridors: null } }))
    renderAt(<RailDetail />, '/rails/:rail', '/rails/circle')
    // The corridors table renders empty; pause history + in-flight
    // sections still render from the same payload.
    await waitFor(() => expect(screen.getByText('Corridors on this rail')).toBeInTheDocument())
    expect(screen.queryByText('NG-USD')).not.toBeInTheDocument()
    expect(screen.getByText('rail outage')).toBeInTheDocument()
  })

  it('renders "missing: unknown" for a corridor whose credential is null', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({
        data: { ...DETAIL, corridors: [{ ...DETAIL.corridors[0], credential: null }] },
      }),
    )
    renderAt(<RailDetail />, '/rails/:rail', '/rails/circle')
    await waitFor(() => expect(screen.getByText('NG-USD')).toBeInTheDocument())
    expect(screen.getByText(/missing: unknown/)).toBeInTheDocument()
  })

  it('shows corridor gate state, pause history and in-flight settlements', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ data: DETAIL }))
    renderAt(<RailDetail />, '/rails/:rail', '/rails/circle')
    await waitFor(() => expect(screen.getByText('NG-USD')).toBeInTheDocument())
    expect(lastFetchCall(fetchMock).url).toContain('/api/v1/admin/rails/circle')
    expect(screen.getByText('rail outage')).toBeInTheDocument()
    // In-flight settlements are listed, not hidden.
    expect(screen.getByText('st_inflight')).toBeInTheDocument()
    expect(screen.getByText('NGN 500.00')).toBeInTheDocument()
  })

  it('a pause request posts E25 and shows "pause requested — awaiting backend", never "paused"', async () => {
    mockDetailThenPause()
    const user = userEvent.setup()
    renderAt(<RailDetail />, '/rails/:rail', '/rails/circle')
    await waitFor(() => expect(screen.getByText('NG-USD')).toBeInTheDocument())

    await user.click(screen.getByLabelText('Pause reason'))
    await user.paste('rail outage drill')
    await user.click(screen.getByText('Review & request pause'))
    await user.click(screen.getByText('Confirm pause request'))

    await waitFor(() => expect(screen.getByText('Pause requested — awaiting backend')).toBeInTheDocument())
    expect(screen.getByText(/appr_1/)).toBeInTheDocument()
    expect(screen.getByText(/PENDING/)).toBeInTheDocument()
    // The page never claims the rail is paused.
    expect(screen.queryByText(/^paused$/i)).not.toBeInTheDocument()
    const call = lastFetchCall(fetchMock)
    expect(call.url).toContain('/api/v1/admin/rails/circle/pause')
    expect(call.headers.get('Idempotency-Key')).toBeTruthy()
  })

  it('a pause without a reason is refused in the form', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ data: DETAIL }))
    const user = userEvent.setup()
    renderAt(<RailDetail />, '/rails/:rail', '/rails/circle')
    await waitFor(() => expect(screen.getByText('NG-USD')).toBeInTheDocument())
    await user.click(screen.getByText('Review & request pause'))
    await user.click(screen.getByText('Confirm pause request'))
    await waitFor(() => expect(screen.getByText(/A reason is required/)).toBeInTheDocument())
    expect(fetchMock.mock.calls.length).toBe(1)
  })

  it('shows the 404 state for an unknown rail', async () => {
    fetchMock.mockResolvedValue(errorResponse('not found', 'rail not found', 404))
    renderAt(<RailDetail />, '/rails/:rail', '/rails/nope')
    await waitFor(() => expect(screen.getByText('Not found')).toBeInTheDocument())
    expect(screen.getByText('rail not found')).toBeInTheDocument()
  })
})
