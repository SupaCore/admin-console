import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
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
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse({ data: body })))
    renderAt(<SettlementDetail />, '/settlements/:id', '/settlements/st_1')
  }

  it('renders all 14 composed-flow steps in order, with per-step status and error', async () => {
    // The contract (E06) calls this "the 13 composed steps" but enumerates
    // 14 names; the page renders the enumerated list, and the discrepancy is
    // recorded in the A1 PR for the backend to resolve.
    renderDetail()
    await waitFor(() => expect(screen.getByText('What happened, step by step')).toBeInTheDocument())
    const steps = within(screen.getByRole('list')).getAllByRole('listitem')
    expect(steps).toHaveLength(14)
    // Plain-language step labels, in backend order.
    expect(steps[0].textContent).toContain('Check the asset')
    expect(steps.map((item) => item.textContent).join(' ')).toContain('Send to the rail')
    expect(steps.map((item) => item.textContent).join(' ')).toContain('Write the ledger journal')
    expect(screen.getByText('insufficient liquidity: Reserve below the required amount.')).toBeInTheDocument()
    // Linked journal, rail reference, reconciliation + audit links.
    expect(screen.getByRole('link', { name: 'j_1' })).toHaveAttribute('href', '/ledger/journals/j_1')
    expect(screen.getByText('SWIFT-REF-1')).toBeInTheDocument()
    // Summary metric plus the detail amount.
    expect(screen.getAllByText('NGN 1,250.00').length).toBeGreaterThanOrEqual(2)
  })

  it('renders "not reported" for steps the backend did not return', async () => {
    renderDetail(detailBody({ timeline: undefined, journalId: null, railReference: null }))
    await waitFor(() => expect(screen.getByText('What happened, step by step')).toBeInTheDocument())
    expect(screen.getByText(/No step detail reported yet/)).toBeInTheDocument()
    expect(screen.queryByText(/inferred/)).not.toBeInTheDocument()
  })

  it('shows loading, 404 and 403 states', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(errorResponse('not found', 'no such settlement', 404)))
    renderAt(<SettlementDetail />, '/settlements/:id', '/settlements/st_missing')
    await waitFor(() => expect(screen.getByText('Not found')).toBeInTheDocument())

    fetchMock.mockImplementation(() => Promise.resolve(errorResponse('insufficient role', 'Admin Console requires the admin role', 403)))
    renderAt(<SettlementDetail />, '/settlements/:id', '/settlements/st_1')
    await waitFor(() => expect(screen.getByText('Access denied')).toBeInTheDocument())
  })

  it('retry and reverse are unavailable until the status allows them, and make NO mutation call', async () => {
    renderDetail()
    await waitFor(() => expect(screen.getByText('What happened, step by step')).toBeInTheDocument())
    expect(screen.getByRole('button', { name: /Retry settlement/ })).toBeDisabled()
    expect(screen.getByRole('button', { name: /Reverse settlement/ })).toBeDisabled()
    expect(screen.getByTitle('Only a failed settlement can be retried')).toBeInTheDocument()
    expect(screen.getByTitle('Only a completed settlement can be reversed')).toBeInTheDocument()
    const mutations = fetchMock.mock.calls.filter(([, i]) => (i as RequestInit | undefined)?.method === 'POST')
    expect(mutations).toHaveLength(0)
  })

  it('failed settlement can file a retry for a second admin to approve', async () => {
    const user = userEvent.setup()
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/retry') && init?.method === 'POST') {
        return Promise.resolve(jsonResponse({ data: { approvalId: 'ap_retry_1', status: 'PENDING' } }, 202))
      }
      if (url.includes('/institutions')) return Promise.resolve(jsonResponse({ data: [], page: { page: 1, pageSize: 25, totalItems: 0, totalPages: 0 } }))
      return Promise.resolve(jsonResponse({ data: detailBody({ status: 'failed' }) }))
    })
    renderAt(<SettlementDetail />, '/settlements/:id', '/settlements/st_1')
    await waitFor(() => expect(screen.getByText('What happened, step by step')).toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: /Retry settlement/ }))
    fireEvent.change(screen.getByLabelText('Retry reason'), { target: { value: 'Rail is back.' } })
    await user.click(screen.getByRole('button', { name: 'Request retry' }))
    await waitFor(() => expect(screen.getByText(/second, different admin must approve/)).toBeInTheDocument())
    const calls = fetchMock.mock.calls.filter(([u, i]) => (u as string).includes('/retry') && (i as RequestInit).method === 'POST')
    expect(calls).toHaveLength(1)
    expect(new Headers((calls[0][1] as RequestInit).headers).get('Idempotency-Key')).toBeTruthy()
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
    await waitFor(() => expect(screen.getByText('What happened, step by step')).toBeInTheDocument())

    await user.click(screen.getByRole('button', { name: /Cancel settlement/ }))
    // The confirm form (with its required reason field) appears; nothing is sent yet.
    expect(screen.getByLabelText('Cancel reason')).toBeInTheDocument()
    expect(fetchMock.mock.calls.filter(([, init]) => (init as RequestInit)?.method === 'POST')).toHaveLength(0)

    await user.click(screen.getByRole('button', { name: 'Confirm cancellation' }))
    await waitFor(() => expect(screen.getByText(/A reason is required/)).toBeInTheDocument())

    fireEvent.change(screen.getByLabelText('Cancel reason'), { target: { value: 'Duplicate submission by operator.' } })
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
    await waitFor(() => expect(screen.getByText('What happened, step by step')).toBeInTheDocument())
    const cancel = screen.getByRole('button', { name: /Cancel settlement/ })
    expect(cancel).toBeDisabled()
    expect(screen.getByText(/Too late to cancel/)).toBeInTheDocument()
    expect(fetchMock.mock.calls.filter(([, i]) => (i as RequestInit | undefined)?.method === 'POST')).toHaveLength(0)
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
    await waitFor(() => expect(screen.getByText('What happened, step by step')).toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: /Cancel settlement/ }))
    fireEvent.change(screen.getByLabelText('Cancel reason'), { target: { value: 'Operator error.' } })
    await user.click(screen.getByRole('button', { name: 'Confirm cancellation' }))
    await waitFor(() => expect(screen.getByText('Settlement already submitted.')).toBeInTheDocument())
  })

  it('a completed settlement with no timeline derives Done steps and reports missing fields honestly', async () => {
    renderDetail(detailBody({
      status: 'completed',
      timeline: null,
      rail: '',
      corridor: '',
      fx: null,
      fees: null,
      updatedAt: undefined,
      completedAt: '2026-11-27T07:45:00Z',
      journalId: null,
      railReference: null,
      reconciliationId: null,
      auditRecordIds: [],
    }))
    await waitFor(() => expect(screen.getByText('What happened, step by step')).toBeInTheDocument())
    // Collapsed: one summary line, no repeated inferred steps.
    expect(screen.getByText('Completed — all steps finished.')).toBeInTheDocument()
    expect(screen.queryByText(/inferred/)).not.toBeInTheDocument()
    expect(screen.queryByRole('list')).not.toBeInTheDocument()
    // Missing rail/corridor/FX/fee/updated say so; the real completed
    // timestamp is shown under its own label, not as "Updated".
    expect(screen.getByText('Rail: Not reported')).toBeInTheDocument()
    expect(screen.getByText('Corridor: Not reported')).toBeInTheDocument()
    expect(screen.getByText('FX: not reported.')).toBeInTheDocument()
    expect(screen.getByText('Fees: not reported.')).toBeInTheDocument()
    expect(screen.getByText('Updated: Not reported')).toBeInTheDocument()
    expect(screen.getByText(/Completed: /)).toBeInTheDocument()
  })

  it('surfaces rail/corridor/FX/fee carried under alias wire names', async () => {
    renderDetail(detailBody({
      rail: undefined,
      corridor: undefined,
      railId: 'xrpl',
      corridorId: 'NG-US',
      fx: null,
      fxRate: '1.5',
      fees: null,
      feeMinor: 25,
      feeCurrency: 'NGN',
    }))
    await waitFor(() => expect(screen.getByText('What happened, step by step')).toBeInTheDocument())
    expect(screen.getByText('Rail: xrpl')).toBeInTheDocument()
    expect(screen.getByText('Corridor: NG-US')).toBeInTheDocument()
    expect(screen.getByText(/FX:.*@ 1\.5/)).toBeInTheDocument()
    expect(screen.getByText('NGN 0.25')).toBeInTheDocument()
  })
})
