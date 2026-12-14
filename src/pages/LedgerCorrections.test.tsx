import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import LedgerCorrections from './LedgerCorrections'
import {
  errorResponse,
  installFetchMock,
  jsonResponse,
  renderWithRouter,
} from '../test-helpers'

const PAGE = { page: 1, pageSize: 25, totalItems: 2, totalPages: 1 }

const REQUESTS = [
  {
    id: 'cr_1',
    journalId: 'j_1',
    reason: 'Wrong currency on line 2.',
    maker: 'ops_alice',
    approver: null,
    status: 'pending',
    compensatingJournalId: null,
    createdAt: '2026-11-27T08:00:00Z',
  },
  {
    id: 'cr_2',
    journalId: 'j_2',
    reason: 'Duplicate posting.',
    maker: 'ops_bob',
    approver: 'super_carol',
    status: 'executed',
    compensatingJournalId: 'j_3',
    createdAt: '2026-11-26T09:00:00Z',
  },
]

describe('Ledger corrections & reversals (A6)', () => {
  let fetchMock: ReturnType<typeof vi.fn>

  beforeEach(() => {
    fetchMock = installFetchMock()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  it('lists requests with original journal, reason, maker, approver and compensating journal', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ data: REQUESTS, page: PAGE }))
    renderWithRouter(<LedgerCorrections />, '/ledger/corrections')
    await waitFor(() => expect(screen.getByText('cr_1')).toBeInTheDocument())
    expect(screen.getByRole('link', { name: 'j_1' })).toHaveAttribute('href', '/ledger/journals/j_1')
    expect(screen.getByText('Wrong currency on line 2.')).toBeInTheDocument()
    expect(screen.getByText('ops_alice')).toBeInTheDocument()
    // Pending request: no approver yet — shown as "pending approval".
    expect(screen.getByText('pending approval')).toBeInTheDocument()
    // Executed request shows its approver and compensating journal.
    expect(screen.getByText('super_carol')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'j_3' })).toHaveAttribute('href', '/ledger/journals/j_3')
    expect((fetchMock.mock.calls[0][0] as string)).toContain('/api/v1/admin/ledger/corrections?page=1&pageSize=25')
  })

  it('has no approve button here — a second admin decides in approvals', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ data: REQUESTS, page: PAGE }))
    renderWithRouter(<LedgerCorrections />, '/ledger/corrections')
    await waitFor(() => expect(screen.getByText('cr_1')).toBeInTheDocument())
    expect(screen.queryByRole('button', { name: /approve/i })).not.toBeInTheDocument()
    expect(screen.getByText(/waiting for a second admin/)).toBeInTheDocument()
    // And no approve/reject endpoint was ever called.
    expect(fetchMock.mock.calls.filter(([url]) => String(url).includes('/approvals'))).toHaveLength(0)
  })

  it('shows the empty state when there are no requests', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ data: [], page: { page: 1, pageSize: 25, totalItems: 0, totalPages: 0 } }))
    renderWithRouter(<LedgerCorrections />, '/ledger/corrections')
    await waitFor(() => expect(screen.getByText('No correction or reversal requests')).toBeInTheDocument())
  })

  it('request form (E19, maker only) is confirm-gated and sends one Idempotency-Key', async () => {
    const user = userEvent.setup()
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/api/v1/admin/ledger/corrections') && init?.method === 'POST') {
        return Promise.resolve(
          jsonResponse({ data: { id: 'cr_new', journalId: 'j_9', reason: 'Test.', status: 'pending' } }, 202),
        )
      }
      return Promise.resolve(jsonResponse({ data: REQUESTS, page: PAGE }))
    })
    renderWithRouter(<LedgerCorrections />, '/ledger/corrections')
    await waitFor(() => expect(screen.getByText('cr_1')).toBeInTheDocument())

    await user.click(screen.getByRole('button', { name: 'Request a correction' }))
    await user.type(screen.getByRole('textbox', { name: 'Journal ID' }), 'j_9')
    await user.type(screen.getByRole('textbox', { name: 'Correction reason' }), 'Amount posted twice.')
    await user.click(screen.getByRole('button', { name: 'Review & confirm' }))
    expect(screen.getByText(/Confirm correction request for journal/)).toBeInTheDocument()
    expect(fetchMock.mock.calls.filter(([, init]) => (init as RequestInit)?.method === 'POST')).toHaveLength(0)

    await user.click(screen.getByRole('button', { name: 'Confirm request' }))
    await waitFor(() =>
      expect(screen.getByText(/Correction request created \(ID: cr_new\).*pending approval/)).toBeInTheDocument(),
    )
    const posts = fetchMock.mock.calls.filter(([, init]) => (init as RequestInit)?.method === 'POST')
    expect(posts).toHaveLength(1)
    const [url, init] = posts[0] as [string, RequestInit]
    expect(url).toContain('/api/v1/admin/ledger/corrections')
    expect(new Headers(init.headers).get('Idempotency-Key')).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    )
    expect(JSON.parse(init.body as string)).toEqual({ journalId: 'j_9', reason: 'Amount posted twice.' })
  })

  it('request form validates before any call and surfaces backend errors honestly', async () => {
    const user = userEvent.setup()
    fetchMock.mockResolvedValue(jsonResponse({ data: REQUESTS, page: PAGE }))
    renderWithRouter(<LedgerCorrections />, '/ledger/corrections')
    await waitFor(() => expect(screen.getByText('cr_1')).toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: 'Request a correction' }))
    await user.click(screen.getByRole('button', { name: 'Review & confirm' }))
    await user.click(screen.getByRole('button', { name: 'Confirm request' }))
    await waitFor(() =>
      expect(screen.getByText('Journal ID and a reason are both required.')).toBeInTheDocument(),
    )
    expect(fetchMock.mock.calls.filter(([, init]) => (init as RequestInit)?.method === 'POST')).toHaveLength(0)

    fetchMock.mockImplementation((_url: string, init?: RequestInit) => {
      if (init?.method === 'POST') {
        return Promise.resolve(errorResponse('not found', 'journal not found', 404))
      }
      return Promise.resolve(jsonResponse({ data: REQUESTS, page: PAGE }))
    })
    await user.click(screen.getByRole('button', { name: 'Request a correction' }))
    await user.type(screen.getByRole('textbox', { name: 'Journal ID' }), 'j_missing')
    await user.type(screen.getByRole('textbox', { name: 'Correction reason' }), 'No such journal.')
    await user.click(screen.getByRole('button', { name: 'Confirm request' }))
    await waitFor(() => expect(screen.getByText('journal not found')).toBeInTheDocument())
  })
})
