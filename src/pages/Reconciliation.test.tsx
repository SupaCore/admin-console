import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { configure, screen, waitFor } from '@testing-library/react'

// Slow shared-CPU runner: the default 1s waitFor flakes on first paint
// (vitest.config already gives interaction tests a 15s testTimeout).
configure({ asyncUtilTimeout: 10000 })
import userEvent from '@testing-library/user-event'
import Reconciliation, { currencyDisplayLabel, sideFieldLabel, sideValueText, varianceLabel } from './Reconciliation'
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

  it('no scope banner, side-joined currency/refs, and all-institution overview count', async () => {
    const resolved = [{
      breakId: 'brk_9', varianceMinor: 100, ageDays: 1, status: 'resolved',
      railSide: { amountMinor: 10100, currency: 'NGN', reference: 'rail_ref_1' },
      ledgerSide: { amountMinor: 10000, currency: 'NGN', settlementId: 'st_9' },
    }]
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/admin/overview')) return Promise.resolve(jsonResponse({ data: { openBreaks: { count: 1, oldestAgeDays: 2 } } }))
      if (url.includes('/admin/institutions')) return Promise.resolve(jsonResponse({ data: [{ id: '11111111-1111-4111-8111-111111111111', name: 'TEST Institution A' }] }))
      return Promise.resolve(jsonResponse({ data: resolved, page: PAGE }))
    })
    renderWithRouter(<Reconciliation />, '/reconciliation')
    await waitFor(() => expect(screen.getByText('brk_9')).toBeInTheDocument())
    expect(screen.queryByText(/Scope:/)).not.toBeInTheDocument()
    // This institution: 0 open / 1 resolved. All institutions (Overview): 1 open.
    expect(screen.getByText('Open breaks').parentElement?.textContent).toContain('0')
    expect(screen.getAllByText('Resolved')[0].parentElement?.textContent).toContain('1')
    await waitFor(() => expect(screen.getByText('Open breaks (all institutions)').parentElement?.textContent).toContain('1'))
    // Currency joined from the break sides: chart says NGN, never Unknown.
    expect(screen.getAllByText('Nigerian naira (NGN)').length).toBeGreaterThanOrEqual(1)
    expect(screen.queryByText('Unknown')).not.toBeInTheDocument()
    expect(screen.queryByText('unknown')).not.toBeInTheDocument()
    expect(screen.getByText('NGN 1.00')).toBeInTheDocument()
    expect(screen.getByText('st_9')).toBeInTheDocument()
    expect(screen.getByText('rail_ref_1')).toBeInTheDocument()
    // Batch genuinely absent: honest label, not a dash.
    expect(screen.getByText('Not reported')).toBeInTheDocument()
  })

  it('selector shows the institution name — no Loading choice, no raw reference', async () => {
    let releaseDirectory: (() => void) | undefined
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/admin/institutions')) {
        return new Promise((resolve) => {
          releaseDirectory = () =>
            resolve(jsonResponse({ data: [{ id: '11111111-1111-4111-8111-111111111111', name: 'TEST Institution A' }] }))
        })
      }
      if (url.includes('/admin/overview')) return Promise.resolve(jsonResponse({ data: { openBreaks: { count: 1 } } }))
      return Promise.resolve(jsonResponse({ data: BREAKS, page: PAGE }))
    })
    renderWithRouter(<Reconciliation />, '/reconciliation')
    await waitFor(() => expect(screen.getByText('brk_1')).toBeInTheDocument())
    // While the directory is in flight: skeleton, not a loading
    // choice and not the session institution's raw UUID.
    expect(screen.queryByText(/Loading choice/)).not.toBeInTheDocument()
    expect(screen.queryByText(/11111111-1111/)).not.toBeInTheDocument()
    expect(screen.getByLabelText('Institution filter')).toBeInTheDocument()
    releaseDirectory?.()
    // No institution in the URL: the session institution is
    // preselected and the selector labels it as yours.
    await waitFor(() =>
      expect(screen.getByLabelText('Institution filter')).toHaveTextContent('TEST Institution A (your institution)'),
    )
    expect(screen.queryByText(/Loading choice/)).not.toBeInTheDocument()
    expect(screen.queryByText(/11111111-1111/)).not.toBeInTheDocument()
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

describe('Reconciliation Open count (summary.open definition)', () => {
  let fetchMock: ReturnType<typeof vi.fn>
  beforeEach(() => { fetchMock = installFetchMock() })
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

  it('reads summary.open, not byStatus.open', async () => {
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/admin/overview')) return Promise.resolve(jsonResponse({ data: { openBreaks: { count: 9 } } }))
      if (url.includes('/admin/institutions')) return Promise.resolve(jsonResponse({ data: [{ id: '11111111-1111-4111-8111-111111111111', name: 'TEST Institution A' }] }))
      return Promise.resolve(jsonResponse({
        data: BREAKS,
        page: PAGE,
        meta: { summary: { open: 5, byStatus: { open: 1, explained: 4, resolved: 2 } } },
      }))
    })
    renderWithRouter(<Reconciliation />, '/reconciliation')
    await waitFor(() => expect(screen.getByText('Open breaks').parentElement?.textContent).toContain('5'))
    expect(screen.getByText('Open breaks').parentElement?.textContent).toContain('All pages')
  })

  it('page fallback counts explained breaks as open (not resolved)', async () => {
    const rows = [
      { ...BREAKS[0], breakId: 'brk_open', status: 'open' },
      { ...BREAKS[0], breakId: 'brk_exp', status: 'explained' },
      { ...BREAKS[0], breakId: 'brk_res', status: 'resolved' },
    ]
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/admin/overview')) return Promise.resolve(jsonResponse({ data: { openBreaks: { count: 2 } } }))
      if (url.includes('/admin/institutions')) return Promise.resolve(jsonResponse({ data: [{ id: '11111111-1111-4111-8111-111111111111', name: 'TEST Institution A' }] }))
      return Promise.resolve(jsonResponse({ data: rows, page: { ...PAGE, totalItems: 3 } }))
    })
    renderWithRouter(<Reconciliation />, '/reconciliation')
    await waitFor(() => expect(screen.getByText('brk_exp')).toBeInTheDocument())
    expect(screen.getByText('Open breaks').parentElement?.textContent).toContain('2')
    expect(screen.getByText('Open breaks').parentElement?.textContent).toContain('On this page')
  })
})

describe('Reconciliation plain labels (re-walk fix)', () => {
  it('currency full name + code; difference direction in words', () => {
    expect(currencyDisplayLabel('NGN')).toBe('Nigerian naira (NGN)')
    expect(currencyDisplayLabel('XXX')).toBe('Currency not reported')
    expect(varianceLabel(100)).toBe('Rail side is higher by')
    expect(varianceLabel(-100)).toBe('Ledger side is higher by')
    expect(varianceLabel(0)).toBe('No difference')
    expect(varianceLabel(null)).toBe('Difference not reported')
  })
  it('side fields/values are plain, never raw keys, JSON or full ids', () => {
    expect(sideFieldLabel('amountMinor')).toBe('Amount')
    expect(sideValueText('currency', 'NGN')).toBe('Nigerian naira (NGN)')
    expect(sideValueText('status', 'IN_REVIEW')).toBe('In Review')
    expect(sideValueText('meta', { a: 1 })).not.toContain('{')
  })
})

