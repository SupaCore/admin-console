import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { configure, fireEvent, screen, waitFor } from '@testing-library/react'
configure({ asyncUtilTimeout: 10000 })
import userEvent from '@testing-library/user-event'
import Approvals from './Approvals'
import ApprovalDetail from './ApprovalDetail'
import { errorResponse, fetchCallsTo, installFetchMock, jsonResponse, renderAt, renderWithRouter } from '../test-helpers'

const PAGE = { page: 1, pageSize: 25, totalItems: 2, totalPages: 1 }
const ROWS = [
  { approvalId: 'ap_1', action: 'kill-switch', targetType: 'global', targetId: 'pause', makerId: 'super_carol', status: 'PENDING', reason: 'Rail outage on swift.', createdAt: '2026-12-04T08:00:00Z', expiresAt: '2026-12-05T08:00:00Z', requiredSignoffs: 1, decisions: [], executeError: null },
  { approvalId: 'ap_2', action: 'month-end.close', targetType: 'period', targetId: '2026-11', makerId: 'super_dan', status: 'PENDING', reason: 'Close November.', createdAt: '2026-12-04T09:00:00Z', expiresAt: '2026-12-05T09:00:00Z', requiredSignoffs: 2, decisions: [{ by: 'ops_alice', role: 'admin', at: '2026-12-04T09:30:00Z' }], executeError: null },
]

describe('Approvals (Wave B)', () => {
  let fetchMock: ReturnType<typeof vi.fn>
  beforeEach(() => { fetchMock = installFetchMock() })
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

  it('lists requests and links each to its detail page', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse({ data: ROWS, page: PAGE })))
    renderWithRouter(<Approvals />, '/approvals')
    const link = await screen.findByRole('link', { name: 'Pause everything (kill switch)' })
    expect(link).toHaveAttribute('href', '/approvals/ap_1')
    expect(screen.getByText(/1 \/ 2/)).toBeInTheDocument()
    expect(screen.getAllByText('PENDING')).toHaveLength(2)
    expect(screen.queryByText(/Planned/)).not.toBeInTheDocument()
  })

  it('search filters by name reactively and status filter is sent as a query param', async () => {
    const user = userEvent.setup()
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse({ data: ROWS, page: PAGE })))
    renderWithRouter(<Approvals />, '/approvals')
    await screen.findByRole('link', { name: 'Pause everything (kill switch)' })
    await user.type(screen.getByLabelText('Search approvals by name'), 'November')
    await waitFor(() => expect(screen.queryByRole('link', { name: 'Pause everything (kill switch)' })).not.toBeInTheDocument())
    await user.clear(screen.getByLabelText('Search approvals by name'))
    await user.click(screen.getByLabelText('Status filter'))
    await user.click(await screen.findByRole('option', { name: 'PENDING' }))
    await waitFor(() => expect(fetchCallsTo(fetchMock, 'status=PENDING')).toHaveLength(1))
  })

  it('empty and 403 states', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse({ data: [], page: { page: 1, pageSize: 25, totalItems: 0, totalPages: 0 } })))
    renderWithRouter(<Approvals />, '/approvals')
    await waitFor(() => expect(screen.getByText('No approval requests')).toBeInTheDocument())
  })

  it('detail page shows the diff and approves with a reason and idempotency key', async () => {
    const user = userEvent.setup()
    const row = { ...ROWS[0], action: 'institution.create', payload: { name: 'Demo Bank', legalName: 'Demo Bank Ltd', jurisdiction: 'NG', openingLimitCurrency: 'JPY', openingLimitMinor: 500000 } }
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/approve') && init?.method === 'POST') return Promise.resolve(jsonResponse({ data: { ...row, status: 'APPROVED' } }))
      return Promise.resolve(jsonResponse({ data: row }))
    })
    renderAt(<ApprovalDetail />, '/approvals/:id', '/approvals/ap_1')
    await waitFor(() => expect(screen.getByText('What changes')).toBeInTheDocument())
    expect(screen.getByText('Demo Bank Ltd')).toBeInTheDocument()
    expect(screen.getByText('JPY 500,000')).toBeInTheDocument()
    // Reject without a reason is refused locally.
    await user.click(screen.getByRole('button', { name: 'Reject' }))
    await waitFor(() => expect(screen.getByText('A reason is required to approve or reject.')).toBeInTheDocument())
    fireEvent.change(screen.getByLabelText('Decision reason'), { target: { value: 'Verified.' } })
    await user.click(screen.getByRole('button', { name: 'Approve' }))
    await waitFor(() => expect(screen.getByText(/ap_1 approved/)).toBeInTheDocument())
    const approveCalls = fetchMock.mock.calls.filter(([u]) => (u as string).includes('/approve'))
    expect(approveCalls).toHaveLength(1)
    expect(new Headers((approveCalls[0][1] as RequestInit).headers).get('Idempotency-Key')).toBeTruthy()
  })

  it('detail renders a null-decisions record instead of crashing', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse({ data: { ...ROWS[0], decisions: null, requiredSignoffs: null } })))
    renderAt(<ApprovalDetail />, '/approvals/:id', '/approvals/ap_1')
    await waitFor(() => expect(screen.getByText(/0 \/ 0/)).toBeInTheDocument())
  })

  it('403 on the list', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(errorResponse('insufficient role', 'no', 403)))
    renderWithRouter(<Approvals />, '/approvals')
    await waitFor(() => expect(screen.getByText('Access denied')).toBeInTheDocument())
  })
})
