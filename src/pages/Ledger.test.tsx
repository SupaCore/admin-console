import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import Ledger from './Ledger'
import {
  errorResponse,
  installFetchMock,
  jsonResponse,
  lastFetchCall,
  renderWithRouter,
} from '../test-helpers'

const PAGE = { page: 1, pageSize: 25, totalItems: 3, totalPages: 1 }

const ACCOUNTS = [
  { accountId: 'acct_1', institutionId: 'inst_a', currency: 'NGN', type: 'operating', availableMinor: 125000, status: 'active' },
  { accountId: 'acct_2', institutionId: 'inst_a', currency: 'NGN', type: 'reserve', availableMinor: 0, status: 'active' },
  { accountId: 'acct_3', institutionId: 'inst_b', currency: 'USD', type: 'operating', availableMinor: null, status: 'active' },
]

describe('Ledger accounts & balances (A4)', () => {
  let fetchMock: ReturnType<typeof vi.fn>

  beforeEach(() => {
    fetchMock = installFetchMock()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  it('lists accounts via E13 with exact money and distinguishes zero balance from missing balance', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse({ data: ACCOUNTS, page: PAGE })))
    renderWithRouter(<Ledger />, '/ledger')
    await waitFor(() => expect(screen.getByText('acct_1')).toBeInTheDocument())
    expect(lastFetchCall(fetchMock).url).toContain('/api/v1/admin/ledger/accounts?page=1&pageSize=25')

    expect(screen.getByText('NGN 1,250.00')).toBeInTheDocument()
    // Zero balance: the account exists, with nothing in it — said in text.
    expect(screen.getByText('NGN 0.00')).toBeInTheDocument()
    expect(screen.getByText('(account exists, zero balance)')).toBeInTheDocument()
    // Missing balance: "unavailable", never a zero.
    expect(screen.getByText('unavailable')).toBeInTheDocument()
  })

  it('shows the empty state when an institution has no accounts', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse({ data: [], page: { page: 1, pageSize: 25, totalItems: 0, totalPages: 0 } })))
    renderWithRouter(<Ledger />, '/ledger?institutionId=inst_none')
    await waitFor(() => expect(screen.getByText('No ledger accounts match')).toBeInTheDocument())
    expect(screen.getByText(/not the same as a zero balance/)).toBeInTheDocument()
    expect(lastFetchCall(fetchMock).url).toContain('institutionId=inst_none')
  })

  it('single-account lookup uses the E14 fallback; a 404 means the account does not exist', async () => {
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/api/v1/ledgers/acct_9/balances')) {
        return Promise.resolve(errorResponse('not found', 'account not found', 404))
      }
      return Promise.resolve(jsonResponse({ data: ACCOUNTS, page: PAGE }))
    })
    renderWithRouter(<Ledger />, '/ledger?accountId=acct_9')
    await waitFor(() => expect(screen.getByText('Not found')).toBeInTheDocument())
    // The backend's own message is shown; the state is "the account does not exist", never a zero row.
    expect(screen.getByText('account not found')).toBeInTheDocument()
    expect(screen.queryByText(/NGN 0\.00/)).not.toBeInTheDocument()
    expect(lastFetchCall(fetchMock).url).toContain('/api/v1/ledgers/acct_9/balances')
  })

  it('single-account lookup with a zero balance says so explicitly', async () => {
    fetchMock.mockImplementation((url: string) =>
      url.includes('/institutions')
        ? Promise.resolve(jsonResponse({ data: [], page: PAGE }))
        : Promise.resolve(
            jsonResponse({ data: { accountId: 'acct_2', institutionId: 'inst_a', currency: 'NGN', availableMinor: 0 } }),
          ),
    )
    renderWithRouter(<Ledger />, '/ledger?accountId=acct_2')
    await waitFor(() => expect(screen.getByText('acct_2')).toBeInTheDocument())
    expect(screen.getByText('(account exists, zero balance)')).toBeInTheDocument()
  })

  it('shows the 403 and service-unavailable states', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(errorResponse('insufficient role', 'Admin Console requires the admin role', 403)))
    const { unmount } = renderWithRouter(<Ledger />, '/ledger')
    await waitFor(() => expect(screen.getByText('Access denied')).toBeInTheDocument())
    unmount()

    fetchMock.mockImplementation(() => Promise.resolve(errorResponse('service unavailable', 'down', 503)))
    renderWithRouter(<Ledger />, '/ledger')
    await waitFor(() => expect(screen.getByText('Service unavailable')).toBeInTheDocument())
  })
})
