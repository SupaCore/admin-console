import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { configure, screen, waitFor } from '@testing-library/react'
configure({ asyncUtilTimeout: 10000 })
import userEvent from '@testing-library/user-event'
import IssuerExecutionQueue from './IssuerExecutionQueue'
import {
  errorResponse,
  fetchCallsTo,
  installFetchMock,
  jsonResponse,
  renderWithRouter,
} from '../test-helpers'

const PAGE = { page: 1, pageSize: 200, totalItems: 2, totalPages: 1 }
const HELD = {
  approval_id: 'appr-1',
  request_id: 'req-1',
  institution_id: 'inst-alpha',
  kind: 'issuance.issue',
  execution_key: 'issuer-exec:appr-1',
  status: 'held',
  state: 'held',
  next_step: 'reserve',
  attempts: 0,
  next_attempt_at: '2026-12-21T10:00:00Z',
  claimed_by: null,
  lease_until: null,
  steps: { screening: { reference: 'scr-1', journal_reference: null, detail: null, at: '2026-12-21T09:00:00Z' } },
  last_error_code: 'reserve_not_configured',
  last_error: 'reserve held: reserve_not_configured',
  created_at: '2026-12-21T09:00:00Z',
  updated_at: '2026-12-21T09:05:00Z',
  completed_at: null,
  subject: { label: 'Issue TESTUSD', sublabel: 'REQ-1', status: 'held' },
  amount: { amount_minor: '151050', asset_code: 'TESTUSD', decimals: 2 },
}
const DONE = {
  ...HELD,
  approval_id: 'appr-2',
  request_id: 'req-2',
  status: 'succeeded',
  state: 'completed',
  next_step: null,
  attempts: 1,
  steps: {
    screening: HELD.steps.screening,
    reserve: { reference: 'res-1', journal_reference: null, detail: null, at: HELD.created_at },
    ledger: { reference: 'led-1', journal_reference: null, detail: null, at: HELD.created_at },
    adapter: { reference: 'adp-1', journal_reference: 'jr-1', detail: null, at: HELD.created_at },
    reconcile: { reference: 'rec-1', journal_reference: null, detail: null, at: HELD.created_at },
  },
  last_error_code: null,
  last_error: null,
  completed_at: '2026-12-21T09:10:00Z',
  subject: { label: 'Issue TESTUSD', sublabel: 'REQ-2', status: 'completed' },
}

describe('Issuer execution queue page', () => {
  let fetchMock: ReturnType<typeof vi.fn>
  beforeEach(() => { fetchMock = installFetchMock() })
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

  it('renders named states, progress, amount and held reason; read-only', async () => {
    fetchMock.mockImplementation((url: string) =>
      Promise.resolve(
        url.includes('execution-queue')
          ? jsonResponse({ data: [HELD, DONE], page: PAGE })
          : jsonResponse({ data: [], page: PAGE }),
      ),
    )
    renderWithRouter(<IssuerExecutionQueue />, '/issuer-execution-queue')
    expect(await screen.findByText('REQ-1 · TESTUSD 1,510.50')).toBeInTheDocument()
    expect(screen.getAllByText('Held').length).toBeGreaterThanOrEqual(1)
    expect(screen.getByText('reserve held: reserve_not_configured')).toBeInTheDocument()
    expect(screen.getByText('Next: Reserve check')).toBeInTheDocument()
    expect(screen.getAllByText('Completed').length).toBeGreaterThanOrEqual(1)
    expect(
      screen.getByText('Screening → Reserve check → Ledger check → Execution → Reconciliation'),
    ).toBeInTheDocument()
    expect(fetchCallsTo(fetchMock, '/api/v1/admin/issuer-approvals/execution-queue?limit=200')).toHaveLength(1)
    // No mutation is offered.
    expect(screen.queryByRole('button', { name: /retry|release|approve|execute/i })).not.toBeInTheDocument()
  })

  it('search filters by reason without a refetch loop', async () => {
    const user = userEvent.setup()
    fetchMock.mockImplementation((url: string) =>
      Promise.resolve(
        url.includes('execution-queue')
          ? jsonResponse({ data: [HELD, DONE], page: PAGE })
          : jsonResponse({ data: [], page: PAGE }),
      ),
    )
    renderWithRouter(<IssuerExecutionQueue />, '/issuer-execution-queue')
    await screen.findByText('REQ-2 · TESTUSD 1,510.50')
    await user.type(screen.getByLabelText(/Search by institution/), 'reserve_not_configured')
    await waitFor(() => expect(screen.queryByText('REQ-2 · TESTUSD 1,510.50')).not.toBeInTheDocument())
    expect(screen.getByText('REQ-1 · TESTUSD 1,510.50')).toBeInTheDocument()
  })

  it('empty and error states are honest', async () => {
    fetchMock.mockImplementation(() =>
      Promise.resolve(jsonResponse({ data: [], page: { ...PAGE, totalItems: 0, totalPages: 0 } })),
    )
    renderWithRouter(<IssuerExecutionQueue />, '/issuer-execution-queue')
    expect(await screen.findByText('No executions yet')).toBeInTheDocument()
  })

  it('403 surfaces as an error state, not an empty queue', async () => {
    fetchMock.mockImplementation((url: string) =>
      Promise.resolve(
        url.includes('execution-queue')
          ? errorResponse('insufficient_role', 'admin role required', 403)
          : jsonResponse({ data: [], page: PAGE }),
      ),
    )
    renderWithRouter(<IssuerExecutionQueue />, '/issuer-execution-queue')
    await waitFor(() => expect(screen.queryByText('No executions yet')).not.toBeInTheDocument())
    expect(await screen.findByText(/admin role required|not allowed|permission/i)).toBeInTheDocument()
  })
})
