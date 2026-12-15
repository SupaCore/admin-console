import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { configure, screen, waitFor } from '@testing-library/react'

// Slow shared-CPU runner: the default 1s waitFor flakes on first paint
// (vitest.config already gives interaction tests a 15s testTimeout).
configure({ asyncUtilTimeout: 10000 })
import userEvent from '@testing-library/user-event'
import Reconciliation from './Reconciliation'
import {
  errorResponse,
  installFetchMock,
  jsonResponse,
  renderWithRouter,
} from '../test-helpers'

const PAGE = { page: 1, pageSize: 25, totalItems: 1, totalPages: 1 }

const BREAKS = [
  {
    breakId: 'brk_1',
    settlementId: 'st_1',
    railReference: 'rail_ref_9',
    batchId: 'batch_7',
    varianceMinor: 100,
    currency: 'NGN',
    ageDays: 3,
    status: 'open',
    railSide: { amountMinor: 125100, currency: 'NGN', reference: 'rail_ref_9' },
    ledgerSide: { amountMinor: 125000, currency: 'NGN', reference: 'st_1' },
  },
]

const BREAK_DETAIL = {
  ...BREAKS[0],
  auditRecordIds: ['audit_1'],
}

describe('Reconciliation breaks (A9)', () => {
  let fetchMock: ReturnType<typeof vi.fn>

  beforeEach(() => {
    fetchMock = installFetchMock()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  it('lists breaks via E29 with internal ID, rail ref, batch and variance', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse({ data: BREAKS, page: PAGE })))
    renderWithRouter(<Reconciliation />, '/reconciliation')
    await waitFor(() => expect(screen.getByText('brk_1')).toBeInTheDocument())
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('/api/v1/admin/reconciliation/breaks') && String(url).includes('institutionId=11111111-1111-4111-8111-111111111111'))).toBe(true)
    expect(screen.getByLabelText(/Institution/)).toBeInTheDocument()
    expect(screen.getByText('rail_ref_9')).toBeInTheDocument()
    expect(screen.getByText('batch_7')).toBeInTheDocument()
    expect(screen.getByText('NGN 1.00')).toBeInTheDocument()
  })

  it('detail shows both sides compared, not a caller-supplied diff', async () => {
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/api/v1/admin/reconciliation/breaks/brk_1')) {
        return Promise.resolve(jsonResponse({ data: BREAK_DETAIL }))
      }
      return Promise.resolve(jsonResponse({ data: BREAKS, page: PAGE }))
    })
    const user = userEvent.setup()
    renderWithRouter(<Reconciliation />, '/reconciliation')
    await waitFor(() => expect(screen.getByText('brk_1')).toBeInTheDocument())
    await user.click(screen.getByText('Compare sides'))
    await waitFor(() => expect(screen.getByText('Rail side (rail report)')).toBeInTheDocument())
    expect(screen.getByText('Ledger side (ledger / settlement)')).toBeInTheDocument()
    expect(screen.getByText('NGN 1,251.00')).toBeInTheDocument()
    expect(screen.getByText('NGN 1,250.00')).toBeInTheDocument()
  })

  it('resolving a break posts E30 with a resolution and reloads', async () => {
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/variances/brk_1/resolve') && init?.method === 'POST') {
        return Promise.resolve(jsonResponse({ data: { ok: true } }))
      }
      if (url.includes('/api/v1/admin/reconciliation/breaks/brk_1')) {
        return Promise.resolve(jsonResponse({ data: BREAK_DETAIL }))
      }
      return Promise.resolve(jsonResponse({ data: BREAKS, page: PAGE }))
    })
    const user = userEvent.setup()
    renderWithRouter(<Reconciliation />, '/reconciliation')
    await waitFor(() => expect(screen.getByText('brk_1')).toBeInTheDocument())
    await user.click(screen.getByText('Compare sides'))
    await waitFor(() => expect(screen.getByText('Resolve break')).toBeInTheDocument())
    await user.click(screen.getByLabelText('Resolution note'))
    await user.paste('1 NGN timing difference, rail fee posted a day late')
    await user.click(screen.getByText('Resolve break'))
    await waitFor(() => expect(screen.getByText(/Break brk_1 resolved/)).toBeInTheDocument())
    const calls = fetchMock.mock.calls.map(([url]) => url as string)
    expect(calls.some((url) => url.includes('/api/v1/admin/reconciliation/variances/brk_1/resolve'))).toBe(true)
  })

  it('shows the empty and 403 states', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse({ data: [], page: { page: 1, pageSize: 25, totalItems: 0, totalPages: 0 } })))
    const { unmount } = renderWithRouter(<Reconciliation />, '/reconciliation')
    await waitFor(() => expect(screen.getByText('No reconciliation breaks match')).toBeInTheDocument())
    unmount()

    fetchMock.mockImplementation(() => Promise.resolve(errorResponse('insufficient role', 'Admin Console requires the admin role', 403)))
    renderWithRouter(<Reconciliation />, '/reconciliation')
    await waitFor(() => expect(screen.getByText('Access denied')).toBeInTheDocument())
  })
})
