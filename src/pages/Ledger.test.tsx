import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import Ledger, { currencyDisplayLabel, plainLedgerLabel } from './Ledger'
import {
  errorResponse,
  installFetchMock,
  jsonResponse,
  lastFetchCall,
  renderWithRouter,
  TEST_SESSION_USER,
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
    await waitFor(() => expect(screen.getByText('ref acct_1')).toBeInTheDocument())
    expect(lastFetchCall(fetchMock).url).toContain('/api/v1/admin/ledger/accounts?page=1&pageSize=25')

    expect(screen.getByText('NGN 1,250.00')).toBeInTheDocument()
    // Zero balance: the account exists, with nothing in it — said in text.
    expect(screen.getAllByText('NGN 0.00')).toHaveLength(1)
    expect(screen.getByText('(account exists, zero balance)')).toBeInTheDocument()
    // Missing balance: "unavailable", never a zero.
    expect(screen.getAllByText('Amount not reported').length).toBeGreaterThan(0)
    // Account label is one string — no glued words around the
    // currency/type expressions.
    const accountCell = screen.getByText('ref acct_1').closest('td') as HTMLElement
    expect(accountCell.textContent).toContain('· NGN Operating account')
    expect(accountCell.textContent).not.toContain('NGNOperating')
  })

  it('shows the empty state when an institution has no accounts', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse({ data: [], page: { page: 1, pageSize: 25, totalItems: 0, totalPages: 0 } })))
    renderWithRouter(<Ledger />, '/ledger?institutionId=inst_none')
    await waitFor(() => expect(screen.getByText('No ledger accounts match')).toBeInTheDocument())
    expect(screen.getByText(/not the same as a zero balance/)).toBeInTheDocument()
    expect(lastFetchCall(fetchMock).url).toContain('institutionId=inst_none')
  })

  it('single-account lookup uses the shareable account detail; a 404 means the account does not exist', async () => {
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/api/v1/admin/ledger/accounts/acct_9')) {
        return Promise.resolve(errorResponse('not found', 'account not found', 404))
      }
      return Promise.resolve(jsonResponse({ data: ACCOUNTS, page: PAGE }))
    })
    renderWithRouter(<Ledger />, '/ledger?accountId=acct_9')
    await waitFor(() => expect(screen.getByText('Not found')).toBeInTheDocument())
    // The backend's own message is shown; the state is "the account does not exist", never a zero row.
    expect(screen.getByText('account not found')).toBeInTheDocument()
    expect(screen.queryByText(/NGN 0\.00/)).not.toBeInTheDocument()
    expect(fetchMock.mock.calls.some(([u]) => String(u).includes('/api/v1/admin/ledger/accounts/acct_9'))).toBe(true)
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
    await waitFor(() => expect(screen.getByText('ref acct_2')).toBeInTheDocument())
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
  const CREATE_INSTITUTIONS = [
    { id: 'inst_a', name: 'TEST Institution — Sandbox Issuer (TEST)', status: 'PENDING_KYB' },
    { id: 'inst_b', name: 'TEST Institution B — Sandbox (TEST)', status: 'PENDING_KYB' },
  ]
  const CREATE_ASSETS = [
    {
      id: 'asset_testusd',
      symbol: 'TESTUSD',
      name: 'TEST USD',
      issuerId: 'inst_a',
      status: 'REGISTERED',
      representations: [{ blockchain: 'internal-ledger', contractRef: 'TESTUSD', decimals: 2 }],
    },
    {
      id: 'asset_testzero',
      symbol: 'TESTZERO',
      name: 'TEST ZERO',
      issuerId: 'inst_a',
      status: 'REGISTERED',
      representations: [{ blockchain: 'internal-ledger', contractRef: 'TESTZERO', decimals: 0 }],
    },
  ]

  function mockCreateAccount(options: { failFirstPost?: boolean; unknownFirstPost?: boolean } = {}) {
    let created: Record<string, unknown> | null = null
    let postCount = 0
    document.cookie = 'XSRF-TOKEN=test-csrf-token'
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/api/v1/ledgers/accounts') && init?.method === 'POST') {
        postCount += 1
        if (options.failFirstPost && postCount === 1) {
          return Promise.resolve(
            errorResponse('insufficient role', 'Admin role required for this institution', 403),
          )
        }
        const body = JSON.parse(init.body as string) as Record<string, unknown>
        created = {
          accountId: `acct_${String(body.currency).toLowerCase()}`,
          institutionId: body.institutionId,
          currency: body.currency,
          type: body.type,
          availableMinor: 0,
          status: 'active',
        }
        if (options.unknownFirstPost && postCount === 1) {
          return Promise.reject(new TypeError('network down after create'))
        }
        return Promise.resolve(
          jsonResponse(
            {
              id: created.accountId,
              institutionId: body.institutionId,
              currency: body.currency,
              type: body.type,
              available: 0,
            },
            201,
          ),
        )
      }
      if (url.includes('/api/v1/admin/institutions')) {
        return Promise.resolve(jsonResponse({ data: CREATE_INSTITUTIONS }))
      }
      if (url.includes('/api/v1/admin/assets')) {
        return Promise.resolve(jsonResponse({ data: CREATE_ASSETS }))
      }
      if (url.includes('/api/v1/admin/ledger/accounts')) {
        const rows = created ? [created] : ACCOUNTS
        return Promise.resolve(
          jsonResponse({
            data: rows,
            page: { page: 1, pageSize: 25, totalItems: rows.length, totalPages: 1 },
          }),
        )
      }
      return Promise.resolve(jsonResponse({ data: {} }))
    })
  }

  async function openCreateAndPick(user: ReturnType<typeof userEvent.setup>, assetName: RegExp) {
    await user.click(screen.getByRole('button', { name: 'Create account' }))
    await waitFor(() => expect(screen.getByLabelText('Institution')).toBeInTheDocument())
    await user.click(screen.getByLabelText('Institution'))
    await user.click(
      screen.getByRole('button', { name: /TEST Institution — Sandbox Issuer/ }),
    )
    await user.click(screen.getByLabelText('Currency / asset'))
    await user.click(screen.getByRole('button', { name: assetName }))
    // No prefills: the operator chooses the type and balance explicitly.
    await user.selectOptions(screen.getByLabelText('Account type'), 'TEST operating')
    const balance = screen.getByLabelText(/Initial balance in/)
    await user.type(balance, '0')
  }

  it('creates a TESTUSD zero-balance account by name with CSRF, idempotency and readback', async () => {
    mockCreateAccount()
    const user = userEvent.setup()
    renderWithRouter(<Ledger />, '/ledger')
    await waitFor(() => expect(screen.getByText('ref acct_1')).toBeInTheDocument())

    await openCreateAndPick(user, /TEST USD \(TESTUSD\)/)
    expect(screen.getByLabelText('Account type')).toHaveValue('TEST operating')
    expect(screen.getByLabelText('Initial balance in TESTUSD')).toHaveValue('0')
    await user.click(screen.getAllByRole('button', { name: 'Create account' }).at(-1)!)

    await waitFor(() =>
      expect(screen.getByText('Account created and read back.')).toBeInTheDocument(),
    )
    expect(screen.getByText(/TESTUSD account created/)).toBeInTheDocument()
    expect(screen.getAllByText(/Ref acct_tes/).length).toBeGreaterThan(0)
    expect(screen.queryByText('acct_testusd')).not.toBeInTheDocument()
    const postCall = fetchMock.mock.calls.find(
      ([url, init]) =>
        (url as string).includes('/api/v1/ledgers/accounts') && init?.method === 'POST',
    ) as [string, RequestInit]
    expect(JSON.parse(postCall[1].body as string)).toEqual({
      institutionId: 'inst_a',
      currency: 'TESTUSD',
      type: 'TEST operating',
      initialBalance: 0,
    })
    const headers = new Headers(postCall[1].headers)
    expect(headers.get('X-CSRF-Token')).toBe('test-csrf-token')
    expect(headers.get('Idempotency-Key')).toBeTruthy()
    expect(
      fetchMock.mock.calls.some(
        ([url]) =>
          (url as string).includes('/api/v1/admin/ledger/accounts') &&
          (url as string).includes('institutionId=inst_a') &&
          (url as string).includes('currency=TESTUSD'),
      ),
    ).toBe(true)
  })

  it('create form labels the session institution as preselected, not chosen', async () => {
    mockCreateAccount()
    const user = userEvent.setup()
    renderWithRouter(<Ledger />, '/ledger', { ...TEST_SESSION_USER, institutionId: 'inst_a' })
    await waitFor(() => expect(screen.getByText('ref acct_1')).toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: 'Create account' }))
    // Preselected from the session and labelled as such,
    // without the operator picking anything.
    await waitFor(() =>
      expect(
        screen.getByText('Your institution, preselected from your session — choose another if needed.'),
      ).toBeInTheDocument(),
    )
    expect(screen.getByLabelText('Institution')).toHaveValue(
      'TEST Institution — Sandbox Issuer (TEST)',
    )
  })

  it('rejects TESTZERO fractions and non-zero opening balances without sending a POST', async () => {
    mockCreateAccount()
    const user = userEvent.setup()
    renderWithRouter(<Ledger />, '/ledger')
    await waitFor(() => expect(screen.getByText('ref acct_1')).toBeInTheDocument())

    await openCreateAndPick(user, /TEST ZERO \(TESTZERO\)/)
    fireEvent.change(screen.getByLabelText('Initial balance in TESTZERO'), {
      target: { value: '0.5' },
    })
    expect(screen.getAllByText(/no minor unit/).length).toBeGreaterThan(0)
    await user.click(screen.getAllByRole('button', { name: 'Create account' }).at(-1)!)
    await waitFor(() => expect(screen.getByText(/Initial balance:/)).toBeInTheDocument())

    fireEvent.change(screen.getByLabelText('Initial balance in TESTZERO'), {
      target: { value: '25' },
    })
    await user.click(screen.getAllByRole('button', { name: 'Create account' }).at(-1)!)
    await waitFor(() =>
      expect(screen.getByText(/Opening balance must be 0/)).toBeInTheDocument(),
    )
    expect(
      fetchMock.mock.calls.some(
        ([url, init]) =>
          (url as string).includes('/api/v1/ledgers/accounts') && init?.method === 'POST',
      ),
    ).toBe(false)
  })

  it('shows a create error, keeps the picks, and reuses the idempotency key on retry', async () => {
    mockCreateAccount({ failFirstPost: true })
    const user = userEvent.setup()
    renderWithRouter(<Ledger />, '/ledger')
    await waitFor(() => expect(screen.getByText('ref acct_1')).toBeInTheDocument())

    await openCreateAndPick(user, /TEST ZERO \(TESTZERO\)/)
    await user.click(screen.getAllByRole('button', { name: 'Create account' }).at(-1)!)
    await waitFor(() =>
      expect(
        screen.getAllByText('Admin role required for this institution').length,
      ).toBeGreaterThan(0),
    )
    expect(screen.getByLabelText('Institution')).toHaveValue(
      'TEST Institution — Sandbox Issuer (TEST)',
    )
    expect(screen.getByLabelText('Currency / asset')).toHaveValue('TEST ZERO (TESTZERO)')

    await user.click(screen.getAllByRole('button', { name: 'Create account' }).at(-1)!)
    await waitFor(() =>
      expect(screen.getByText('Account created and read back.')).toBeInTheDocument(),
    )
    const postCalls = fetchMock.mock.calls.filter(
      ([url, init]) =>
        (url as string).includes('/api/v1/ledgers/accounts') && init?.method === 'POST',
    ) as Array<[string, RequestInit]>
    expect(postCalls).toHaveLength(2)
    expect(new Headers(postCalls[0][1].headers).get('Idempotency-Key')).toBe(
      new Headers(postCalls[1][1].headers).get('Idempotency-Key'),
    )
  })

  it('blocks a blind retry after an unknown create outcome and finds the account by readback', async () => {
    mockCreateAccount({ unknownFirstPost: true })
    const user = userEvent.setup()
    renderWithRouter(<Ledger />, '/ledger')
    await waitFor(() => expect(screen.getByText('ref acct_1')).toBeInTheDocument())

    await openCreateAndPick(user, /TESTUSD \(TESTUSD\)|TEST USD \(TESTUSD\)/)
    await user.click(screen.getAllByRole('button', { name: 'Create account' }).at(-1)!)
    await waitFor(() =>
      expect(screen.getAllByText(/create outcome is unknown/).length).toBeGreaterThan(0),
    )
    expect(screen.getAllByRole('button', { name: 'Create account' }).at(-1)).toBeDisabled()

    await user.click(screen.getByRole('button', { name: 'Check account list' }))
    await waitFor(() =>
      expect(screen.getByText('Account created and read back.')).toBeInTheDocument(),
    )
    expect(screen.getByText(/no second create was sent/)).toBeInTheDocument()
    expect(
      fetchMock.mock.calls.filter(
        ([url, init]) =>
          (url as string).includes('/api/v1/ledgers/accounts') && init?.method === 'POST',
      ),
    ).toHaveLength(1)
  })

  it('distinguishes duplicate settlement rows, fixes Status/Detail columns, no registry/match-count wording', async () => {
    const rows = [
      { accountId: 'acct_settle_1', institutionId: 'inst_a', currency: 'TESTUSD', type: 'SETTLEMENT', availableMinor: 0, status: 'active' },
      { accountId: 'acct_settle_2', institutionId: 'inst_b', currency: 'USDC', type: 'SETTLEMENT', availableMinor: 500, status: 'active' },
    ]
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/api/v1/admin/assets')) {
        return Promise.resolve(jsonResponse({ data: [{ id: 'a1', symbol: 'USDC', name: 'USD Coin' }] }))
      }
      if (url.includes('/api/v1/admin/institutions')) {
        return Promise.resolve(
          jsonResponse({
            data: [
              { id: 'inst_a', name: 'Institution A' },
              { id: 'inst_b', name: 'Institution B' },
            ],
          }),
        )
      }
      return Promise.resolve(
        jsonResponse({ data: rows, page: { page: 1, pageSize: 25, totalItems: 2, totalPages: 1 } }),
      )
    })
    renderWithRouter(<Ledger />, '/ledger')
    await waitFor(() =>
      expect(screen.getByText(/Institution A · TESTUSD Settlement account/)).toBeInTheDocument(),
    )
    expect(screen.getByText(/Institution B · USDC Settlement account/)).toBeInTheDocument()
    expect(screen.getAllByText('Test US dollar (TESTUSD)').length).toBeGreaterThan(0)
    expect(screen.queryByText(/ledger only|not in asset registry|in asset registry/)).not.toBeInTheDocument()
    expect(screen.queryByText(/accounts? match these filters/)).not.toBeInTheDocument()
    expect(screen.getByText('By currency')).toBeInTheDocument()
    expect(screen.getByText('By currency').closest('section')?.parentElement?.className).toContain('[&_ul]:max-h-40')
    expect(screen.queryByText(/ledger currency code/)).not.toBeInTheDocument()
    // Status header precedes Detail, and the Details button sits under Detail.
    const headers = screen.getAllByRole('columnheader').map((h) => h.textContent)
    expect(headers.indexOf('Status')).toBeLessThan(headers.indexOf('Detail'))
    expect(headers).toContain('Ledger currency')
  })

  it('journals view lists journals with per-currency trial balance from reported lines', async () => {
    const journals = [
      {
        journalId: 'j_1',
        createdAt: '2026-11-27T08:00:00Z',
        settlementId: 'st_1',
        lines: [
          { accountId: 'acct_1', side: 'DEBIT', amountMinor: 125000, currency: 'NGN' },
          { accountId: 'acct_2', side: 'CREDIT', amountMinor: 125000, currency: 'NGN' },
        ],
      },
      {
        journalId: 'j_2',
        createdAt: '2026-11-27T09:00:00Z',
        lines: [
          { accountId: 'acct_3', side: 'DEBIT', amountMinor: 700, currency: 'TESTUSD' },
          { accountId: 'acct_4', side: 'CREDIT', amountMinor: 600, currency: 'TESTUSD' },
        ],
      },
    ]
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/api/v1/admin/ledger/journals')) {
        return Promise.resolve(
          jsonResponse({ data: journals, page: { page: 1, pageSize: 25, totalItems: 2, totalPages: 1 } }),
        )
      }
      return Promise.resolve(jsonResponse({ data: [] }))
    })
    renderWithRouter(<Ledger />, '/ledger?view=journals')
    await waitFor(() => expect(screen.getByText('Not balanced')).toBeInTheDocument())
    expect(
      fetchMock.mock.calls.some(([url]) =>
        String(url).includes('/api/v1/admin/ledger/journals?page=1&pageSize=25'),
      ),
    ).toBe(true)
    expect(screen.getByRole('link', { name: 'j_1' })).toHaveAttribute('href', '/ledger/journals/j_1')
    expect(screen.getByText('TESTUSD 1.00')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Journals' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('journals view says trial balance not reported when the list reports no lines or totals', async () => {
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/api/v1/admin/ledger/journals')) {
        return Promise.resolve(
          jsonResponse({
            data: [{ journalId: 'j_bare', createdAt: '2026-11-27T08:00:00Z' }],
            page: { page: 1, pageSize: 25, totalItems: 1, totalPages: 1 },
          }),
        )
      }
      return Promise.resolve(jsonResponse({ data: [] }))
    })
    renderWithRouter(<Ledger />, '/ledger?view=journals')
    await waitFor(() => expect(screen.getByText(/Trial balance not reported/)).toBeInTheDocument())
    expect(screen.getAllByText('not reported').length).toBeGreaterThan(0)
    expect(screen.queryByText('Balanced')).not.toBeInTheDocument()
  })
})

describe('Ledger search no-match (re-walk fix)', () => {
  it('search with zero matches shows a clear state with reset, no blank donuts or table', async () => {
    const fetchMock = installFetchMock()
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse({ data: ACCOUNTS, page: PAGE })))
    const user = userEvent.setup()
    renderWithRouter(<Ledger />, '/ledger')
    await waitFor(() => expect(screen.getByText('ref acct_1')).toBeInTheDocument())
    await user.type(screen.getByLabelText('Search accounts'), 'zzz-no-match')
    await waitFor(() => expect(screen.getByText(/No accounts on this page match/)).toBeInTheDocument())
    expect(screen.queryByText('By currency')).not.toBeInTheDocument()
    expect(screen.queryByText('Nothing shown to chart.')).not.toBeInTheDocument()
    // Summary agrees with the empty table (slice C): every
    // page-scoped count is zero after the search; the wider
    // all-pages count is labelled before-search, so no card
    // describes rows the table is not showing. (Fixtures:
    // 3 accounts, 2 currencies, 1 zero balance unsearched.)
    expect(screen.getByText('On this page').parentElement?.textContent).toContain('0')
    expect(screen.getByText('Currencies on this page').parentElement?.textContent).toContain('0')
    expect(screen.getByText('Currencies on this page').parentElement?.textContent).toContain('After search on this page')
    expect(screen.getByText('Zero balances on this page').parentElement?.textContent).toContain('0')
    expect(screen.getByText('Accounts matching').parentElement?.textContent).toContain('3')
    expect(screen.getByText('Accounts matching').parentElement?.textContent).toContain('All pages, before search')
    await user.click(screen.getByRole('button', { name: 'Clear search' }))
    await waitFor(() => expect(screen.getByText('ref acct_1')).toBeInTheDocument())
    vi.unstubAllGlobals()
  })
  it('journals search no-match summary shows scoped zero counts', async () => {
    const fetchMock = installFetchMock()
    fetchMock.mockImplementation((url: string) =>
      Promise.resolve(
        url.includes('/ledger/journals')
          ? jsonResponse({
              data: [{ journalId: 'j_1', createdAt: '2026-11-27T08:00:00Z', status: 'posted', currency: 'NGN' }],
              page: { page: 1, pageSize: 25, totalItems: 1, totalPages: 1 },
            })
          : jsonResponse({ data: [] }),
      ),
    )
    const user = userEvent.setup()
    renderWithRouter(<Ledger />, '/ledger?view=journals')
    await waitFor(() => expect(screen.getByRole('link', { name: 'j_1' })).toBeInTheDocument())
    await user.type(screen.getByLabelText('Search journals'), 'zzz-no-match')
    await waitFor(() => expect(screen.getByText(/No journals on this page match/)).toBeInTheDocument())
    expect(screen.getByText('On this page').parentElement?.textContent).toContain('0')
    expect(screen.getByText('Journals matching').parentElement?.textContent).toContain('All pages, before search')
    expect(screen.getByText('Trial balance (this page)').parentElement?.textContent).toContain('No journals match the search')
    vi.unstubAllGlobals()
  })
  it('plain labels: full currency name + code, no snake_case', () => {
    expect(currencyDisplayLabel('NGN')).toBe('Nigerian naira (NGN)')
    expect(currencyDisplayLabel('TESTUSD')).toBe('Test US dollar (TESTUSD)')
    expect(currencyDisplayLabel('XXX')).toBe('Currency not reported')
    expect(plainLedgerLabel('FX_CLEARING')).toBe('FX Clearing')
  })
})

