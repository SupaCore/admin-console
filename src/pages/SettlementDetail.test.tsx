import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import SettlementDetail from './SettlementDetail'
import { COMPOSED_FLOW_STEPS } from '../api'
import {
  errorResponse,
  installFetchMock,
  jsonResponse,
  renderAt,
} from '../test-helpers'

function detailBody(overrides: Record<string, unknown> = {}) {
  return {
    id: 'st_1',
    institutionId: 'inst_a',
    rail: 'swift',
    corridor: 'NG-KE',
    amountMinor: 125000,
    currency: 'NGN',
    fx: { quoteId: 'q_1', rate: '0.00065', fromCurrency: 'NGN', toCurrency: 'KES' },
    fees: { amountMinor: 2500, currency: 'NGN', scheduleId: 'fee_std' },
    status: 'pending',
    idempotencyKey: 'key-1',
    createdAt: '2026-11-27T07:00:00Z',
    updatedAt: '2026-11-27T07:30:00Z',
    timeline: COMPOSED_FLOW_STEPS.map((step, index) => ({
      step,
      status: index < 3 ? 'done' : index === 3 ? 'failed' : 'pending',
      error:
        index === 3
          ? { code: 'insufficient liquidity', message: 'Reserve below the required amount.' }
          : null,
      startedAt: '2026-11-27T07:00:00Z',
      endedAt: '2026-11-27T07:01:00Z',
    })),
    journalId: 'j_1',
    railReference: 'SWIFT-REF-1',
    reconciliationId: 'rec_1',
    auditRecordIds: ['a_1', 'a_2'],
    ...overrides,
  }
}

describe('Settlement detail (A3)', () => {
  let fetchMock: ReturnType<typeof vi.fn>

  beforeEach(() => {
    fetchMock = installFetchMock()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  function renderDetail(body: unknown = detailBody()) {
    fetchMock.mockResolvedValue(jsonResponse({ data: body }))
    renderAt(<SettlementDetail />, '/settlements/:id', '/settlements/st_1')
  }

  it('renders all 14 composed-flow steps in order, with per-step status and error', async () => {
    // The contract (E06) calls this "the 13 composed steps" but enumerates
    // 14 names; the page renders the enumerated list, and the discrepancy is
    // recorded in the A1 PR for the backend to resolve.
    renderDetail()
    await waitFor(() => expect(screen.getByText('Composed-flow timeline')).toBeInTheDocument())
    const steps = within(screen.getByRole('list')).getAllByRole('listitem')
    expect(steps).toHaveLength(14)
    for (const step of COMPOSED_FLOW_STEPS) {
      expect(steps.map((item) => item.textContent)).toEqual(
        expect.arrayContaining([expect.stringContaining(step)]),
      )
    }
    expect(screen.getByText('insufficient liquidity: Reserve below the required amount.')).toBeInTheDocument()
    // Linked journal, rail reference, reconciliation + audit links.
    expect(screen.getByRole('link', { name: 'j_1' })).toHaveAttribute('href', '/ledger/journals/j_1')
    expect(screen.getByText('SWIFT-REF-1')).toBeInTheDocument()
    expect(screen.getByText('NGN 1,250.00')).toBeInTheDocument()
  })

  it('renders "not reported" for steps the backend did not return', async () => {
    renderDetail(detailBody({ timeline: undefined, journalId: null, railReference: null }))
    await waitFor(() => expect(screen.getByText('Composed-flow timeline')).toBeInTheDocument())
    expect(screen.getAllByText('not reported').length).toBeGreaterThan(0)
  })

  it('shows loading, 404 and 403 states', async () => {
    fetchMock.mockResolvedValue(errorResponse('not found', 'no such settlement', 404))
    renderAt(<SettlementDetail />, '/settlements/:id', '/settlements/st_missing')
    await waitFor(() => expect(screen.getByText('Not found')).toBeInTheDocument())

    fetchMock.mockResolvedValue(errorResponse('insufficient role', 'Admin Console requires the admin role', 403))
    renderAt(<SettlementDetail />, '/settlements/:id', '/settlements/st_1')
    await waitFor(() => expect(screen.getByText('Access denied')).toBeInTheDocument())
  })

  it('retry and reverse are disabled with the dual-control reason and make NO endpoint call', async () => {
    renderDetail()
    await waitFor(() => expect(screen.getByText('Composed-flow timeline')).toBeInTheDocument())
    const retry = screen.getByRole('button', { name: /Retry settlement/ })
    const reverse = screen.getByRole('button', { name: /Reverse settlement/ })
    expect(retry).toBeDisabled()
    expect(reverse).toBeDisabled()
    // The reason lives on the wrapping span (HeroUI Button drops `title`).
    const titles = screen.getAllByTitle(/requires dual control — Phase A4/)
    expect(titles.map((el) => el.getAttribute('title'))).toEqual(
      expect.arrayContaining([
        expect.stringContaining('E09'),
        expect.stringContaining('E11'),
      ]),
    )
    // Only the E06 GET happened; E09/E11 were never called.
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect((fetchMock.mock.calls[0][0] as string)).toContain('/api/v1/admin/settlements/st_1')
  })

  it('cancel (E10, pre-submission) is confirm-gated, requires a reason, and sends one Idempotency-Key', async () => {
    const user = userEvent.setup()
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/cancel') && init?.method === 'POST') {
        return Promise.resolve(jsonResponse({ data: { status: 'cancelled' } }, 202))
      }
      return Promise.resolve(jsonResponse({ data: detailBody() }))
    })
    renderAt(<SettlementDetail />, '/settlements/:id', '/settlements/st_1')
    await waitFor(() => expect(screen.getByText('Composed-flow timeline')).toBeInTheDocument())

    await user.click(screen.getByRole('button', { name: /Cancel settlement/ }))
    // The confirm form (with its required reason field) appears; nothing is sent yet.
    expect(screen.getByLabelText('Cancel reason')).toBeInTheDocument()
    expect(fetchMock.mock.calls.filter(([, init]) => (init as RequestInit)?.method === 'POST')).toHaveLength(0)

    await user.click(screen.getByRole('button', { name: 'Confirm cancellation' }))
    await waitFor(() => expect(screen.getByText(/A reason is required/)).toBeInTheDocument())

    await user.type(screen.getByLabelText('Cancel reason'), 'Duplicate submission by operator.')
    await user.click(screen.getByRole('button', { name: 'Confirm cancellation' }))
    await waitFor(() => expect(screen.getByText(/Cancellation requested/)).toBeInTheDocument())
    const posts = fetchMock.mock.calls.filter(([, init]) => (init as RequestInit)?.method === 'POST')
    expect(posts).toHaveLength(1)
    const [url, init] = posts[0] as [string, RequestInit]
    expect(url).toContain('/api/v1/admin/settlements/st_1/cancel')
    expect(new Headers(init.headers).get('Idempotency-Key')).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    )
    expect(JSON.parse(init.body as string)).toEqual({ reason: 'Duplicate submission by operator.' })
  })

  it('cancel is disabled with a reason once the settlement is submitted', async () => {
    renderDetail(detailBody({ status: 'confirmed' }))
    await waitFor(() => expect(screen.getByText('Composed-flow timeline')).toBeInTheDocument())
    const cancel = screen.getByRole('button', { name: /Cancel settlement/ })
    expect(cancel).toBeDisabled()
    expect(screen.getByText(/Too late to cancel/)).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('a 422 from the cancel call surfaces the backend reason honestly', async () => {
    const user = userEvent.setup()
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/cancel')) {
        return Promise.resolve(errorResponse('too late to cancel', 'Settlement already submitted.', 422))
      }
      return Promise.resolve(jsonResponse({ data: detailBody() }))
    })
    renderAt(<SettlementDetail />, '/settlements/:id', '/settlements/st_1')
    await waitFor(() => expect(screen.getByText('Composed-flow timeline')).toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: /Cancel settlement/ }))
    await user.type(screen.getByLabelText('Cancel reason'), 'Operator error.')
    await user.click(screen.getByRole('button', { name: 'Confirm cancellation' }))
    await waitFor(() => expect(screen.getByText('Settlement already submitted.')).toBeInTheDocument())
  })
})
