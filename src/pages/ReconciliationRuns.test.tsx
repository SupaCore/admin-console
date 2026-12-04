import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { configure, screen, waitFor } from '@testing-library/react'

// Slow shared-CPU runner: the default 1s waitFor flakes on first paint
// (vitest.config already gives interaction tests a 15s testTimeout).
configure({ asyncUtilTimeout: 10000 })
import userEvent from '@testing-library/user-event'
import ReconciliationRuns from './ReconciliationRuns'
import {
  errorResponse,
  installFetchMock,
  jsonResponse,
  renderWithRouter,
} from '../test-helpers'

const PAGE = { page: 1, pageSize: 25, totalItems: 1, totalPages: 1 }

const RUNS = [
  {
    id: 'run_1',
    runId: 'run_1',
    status: 'completed',
    rail: 'circle',
    batchId: 'batch_7',
    breaksFound: 2,
    breaksResolved: 1,
    startedAt: '2026-12-04T09:00:00Z',
    completedAt: '2026-12-04T09:05:00Z',
  },
]

const SUMMARY = { openBreaks: 1, resolvedBreaks: 5, totalRuns: 12, lastRunAt: '2026-12-04T09:05:00Z' }

describe('Reconciliation runs & rail reports (A10)', () => {
  let fetchMock: ReturnType<typeof vi.fn>

  beforeEach(() => {
    fetchMock = installFetchMock()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  function mockAll() {
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/api/v1/reconciliation/network/summary')) {
        return Promise.resolve(jsonResponse({ data: SUMMARY }))
      }
      if (url.includes('/api/v1/admin/reconciliation/runs')) {
        return Promise.resolve(jsonResponse({ data: RUNS, page: PAGE }))
      }
      return Promise.resolve(jsonResponse({ data: { ok: true } }))
    })
  }

  it('lists runs via E39 and shows the E36 network summary', async () => {
    mockAll()
    renderWithRouter(<ReconciliationRuns />, '/reconciliation/runs')
    await waitFor(() => expect(screen.getByText('run_1')).toBeInTheDocument())
    const calls = fetchMock.mock.calls.map(([url]) => url as string)
    expect(calls.some((url) => url.includes('/api/v1/admin/reconciliation/runs'))).toBe(true)
    expect(calls.some((url) => url.includes('/api/v1/reconciliation/network/summary'))).toBe(true)
    expect(screen.getByText('batch_7')).toBeInTheDocument()
  })

  it('fetching a rail report posts E34 with only the rail identifier', async () => {
    mockAll()
    const user = userEvent.setup()
    renderWithRouter(<ReconciliationRuns />, '/reconciliation/runs')
    await waitFor(() => expect(screen.getByText('run_1')).toBeInTheDocument())
    await user.click(screen.getByLabelText('Rail for report fetch'))
    await user.paste('circle')
    await user.click(screen.getByText('Fetch rail report'))
    await waitFor(() => expect(screen.getByText(/Rail report fetched for circle/)).toBeInTheDocument())
    const postCall = fetchMock.mock.calls.find(([url]) =>
      (url as string).includes('/api/v1/reconciliation/rail-report/fetch'),
    )
    expect(postCall).toBeDefined()
    const [, init] = postCall as [string, RequestInit]
    const headers = new Headers(init.headers)
    // Only the rail identifier is sent — never caller-supplied balances.
    const body = JSON.parse(init.body as string) as Record<string, unknown>
    expect(body).toEqual({ rail: 'circle' })
    expect(headers.get('Idempotency-Key')).toBeTruthy()
  })

  it('shows the empty state when no runs exist', async () => {
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/api/v1/reconciliation/network/summary')) {
        return Promise.resolve(jsonResponse({ data: SUMMARY }))
      }
      return Promise.resolve(jsonResponse({ data: [], page: { page: 1, pageSize: 25, totalItems: 0, totalPages: 0 } }))
    })
    renderWithRouter(<ReconciliationRuns />, '/reconciliation/runs')
    await waitFor(() => expect(screen.getByText('No reconciliation runs yet')).toBeInTheDocument())
  })

  it('shows the service-unavailable state', async () => {
    fetchMock.mockResolvedValue(errorResponse('service unavailable', 'down', 503))
    renderWithRouter(<ReconciliationRuns />, '/reconciliation/runs')
    await waitFor(() => expect(screen.getByText('Service unavailable')).toBeInTheDocument())
  })
})
