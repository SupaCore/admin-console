import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import Approvals from './Approvals'
import {
  errorResponse,
  fetchCallsTo,
  installFetchMock,
  jsonResponse,
  renderWithRouter,
} from '../test-helpers'

const PAGE = { page: 1, pageSize: 25, totalItems: 2, totalPages: 1 }

const ROWS = [
  {
    approvalId: 'ap_1',
    action: 'kill-switch',
    targetType: 'global',
    targetId: 'pause',
    makerId: 'super_carol',
    approverId: null,
    status: 'PENDING',
    reason: 'Rail outage on swift.',
    createdAt: '2026-12-04T08:00:00Z',
    decidedAt: null,
    expiresAt: '2026-12-05T08:00:00Z',
    requiredSignoffs: 1,
    decisions: [],
    executedAt: null,
    executeError: null,
  },
  {
    approvalId: 'ap_2',
    action: 'month-end.close',
    targetType: 'period',
    targetId: '2026-11',
    makerId: 'super_dan',
    approverId: 'ops_alice',
    status: 'PENDING',
    reason: 'Close November.',
    createdAt: '2026-12-04T09:00:00Z',
    decidedAt: null,
    expiresAt: '2026-12-05T09:00:00Z',
    requiredSignoffs: 2,
    decisions: [{ by: 'ops_alice', role: 'admin', at: '2026-12-04T09:30:00Z' }],
    executedAt: null,
    executeError: null,
  },
]

describe('Approvals queue — dual control (A4, E22/E22b)', () => {
  let fetchMock: ReturnType<typeof vi.fn>

  beforeEach(() => {
    fetchMock = installFetchMock()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  it('lists requests with action, target, maker, sign-offs, status and expiry', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse({ data: ROWS, page: PAGE })))
    renderWithRouter(<Approvals />, '/approvals')
    await waitFor(() => expect(screen.getByText('ap_1')).toBeInTheDocument())
    expect(screen.getByText('Pause everything (kill switch)')).toBeInTheDocument()
    expect(screen.getByText('pause')).toBeInTheDocument()
    expect(screen.getByText('super_carol')).toBeInTheDocument()
    // Month-end partial sign-off: 1 of 2, still PENDING. The sign-offs cell
    // reads "1 / 2 (ops_alice (admin))", so exact-string getByText can never
    // match — a regex matches the cell's full text.
    expect(screen.getByText(/1 \/ 2/)).toBeInTheDocument()
    expect(screen.getByText(/ops_alice \(admin\)/)).toBeInTheDocument()
    expect(screen.getAllByText('PENDING')).toHaveLength(2)
    // Explicit refresh + last updated are rendered.
    expect(screen.getByText(/Last updated:/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeInTheDocument()
  })

  it('shows the empty state when no requests match', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse({ data: [], page: { page: 1, pageSize: 25, totalItems: 0, totalPages: 0 } })))
    renderWithRouter(<Approvals />, '/approvals')
    await waitFor(() => expect(screen.getByText('No approval requests')).toBeInTheDocument())
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
  })

  it('shows the 403 state for a non-admin role', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(errorResponse('insufficient role', 'Admin Console requires the admin role', 403)))
    renderWithRouter(<Approvals />, '/approvals')
    await waitFor(() => expect(screen.getByText('Access denied')).toBeInTheDocument())
  })

  it('status filter is sent as a query param', async () => {
    const user = userEvent.setup()
    // Fresh Response per call: a shared Response body can only be read once.
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse({ data: ROWS, page: PAGE })))
    renderWithRouter(<Approvals />, '/approvals')
    await waitFor(() => expect(screen.getByText('ap_1')).toBeInTheDocument())
    await user.click(screen.getByLabelText('Status filter'))
    await user.click(await screen.findByRole('option', { name: 'PENDING' }))
    await waitFor(() => expect(fetchCallsTo(fetchMock, 'status=PENDING')).toHaveLength(1))
  })

  it('approve posts to /approve with a reason and one Idempotency-Key', async () => {
    const user = userEvent.setup()
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/approve') && init?.method === 'POST') {
        return Promise.resolve(jsonResponse({ data: { ...ROWS[0], status: 'APPROVED' } }))
      }
      return Promise.resolve(jsonResponse({ data: ROWS, page: PAGE }))
    })
    renderWithRouter(<Approvals />, '/approvals')
    await waitFor(() => expect(screen.getByText('ap_1')).toBeInTheDocument())
    await user.click(screen.getAllByRole('button', { name: 'Decide' })[0])
    fireEvent.change(screen.getByLabelText('Decision reason'), { target: { value: 'Verified.' } })
    await user.click(screen.getByRole('button', { name: 'Approve' }))
    await waitFor(() =>
      expect(screen.getByText(/ap_1 approved/)).toBeInTheDocument(),
    )
    const approveCalls = fetchMock.mock.calls.filter(([u]) => (u as string).includes('/approve'))
    expect(approveCalls).toHaveLength(1)
    const approveInit = approveCalls[0][1] as RequestInit
    expect(approveInit.method).toBe('POST')
    expect(new Headers(approveInit.headers).get('Idempotency-Key')).toBeTruthy()
    expect((approveCalls[0][0] as string)).toContain('/api/v1/admin/approvals/ap_1/approve')
  })

  it('two decisions from one mounted page carry different Idempotency-Keys', async () => {
    // Regression: the decide key used to be generated once per component
    // mount, so every decision on the page reused the first key and the
    // backend's idempotency dedupe could return the first decision's
    // result for a second, distinct decision.
    const user = userEvent.setup()
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/approve') && init?.method === 'POST') {
        const id = (url as string).includes('ap_2') ? 'ap_2' : 'ap_1'
        return Promise.resolve(jsonResponse({ data: { ...ROWS[0], approvalId: id, status: 'APPROVED' } }))
      }
      return Promise.resolve(jsonResponse({ data: ROWS, page: PAGE }))
    })
    renderWithRouter(<Approvals />, '/approvals')
    await waitFor(() => expect(screen.getByText('ap_1')).toBeInTheDocument())
    await user.click(screen.getAllByRole('button', { name: 'Decide' })[0])
    fireEvent.change(screen.getByLabelText('Decision reason'), { target: { value: 'Verified first.' } })
    await user.click(screen.getByRole('button', { name: 'Approve' }))
    await waitFor(() => expect(screen.getByText(/ap_1 approved/)).toBeInTheDocument())
    // Second, distinct decision on ap_2 — same mounted page.
    await waitFor(() => expect(screen.getByText('ap_2')).toBeInTheDocument())
    await user.click(screen.getAllByRole('button', { name: 'Decide' })[1])
    fireEvent.change(screen.getByLabelText('Decision reason'), { target: { value: 'Verified second.' } })
    await user.click(screen.getByRole('button', { name: 'Approve' }))
    await waitFor(() => expect(screen.getByText(/ap_2 approved/)).toBeInTheDocument())
    const approveCalls = fetchMock.mock.calls.filter(([u]) => (u as string).includes('/approve'))
    expect(approveCalls).toHaveLength(2)
    const keys = approveCalls.map(([, init]) =>
      new Headers((init as RequestInit).headers).get('Idempotency-Key'),
    )
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
    expect(keys[0]).toMatch(uuid)
    expect(keys[1]).toMatch(uuid)
    expect(keys[0]).not.toBe(keys[1])
  })

  it('reject requires a reason and posts to /reject', async () => {
    const user = userEvent.setup()
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/reject') && init?.method === 'POST') {
        return Promise.resolve(jsonResponse({ data: { ...ROWS[0], status: 'REJECTED' } }))
      }
      return Promise.resolve(jsonResponse({ data: ROWS, page: PAGE }))
    })
    renderWithRouter(<Approvals />, '/approvals')
    await waitFor(() => expect(screen.getByText('ap_1')).toBeInTheDocument())
    await user.click(screen.getAllByRole('button', { name: 'Decide' })[0])
    // No reason yet: the page refuses locally.
    await user.click(screen.getByRole('button', { name: 'Reject' }))
    await waitFor(() =>
      expect(screen.getByText('A reason is required to approve or reject.')).toBeInTheDocument(),
    )
    fireEvent.change(screen.getByLabelText('Decision reason'), { target: { value: 'Not justified.' } })
    await user.click(screen.getByRole('button', { name: 'Reject' }))
    await waitFor(() => expect(screen.getByText(/ap_1 rejected/)).toBeInTheDocument())
    expect(fetchMock.mock.calls.some(([u]) => (u as string).includes('/reject'))).toBe(true)
  })

  it('renders rows whose decisions are null (Go nil slice) instead of crashing', async () => {
    // Live shape: the backend returns `decisions: null` for records with
    // no decisions yet, and the page used to throw TypeError on
    // `row.decisions.length` before any approval ID was readable.
    const nullRows = [
      { ...ROWS[0], approvalId: 'ap_null', decisions: null },
      { ...ROWS[1], approvalId: 'ap_null_signoffs', decisions: null, requiredSignoffs: null },
    ]
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse({ data: nullRows, page: PAGE })))
    renderWithRouter(<Approvals />, '/approvals')
    await waitFor(() => expect(screen.getByText('ap_null')).toBeInTheDocument())
    expect(screen.getByText('ap_null_…')).toBeInTheDocument()
    // Null decisions render as "0 / 1"; null requiredSignoffs as "0 / 0".
    expect(screen.getByText(/0 \/ 1/)).toBeInTheDocument()
    expect(screen.getByText(/0 \/ 0/)).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Decide' })).toHaveLength(2)
  })

  it('decide panel renders "none" for a null-decisions record', async () => {
    const user = userEvent.setup()
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/approve') && init?.method === 'POST') {
        return Promise.resolve(jsonResponse({ data: { ...ROWS[0], status: 'APPROVED', decisions: null } }))
      }
      return Promise.resolve(jsonResponse({ data: [{ ...ROWS[0], decisions: null }], page: PAGE }))
    })
    renderWithRouter(<Approvals />, '/approvals')
    await waitFor(() => expect(screen.getByText('ap_1')).toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: 'Decide' }))
    await waitFor(() => expect(screen.getByText(/Sign-offs so far:/)).toBeInTheDocument())
    expect(screen.getByText(/none/)).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Decision reason'), { target: { value: 'Verified.' } })
    await user.click(screen.getByRole('button', { name: 'Approve' }))
    await waitFor(() => expect(screen.getByText(/ap_1 approved/)).toBeInTheDocument())
  })

  it('drawer shows the filed parameters as a before -> after diff', async () => {
    const user = userEvent.setup()
    const row = {
      ...ROWS[0],
      action: 'institution.create',
      payload: {
        name: 'Demo Bank',
        legalName: 'Demo Bank Ltd',
        jurisdiction: 'NG',
        openingLimitCurrency: 'JPY',
        openingLimitMinor: 500000,
      },
    }
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse({ data: [row], page: PAGE })))
    renderWithRouter(<Approvals />, '/approvals')
    await waitFor(() => expect(screen.getByText('ap_1')).toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: 'Decide' }))
    await waitFor(() => expect(screen.getByText('What changes')).toBeInTheDocument())
    expect(screen.getByText('Demo Bank Ltd')).toBeInTheDocument()
    // JPY has no minor unit: 500000 minor renders as JPY 500,000.
    expect(screen.getByText('JPY 500,000')).toBeInTheDocument()
    expect(screen.getAllByText('— (new)').length).toBeGreaterThan(0)
  })

  it('partial sign-off (202, still PENDING) is named in the result', async () => {
    const user = userEvent.setup()
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/approve') && init?.method === 'POST') {
        return Promise.resolve(jsonResponse({ data: { ...ROWS[1], status: 'PENDING' } }, 202))
      }
      return Promise.resolve(jsonResponse({ data: ROWS, page: PAGE }))
    })
    renderWithRouter(<Approvals />, '/approvals')
    await waitFor(() => expect(screen.getByText('ap_2')).toBeInTheDocument())
    await user.click(screen.getAllByRole('button', { name: 'Decide' })[1])
    fireEvent.change(screen.getByLabelText('Decision reason'), { target: { value: 'Admin sign-off.' } })
    await user.click(screen.getByRole('button', { name: 'Approve' }))
    await waitFor(() =>
      expect(screen.getByText(/partial sign-off recorded/)).toBeInTheDocument(),
    )
    // The decided row is in the second table row; the detail card shows the sign-off count.
    // Decide triggers a list reload that briefly unmounts the table, so wait
    // for the row to come back. "1 / 2" only appears on the ap_2 row (ap_1 is
    // "0 / 1"), so no table scoping is needed.
    await waitFor(() => expect(screen.getByText(/1 \/ 2/)).toBeInTheDocument())
  })
})
