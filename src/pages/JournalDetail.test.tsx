import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import JournalDetail from './JournalDetail'
import { errorResponse, installFetchMock, jsonResponse, renderAt } from '../test-helpers'

const JOURNAL = {
  journalId: 'j_1',
  lines: [
    { accountId: 'acct_1', side: 'DEBIT', amountMinor: 125000, currency: 'NGN' },
    { accountId: 'acct_2', side: 'CREDIT', amountMinor: 125000, currency: 'NGN' },
  ],
  hash: 'sha256:abc123',
  settlementId: 'st_1',
  reversalOfJournalId: null,
  compensatingJournalId: null,
  createdAt: '2026-11-27T07:30:00Z',
}

describe('Journal detail (A5)', () => {
  let fetchMock: ReturnType<typeof vi.fn>

  beforeEach(() => {
    fetchMock = installFetchMock()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  it('renders lines, hash, linked settlement, and no edit UI of any kind', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ data: JOURNAL }))
    renderAt(<JournalDetail />, '/ledger/journals/:id', '/ledger/journals/j_1')
    await waitFor(() => expect(screen.getByText('Journal j_1')).toBeInTheDocument())
    expect(screen.getByText('sha256:abc123')).toBeInTheDocument()
    // 'Debit'/'Credit' also appear in the Lines-by-side chart legend, so
    // scope the side assertions to the journal lines table.
    const linesTable = within(screen.getByRole('table', { name: 'Journal lines' }))
    expect(linesTable.getByText('Debit')).toBeInTheDocument()
    expect(linesTable.getByText('Credit')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'acct_1' })).toHaveAttribute('href', '/ledger?accountId=acct_1')
    // Two lines plus the debits/credits summary metrics.
    expect(screen.getAllByText('NGN 1,250.00')).toHaveLength(4)
    expect(screen.getByRole('link', { name: 'st_1' })).toHaveAttribute('href', '/settlements/st_1')
    // Immutable: no edit affordance anywhere on the page.
    expect(screen.queryByRole('button', { name: /edit/i })).not.toBeInTheDocument()
    expect(screen.queryByText(/edit journal/i)).not.toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect((fetchMock.mock.calls[0][0] as string)).toContain('/api/v1/admin/ledger/journals/j_1')
  })

  it('renders the empty-lines state when lines are null (Go nil slice)', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ data: { ...JOURNAL, lines: null } }))
    renderAt(<JournalDetail />, '/ledger/journals/:id', '/ledger/journals/j_1')
    await waitFor(() => expect(screen.getByText('Journal j_1')).toBeInTheDocument())
    expect(screen.getByText('This journal has no lines reported.')).toBeInTheDocument()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
  })

  it('shows the reversal / compensating journal record when present', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({
        data: { ...JOURNAL, journalId: 'j_2', reversalOfJournalId: 'j_1', compensatingJournalId: 'j_3' },
      }),
    )
    renderAt(<JournalDetail />, '/ledger/journals/:id', '/ledger/journals/j_2')
    await waitFor(() => expect(screen.getByText('Journal j_2')).toBeInTheDocument())
    expect(screen.getByRole('link', { name: 'j_1' })).toHaveAttribute('href', '/ledger/journals/j_1')
    expect(screen.getByRole('link', { name: 'j_3' })).toHaveAttribute('href', '/ledger/journals/j_3')
  })

  it('totals per currency and flags an unbalanced currency, never summing across codes', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({
        data: {
          ...JOURNAL,
          lines: [
            { accountId: 'acct_1', side: 'DEBIT', amountMinor: 10000, currency: 'NGN' },
            { accountId: 'acct_2', side: 'CREDIT', amountMinor: 10000, currency: 'NGN' },
            { accountId: 'acct_3', side: 'DEBIT', amountMinor: 500, currency: 'TESTUSD' },
            { accountId: 'acct_4', side: 'CREDIT', amountMinor: 400, currency: 'TESTUSD' },
          ],
        },
      }),
    )
    renderAt(<JournalDetail />, '/ledger/journals/:id', '/ledger/journals/j_1')
    await waitFor(() => expect(screen.getByText(/Out by/)).toBeInTheDocument())
    expect(screen.getByText('TESTUSD 1.00')).toBeInTheDocument()
    expect(screen.getAllByText('2 currencies').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Balanced').length).toBeGreaterThan(0)
  })

  it('shows loading, 404 and 403 states', async () => {
    fetchMock.mockImplementation(() => new Promise(() => {}))
    renderAt(<JournalDetail />, '/ledger/journals/:id', '/ledger/journals/j_1')
    expect(screen.getByRole('status', { name: 'Loading table' })).toBeInTheDocument()

    fetchMock.mockResolvedValue(errorResponse('not found', 'journal not found', 404))
    renderAt(<JournalDetail />, '/ledger/journals/:id', '/ledger/journals/j_missing')
    await waitFor(() => expect(screen.getByText('Not found')).toBeInTheDocument())

    fetchMock.mockResolvedValue(errorResponse('insufficient role', 'Admin Console requires the admin role', 403))
    renderAt(<JournalDetail />, '/ledger/journals/:id', '/ledger/journals/j_1')
    await waitFor(() => expect(screen.getByText('Access denied')).toBeInTheDocument())
  })
})
