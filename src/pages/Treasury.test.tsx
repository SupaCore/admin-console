import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { configure, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

// Slow shared-CPU runner: the default 1s waitFor flakes on first paint
// (vitest.config already gives interaction tests a 15s testTimeout).
configure({ asyncUtilTimeout: 10000 })
import Treasury, { currencyDisplayLabel, plainTreasuryStatus } from './Treasury'
import {
  errorResponse,
  installFetchMock,
  jsonResponse,
  renderWithRouter,
} from '../test-helpers'

const TREASURY = {
  institutionId: 'inst_a',
  positions: [
    { accountId: 'acct_t1', institutionId: 'inst_a', currency: 'NGN', availableMinor: 5000000, reservedMinor: 100000, creditLineMinor: 10000000 },
    { accountId: 'acct_t2', institutionId: 'inst_a', currency: 'USD', availableMinor: null, reservedMinor: null, creditLineMinor: null },
    { accountId: 'acct_t3', institutionId: 'inst_a', currency: 'NGN', availableMinor: 1000, reservedMinor: 0, creditLineMinor: null },
  ],
  movements: [
    { movementId: 'mv_1', institutionId: 'inst_a', type: 'fund', amountMinor: 1000000, currency: 'NGN', journalId: 'jrn_1', status: 'completed', createdAt: '2026-12-04T08:00:00Z' },
    { movementId: 'mv_2', institutionId: 'inst_a', type: 'transfer', amountMinor: 250000, currency: 'NGN', journalId: null, status: 'completed', createdAt: '2026-12-04T09:00:00Z' },
  ],
  exposure: { totalExposure: 3002200, currency: 'USD' },
}

function approval(overrides: Record<string, unknown> = {}) {
  return {
    approvalId: 'ap_fund_1',
    action: 'treasury.fund',
    targetType: 'treasury',
    targetId: 'key-1',
    makerId: 'maker-1',
    approverId: null,
    status: 'PENDING',
    reason: 'Prefund corridor',
    createdAt: '2026-12-09T07:00:00Z',
    decidedAt: null,
    expiresAt: '2026-12-10T07:00:00Z',
    requiredSignoffs: ['admin'],
    decisions: [],
    payload: {
      institutionId: 'inst_a',
      amount: 125000,
      currency: 'NGN',
      account: 'acct_t1',
      idempotencyKey: 'key-1',
      intent: {
        institutionId: 'inst_a',
        operatorId: 'maker-1',
        action: 'treasury.fund',
        purpose: 'Prefund corridor',
        asset: 'NGN',
        amountMinor: 125000,
        destination: 'acct_t1',
        policyConfigured: false,
        approvalsRequired: 'maker-checker: second different admin',
        status: 'PENDING_APPROVAL',
        filedAt: '2026-12-09T07:00:00Z',
      },
    },
    ...overrides,
  }
}

/** Route the fetch mock by path: E45 read, E22 approvals list, E43/E44 filing. */
function routeFetch(
  fetchMock: ReturnType<typeof vi.fn>,
  options: {
    treasury?: unknown
    fundApprovals?: unknown[]
    transferApprovals?: unknown[]
    filed?: unknown
  } = {},
) {
  fetchMock.mockImplementation((url: string, init?: RequestInit) => {
    if (url.includes('/api/v1/admin/treasury/fund') || url.includes('/api/v1/admin/treasury/transfer')) {
      return Promise.resolve(jsonResponse({ data: options.filed ?? approval() }, 202))
    }
    if (url.includes('/api/v1/admin/approvals')) {
      const items = url.includes('action=treasury.transfer')
        ? (options.transferApprovals ?? [])
        : (options.fundApprovals ?? [])
      return Promise.resolve(
        jsonResponse({ data: items, page: { page: 1, pageSize: 25, totalItems: items.length, totalPages: 1 } }),
      )
    }
    void init
    return Promise.resolve(jsonResponse({ data: options.treasury ?? TREASURY }))
  })
}

function filingCalls(fetchMock: ReturnType<typeof vi.fn>) {
  return fetchMock.mock.calls
    .filter(([url]) => String(url).includes('/treasury/fund') || String(url).includes('/treasury/transfer'))
    .map(([url, init]) => ({
      url: String(url),
      body: JSON.parse(String((init as RequestInit).body)),
      headers: new Headers((init as RequestInit).headers),
    }))
}

describe('Treasury & liquidity (A11, D-57 PR-B)', () => {
  let fetchMock: ReturnType<typeof vi.fn>

  beforeEach(() => {
    fetchMock = installFetchMock()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  it('shows prefunded balances and funding movements via E45, scoped by institutionId', async () => {
    routeFetch(fetchMock)
    renderWithRouter(<Treasury />, '/treasury?institutionId=inst_a')
    await waitFor(() => expect(screen.getAllByText(/NGN Account account/).length).toBeGreaterThan(0))
    const treasuryCall = fetchMock.mock.calls.find(([url]) =>
      String(url).endsWith('/api/v1/admin/treasury?institutionId=inst_a'),
    )
    expect(treasuryCall).toBeTruthy()
    expect(screen.getByText('NGN 50,000.00')).toBeInTheDocument()
    expect(screen.getByText(/mv_1/)).toBeInTheDocument()
    expect(screen.getByText('Journal jrn_1')).toBeInTheDocument()
    expect(screen.queryByText(/Scope:/)).not.toBeInTheDocument()
    expect(screen.getByText('Total exposure')).toBeInTheDocument()
    expect(screen.getByText('USD 30,022.00')).toBeInTheDocument()
    expect(screen.queryByText(/totalExposure:/)).not.toBeInTheDocument()
    expect(screen.getAllByText('Completed').length).toBeGreaterThan(0)
    // Reserved: NGN reported in full, USD not reported — never summed as zero.
    expect(screen.getByText(/NGN 1,000\.00 · USD not reported/)).toBeInTheDocument()
    expect(screen.getByText(/NGN 100,000\.00 reported \(1 account not reported\) · USD not reported \(per-account figures\)/)).toBeInTheDocument()
  })

  it('a movement with no journal link shows "unlinked — investigate", never as funded', async () => {
    routeFetch(fetchMock)
    renderWithRouter(<Treasury />, '/treasury?institutionId=inst_a')
    await waitFor(() => expect(screen.getByText(/mv_2/)).toBeInTheDocument())
    expect(screen.getAllByText('unlinked — investigate').length).toBeGreaterThan(0)
    // Reconciliation visibility counts the unlinked movement.
    expect(screen.getByText(/1 are unlinked/)).toBeInTheDocument()
  })

  it('institution scope hides rows returned for another institution', async () => {
    routeFetch(fetchMock, {
      treasury: {
        ...TREASURY,
        positions: [
          ...TREASURY.positions,
          { accountId: 'acct_other', institutionId: 'inst_b', currency: 'NGN', availableMinor: 1, reservedMinor: null, creditLineMinor: null },
        ],
      },
    })
    renderWithRouter(<Treasury />, '/treasury?institutionId=inst_a')
    await waitFor(() => expect(screen.getAllByText(/NGN Account account/).length).toBeGreaterThan(0))
    expect(screen.queryByText(/NGN 0\.01 available/)).not.toBeInTheDocument()
  })

  it('preview then file a fund: exact E43 body, fresh idempotency key per filing, policyConfigured=false shown honestly', async () => {
    routeFetch(fetchMock)
    const user = userEvent.setup()
    renderWithRouter(<Treasury />, '/treasury?institutionId=inst_a')
    await waitFor(() => expect(screen.getAllByText(/NGN Account account/).length).toBeGreaterThan(0))
    await user.click(screen.getByRole('tab', { name: 'Actions' }))

    expect(screen.getByLabelText('Fund institution')).toHaveValue('inst_a')
    await user.type(screen.getByLabelText('Fund amount in NGN'), '1250.00')
    await user.selectOptions(screen.getByLabelText('Fund destination account (optional)'), 'acct_t1')
    await user.type(screen.getByLabelText('Fund purpose (reason)'), 'Prefund corridor')
    await user.click(screen.getByRole('button', { name: 'Preview fund filing' }))

    // Preview shows the intent, balance validation and honest policy note
    // before anything is filed.
    await waitFor(() => expect(screen.getByText(/Preview — exactly what will be filed/)).toBeInTheDocument())
    expect(screen.getByText(/Within the available balance NGN 50,000\.00/)).toBeInTheDocument()
    expect(screen.getByText(/no limit check ran|limits are set|second person must still approve/i)).toBeInTheDocument()
    expect(filingCalls(fetchMock)).toHaveLength(0)

    await user.click(screen.getByRole('button', { name: 'File fund for approval' }))
    await waitFor(() => expect(screen.getByText(/Filed — request ref ap_fund_1 is pending/)).toBeInTheDocument())
    expect(screen.queryByText(/PENDING_APPROVAL|treasury\.fund/)).not.toBeInTheDocument()
    expect(screen.getByText(/No limits were set up/)).toBeInTheDocument()

    const calls = filingCalls(fetchMock)
    expect(calls).toHaveLength(1)
    expect(calls[0].url).toContain('/api/v1/admin/treasury/fund')
    expect(calls[0].body).toEqual({
      institutionId: 'inst_a',
      amount: 125000,
      currency: 'NGN',
      account: 'acct_t1',
      reason: 'Prefund corridor',
    })
    const firstKey = calls[0].headers.get('Idempotency-Key')
    expect(firstKey).toBeTruthy()

    // A second, distinct filing must not reuse the first key.
    await user.click(screen.getByRole('button', { name: 'Preview fund filing' }))
    await waitFor(() => expect(screen.getByText(/Preview — exactly what will be filed/)).toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: 'File fund for approval' }))
    await waitFor(() => expect(filingCalls(fetchMock)).toHaveLength(2))
    expect(filingCalls(fetchMock)[1].headers.get('Idempotency-Key')).not.toBe(firstKey)
  })

  it('transfer preview is blocked when the amount exceeds the source balance, and same-account is rejected', async () => {
    routeFetch(fetchMock)
    const user = userEvent.setup()
    renderWithRouter(<Treasury />, '/treasury?institutionId=inst_a')
    await waitFor(() => expect(screen.getAllByText(/NGN Account account/).length).toBeGreaterThan(0))
    await user.click(screen.getByRole('tab', { name: 'Actions' }))

    expect(screen.getByLabelText('Transfer institution')).toHaveValue('inst_a')
    await user.selectOptions(screen.getByLabelText('Transfer from account'), 'acct_t1')
    await user.selectOptions(screen.getByLabelText('Transfer to account'), 'acct_t1')
    await user.type(screen.getByLabelText('Transfer amount in NGN'), '10.00')
    await user.type(screen.getByLabelText('Transfer purpose (reason)'), 'Rebalance')
    await user.click(screen.getByRole('button', { name: 'Preview transfer filing' }))
    await waitFor(() =>
      expect(screen.getByText(/From account and to account must differ/)).toBeInTheDocument(),
    )

    await user.selectOptions(screen.getByLabelText('Transfer to account'), 'acct_t3')
    await user.clear(screen.getByLabelText('Transfer amount in NGN'))
    await user.type(screen.getByLabelText('Transfer amount in NGN'), '9999999.99')
    await user.click(screen.getByRole('button', { name: 'Preview transfer filing' }))
    await waitFor(() =>
      expect(screen.getByText(/exceeds the available balance NGN 50,000\.00/)).toBeInTheDocument(),
    )
    expect(filingCalls(fetchMock)).toHaveLength(0)
  })

  it('requests table shows second-person status and the recorded limits snapshot (escalated)', async () => {
    const escalated = approval({
      approvalId: 'ap_transfer_1',
      action: 'treasury.transfer',
      payload: {
        institutionId: 'inst_a',
        amount: 900000,
        currency: 'NGN',
        fromAccount: 'acct_t1',
        toAccount: 'acct_t9',
        idempotencyKey: 'key-2',
        intent: {
          institutionId: 'inst_a',
          operatorId: 'maker-1',
          action: 'treasury.transfer',
          purpose: 'Rebalance',
          asset: 'NGN',
          amountMinor: 900000,
          source: 'acct_t1',
          destination: 'acct_t9',
          jurisdiction: 'NG',
          policyConfigured: true,
          policy: {
            perTransactionMinor: 1000000,
            aggregatePeriodMinor: 5000000,
            aggregatePeriodHours: 24,
            assets: ['NGN'],
            jurisdictions: ['NG'],
            escalationMinor: 500000,
          },
          escalated: true,
          approvalsRequired: 'maker-checker: second different admin',
          status: 'PENDING_APPROVAL',
          filedAt: '2026-12-09T07:00:00Z',
        },
      },
    })
    routeFetch(fetchMock, { transferApprovals: [escalated] })
    const user = userEvent.setup()
    renderWithRouter(<Treasury />, '/treasury?institutionId=inst_a')
    await waitFor(() => expect(screen.getAllByText(/NGN Account account/).length).toBeGreaterThan(0))
    await user.click(screen.getByRole('tab', { name: /^Filings/ }))
    await waitFor(() => expect(screen.getByText('Ref ap_trans…')).toBeInTheDocument())
    expect(screen.getByText(/maker-1 → waiting for a second person \(0 of 1 sign-offs\)/)).toBeInTheDocument()
    expect(screen.getByText('limits checked — two approvers needed')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'View details' }))
    await waitFor(() => expect(screen.getByText('Limit per request')).toBeInTheDocument())
    expect(screen.getAllByText('NGN 10,000.00').length).toBeGreaterThan(0)
    expect(screen.getByText(/NGN 50,000\.00 per 24h/)).toBeInTheDocument()
    expect(screen.getByText(/needs two approvers/)).toBeInTheDocument()
  })

  it('selector shows the institution name — no Loading choice, no raw reference', async () => {
    const instId = '22222222-2222-4222-8222-222222222222'
    let releaseDirectory: (() => void) | undefined
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/api/v1/admin/institutions')) {
        return new Promise((resolve) => {
          releaseDirectory = () => resolve(jsonResponse({ data: [{ id: instId, name: 'Acme Bank' }] }))
        })
      }
      if (url.includes('/api/v1/admin/approvals')) return Promise.resolve(jsonResponse({ data: [], page: { page: 1, pageSize: 25, totalItems: 0, totalPages: 1 } }))
      return Promise.resolve(jsonResponse({ data: { ...TREASURY, institutionId: instId, positions: TREASURY.positions.map((r) => ({ ...r, institutionId: instId })), movements: TREASURY.movements.map((r) => ({ ...r, institutionId: instId })) } }))
    })
    renderWithRouter(<Treasury />, `/treasury?institutionId=${instId}`)
    await waitFor(() => expect(screen.getAllByText(/NGN Account account/).length).toBeGreaterThan(0))
    expect(screen.queryByText(/Loading choice/)).not.toBeInTheDocument()
    expect(screen.queryByText(new RegExp(instId))).not.toBeInTheDocument()
    releaseDirectory?.()
    await waitFor(() => expect(screen.getByLabelText('Institution')).toHaveTextContent('Acme Bank'))
    expect(screen.queryByText(new RegExp(instId))).not.toBeInTheDocument()
  })

  it('session institution preselected with no URL param is labelled yours', async () => {
    const sessionInst = '11111111-1111-4111-8111-111111111111'
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/api/v1/admin/institutions')) return Promise.resolve(jsonResponse({ data: [{ id: sessionInst, name: 'Acme Bank' }] }))
      if (url.includes('/api/v1/admin/approvals')) return Promise.resolve(jsonResponse({ data: [], page: { page: 1, pageSize: 25, totalItems: 0, totalPages: 1 } }))
      return Promise.resolve(jsonResponse({ data: { ...TREASURY, institutionId: sessionInst } }))
    })
    renderWithRouter(<Treasury />, '/treasury')
    await waitFor(() =>
      expect(screen.getByLabelText('Institution')).toHaveTextContent('Acme Bank (your institution)'),
    )
  })

  it('raw UUIDs stay out: accounts, journal and filings are name-first; filings card compact', async () => {
    const instId = '22222222-2222-4222-8222-222222222222'
    const acctId = '33333333-3333-4333-8333-333333333333'
    const journalId = '44444444-4444-4444-8444-444444444444'
    const makerId = '55555555-5555-4555-8555-555555555555'
    const treasury = {
      institutionId: instId,
      positions: [{ accountId: acctId, institutionId: instId, currency: 'NGN', accountType: 'settlement', availableMinor: 5000000, reservedMinor: 0, creditLineMinor: null }],
      movements: [{ movementId: 'mv_1', institutionId: instId, type: 'fund', amountMinor: 100000, currency: 'NGN', journalId, status: 'completed', createdAt: '2026-12-04T08:00:00Z' }],
      exposure: {},
    }
    const filing = approval({
      makerId,
      payload: {
        institutionId: instId, amount: 125000, currency: 'NGN', account: acctId, idempotencyKey: 'key-1',
        intent: {
          institutionId: instId, operatorId: makerId, action: 'treasury.fund', purpose: 'Prefund',
          asset: 'NGN', amountMinor: 125000, destination: acctId, policyConfigured: false,
          approvalsRequired: 'maker-checker: second different admin', status: 'PENDING_APPROVAL',
          filedAt: '2026-12-09T07:00:00Z',
        },
      },
    })
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/api/v1/admin/institutions')) return Promise.resolve(jsonResponse({ data: [{ id: instId, name: 'Acme Bank' }] }))
      if (url.includes('/api/v1/admin/approvals')) {
        const items = url.includes('action=treasury.transfer') ? [] : [filing]
        return Promise.resolve(jsonResponse({ data: items, page: { page: 1, pageSize: 25, totalItems: items.length, totalPages: 1 } }))
      }
      return Promise.resolve(jsonResponse({ data: treasury }))
    })
    const user = userEvent.setup()
    renderWithRouter(<Treasury />, `/treasury?institutionId=${instId}`)
    await waitFor(() => expect(screen.getAllByText(/NGN Settlement account/).length).toBeGreaterThan(0))
    expect(screen.getByText('Journal 44444444…')).toBeInTheDocument()
    for (const raw of [instId, acctId, journalId, makerId]) {
      expect(screen.queryByText(new RegExp(raw))).not.toBeInTheDocument()
    }
    // Compact filings metric (no stretched long-empty card).
    const filings = screen.getByText('Filings waiting')
    expect(filings.parentElement?.querySelector('.text-base')).not.toBeNull()
    await user.click(screen.getByRole('tab', { name: /^Filings/ }))
    await waitFor(() => expect(screen.getByText('Fund a treasury account')).toBeInTheDocument())
    expect(screen.getAllByText('Acme Bank').length).toBeGreaterThan(0)
    await user.click(screen.getByRole('button', { name: 'View details' }))
    await waitFor(() => expect(screen.getByText('Destination')).toBeInTheDocument())
    expect(screen.getAllByText(/NGN Settlement account/).length).toBeGreaterThan(0)
    for (const raw of [instId, acctId, journalId, makerId]) {
      expect(screen.queryByText(new RegExp(raw))).not.toBeInTheDocument()
    }
  })

  it('shows the 403 state', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(errorResponse('insufficient role', 'Admin Console requires the admin role', 403)))
    renderWithRouter(<Treasury />, '/treasury')
    await waitFor(() => expect(screen.getByText('Access denied')).toBeInTheDocument())
  })
})

describe('Treasury plain labels (re-walk fix)', () => {
  it('status and currency are plain', () => {
    expect(plainTreasuryStatus('PENDING_APPROVAL')).toBe('Pending approval')
    expect(currencyDisplayLabel('NGN')).toBe('Nigerian naira (NGN)')
  })
})

