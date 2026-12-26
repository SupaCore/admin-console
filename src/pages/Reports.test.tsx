import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import Reports from './Reports'
import {
  errorResponse,
  installFetchMock,
  jsonResponse,
  renderWithRouter,
} from '../test-helpers'

const PAGE = { page: 1, pageSize: 25, totalItems: 1, totalPages: 1 }

const REPORT = {
  period: '2026-11-01/2026-11-30',
  from: '2026-11-01',
  to: '2026-11-30',
  institutionId: null,
  figures: {
    totalVolume: '1250000.00',
    days: 30,
    settlements: 42,
    succeeded: 40,
    failed: 2,
    daily: [
      { date: '2026-11-01', volume: '100.00', completedCount: 3, failedCount: 0 },
    ],
  },
  figureSource: 'settlement analytics',
  ledgerReconciliation: { status: 'matched' },
  analytics: null,
  reconciliation: { openBreaks: 3 },
  treasuryReports: null,
  monthEndClose: null,
  correctionAfterClose: null,
}

const CLOSED = [
  {
    period: '2026-10',
    figures: {},
    reconciliationSignoff: 'signed',
    signatories: [
      { by: 'super_carol', role: 'admin', at: '2026-11-02T09:00:00Z' },
      { by: 'comp_dan', role: 'compliance', at: '2026-11-02T09:30:00Z' },
    ],
    approvalId: 'ap_me_1',
    closedAt: '2026-11-02T09:30:00Z',
  },
]

describe('Reporting & statements (A21, E100–E102)', () => {
  let fetchMock: ReturnType<typeof vi.fn>

  beforeEach(() => {
    fetchMock = installFetchMock()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  function mockAll() {
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/month-end/close') && init?.method === 'POST') {
        return Promise.resolve(
          jsonResponse(
            {
              data: {
                approvalId: 'ap_me_2',
                action: 'month-end.close',
                targetType: 'period',
                targetId: '2026-11',
                makerId: 'super_carol',
                status: 'PENDING',
                reason: 'Close November.',
                createdAt: '2026-12-04T08:00:00Z',
                expiresAt: '2026-12-05T08:00:00Z',
                requiredSignoffs: 2,
                decisions: [],
              },
            },
            202,
          ),
        )
      }
      if (url.includes('/month-end')) {
        return Promise.resolve(jsonResponse({ data: CLOSED, page: PAGE }))
      }
      return Promise.resolve(jsonResponse({ data: REPORT }))
    })
  }

  it('renders backend-computed figures with their named sources', async () => {
    mockAll()
    renderWithRouter(<Reports />, '/reports')
    await waitFor(() => expect(screen.getByText(/report — all institutions/)).toBeInTheDocument())
    expect(screen.getByText('Settlements')).toBeInTheDocument()
    expect(screen.getByText('42')).toBeInTheDocument()
    expect(screen.getByText(/Source: Settlement Analytics/)).toBeInTheDocument()
    expect(screen.queryByText('undefined')).not.toBeInTheDocument()
    expect(screen.queryByText(/\[object Object\]/)).not.toBeInTheDocument()
    // Closed periods list, newest first, with both signatories.
    expect(screen.getByText('2026-10')).toBeInTheDocument()
    expect(screen.getByText(/Super Carol \(Admin\), Comp Dan \(Compliance\)/)).toBeInTheDocument()
    expect(screen.queryByText('ap_me_1')).not.toBeInTheDocument()
    expect(screen.getByText('Approved')).toBeInTheDocument()
    expect(screen.getByText(/Last updated:/)).toBeInTheDocument()
  })

  it('totalVolume + totalVolumeMinor collapse to one money-formatted row', async () => {
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/month-end')) {
        return Promise.resolve(jsonResponse({ data: [], page: PAGE }))
      }
      return Promise.resolve(jsonResponse({ data: {
        ...REPORT,
        figures: {
          totalVolumeMinor: 3140100, totalVolume: 3140100, currency: 'USD',
          settlements: 10, settlementCount: 10, succeeded: 6, failed: 3,
          daily: [{ date: '2026-11-01', volume: 10000, completedCount: 3, failedCount: 0 }],
        },
      } }))
    })
    renderWithRouter(<Reports />, '/reports')
    await waitFor(() => expect(screen.getByText(/report — all institutions/)).toBeInTheDocument())
    expect(screen.getAllByText('Total settled volume')).toHaveLength(1)
    expect(screen.getAllByText(/USD 31,401\.00/)).toHaveLength(1)
    expect(screen.queryByText(/minor units/)).not.toBeInTheDocument()
    expect(screen.getAllByText('Settlements')).toHaveLength(1)
  })

  it('shows the 403 state for a non-admin role (report and closed-periods list)', async () => {
    // Fresh error Response per call: a shared Response body can only be read once.
    fetchMock.mockImplementation(() =>
      Promise.resolve(errorResponse('insufficient role', 'Admin Console requires the admin role', 403)),
    )
    renderWithRouter(<Reports />, '/reports')
    await waitFor(() => expect(screen.getAllByText('Access denied')).toHaveLength(2))
  })

  it('month-end close creates a pending approval (E101, 202) and names the two sign-offs', async () => {
    const user = userEvent.setup()
    mockAll()
    renderWithRouter(<Reports />, '/reports')
    await waitFor(() => expect(screen.getByText(/report — all institutions/)).toBeInTheDocument())
    fireEvent.change(screen.getByLabelText('Month-end close period'), { target: { value: '2026-11' } })
    await user.click(screen.getByRole('button', { name: 'Request month-end close' }))
    await waitFor(() =>
      expect(screen.getByText(/Month-end close requested for 2026-11 \(Pending\)/)).toBeInTheDocument(),
    )
    expect(screen.getByText(/An admin and a compliance officer must sign off/)).toBeInTheDocument()
    expect(screen.queryByText(/Two distinct sign-offs required/)).not.toBeInTheDocument()
    const closeCalls = fetchMock.mock.calls.filter(([u, i]) => (u as string).includes('/month-end/close') && (i as RequestInit).method === 'POST')
    expect(closeCalls).toHaveLength(1)
    expect(new Headers((closeCalls[0][1] as RequestInit).headers).get('Idempotency-Key')).toBeTruthy()
  })

  it('governance: legacy string signatories, daily success/failed, major units', async () => {
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/month-end')) {
        return Promise.resolve(jsonResponse({ data: [{
          period: '2026-09', figures: {},
          signatories: ['harness-uuid-1 (admin)', 'comp-uuid-2 (compliance)'],
          approvalId: 'ap_me_0', closedAt: '2026-10-02T09:30:00Z',
        }], page: PAGE }))
      }
      return Promise.resolve(jsonResponse({ data: {
        ...REPORT,
        figures: { totalVolume: 3140100, currency: 'USD', settlements: 10, succeeded: 6, failed: 3, other: 1,
          daily: [{ date: '2026-12-04', volume: 14750000, count: 9, success: 6, failed: 3 }] },
      }, meta: { unavailable: ['ledger reconciliation mismatch: analytics and ledger figures disagree'] } }))
    })
    renderWithRouter(<Reports />, '/reports')
    await waitFor(() => expect(screen.getByText(/USD 31,401\.00/)).toBeInTheDocument())
    expect(screen.getByText(/Other \(pending/)).toBeInTheDocument()
    expect(screen.getByText(/mismatch/)).toBeInTheDocument()
    expect(screen.getByText(/Harness Uuid 1 \(Admin\), Comp Uuid 2 \(Compliance\)/)).toBeInTheDocument()
    expect(screen.queryByText(/System \(undefined\)/)).not.toBeInTheDocument()
    expect(screen.queryByText(/minor units, as returned/)).not.toBeInTheDocument()
  })
})
