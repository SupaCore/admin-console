import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { configure, screen, waitFor } from '@testing-library/react'

// Slow shared-CPU runner: the default 1s waitFor flakes on first paint
// (vitest.config already gives interaction tests a 15s testTimeout).
configure({ asyncUtilTimeout: 10000 })
import Compliance, { plainComplianceText, plainPerson, shortRef } from './Compliance'
import {
  TEST_SESSION_USER,
  errorResponse,
  installFetchMock,
  jsonResponse,
  renderWithRouter,
} from '../test-helpers'

const PAGE = { page: 1, pageSize: 25, totalItems: 1, totalPages: 1 }

// E64 summary, real W6 shape: flat counts; openCases/holdsCount null
// (no cases/holds store exists); travelRuleStatus counts persisted
// records and names the vendors that actually carried them.
const SUMMARY = {
  institutionId: 'inst_b',
  screeningVolume: 1200,
  sanctionsMatches: 2,
  kybFailures: 5,
  sanctionsListEntries: 41,
  amlAlertsOpen: 3,
  openCases: null,
  holdsCount: null,
  travelRuleStatus: { records: 44, vendors: ['notabene', 'trisa'], latestAt: '2026-12-04T08:30:00Z' },
}

// E68 watchlist, real W6 shape: version/date IS the last sync time.
const WATCHLIST = {
  vendor: '',
  vendorOnboarded: false,
  lastSyncStatus: 'ok',
  lastSyncAt: '2026-12-01T00:00:00Z',
  lastCheckedAt: '2026-12-01T00:00:00Z',
  localCount: 41,
  listStatus: 'local',
}

const HOLDS = [
  { id: 'hold_1', institutionId: 'inst_b', accountId: 'acct_9', currency: 'NGN', amountMinor: 250000, reason: 'sanctions review', reference: 'st_9', placedBy: 'ops_alice', status: 'ACTIVE', createdAt: '2026-12-02T10:00:00Z' },
]

// E66 screening, real W6 shape: persisted ComplianceDecision.
// scr_1 is a sanctions match (reason + risk 100); scr_2 is a KYB
// failure (reason "KYB not completed", risk 90) — separate findings.
const SCREENING = [
  { id: 'scr_1', institutionId: 'inst_b', approved: false, riskScore: 100, reason: 'sanctions match', counterparty: 'Acme Ltd', amount: 500000, createdAt: '2026-12-04T08:00:00Z', sanctionsListStatus: 'vendor-live', sanctionsWarning: '', vendor: 'lseg' },
  { id: 'scr_2', institutionId: 'inst_c', approved: false, riskScore: 90, reason: 'KYB not completed', counterparty: 'Beta Inc', amount: 250000, createdAt: '2026-12-04T07:00:00Z', sanctionsListStatus: 'local', sanctionsWarning: '', vendor: '' },
]

// E67 Travel Rule, real W6 shape: persisted engine record — exchange,
// parties, vendor actually used, protocol, status, createdAt.
const TRAVEL_RULE = [
  { id: 'tr_1', institutionId: 'inst_b', exchangeId: 'ex_1', originator: 'Alice', beneficiary: 'Bob', originatingVasp: 'vasp_a', beneficiaryVasp: 'vasp_b', asset: 'USDC', amount: '100.00', vendor: 'notabene', protocol: 'ivms101', status: 'sent', createdAt: '2026-12-04T08:30:00Z' },
  { id: 'tr_2', institutionId: 'inst_b', exchangeId: 'ex_2', originator: 'Carol', beneficiary: 'Dave', originatingVasp: 'vasp_a', beneficiaryVasp: 'vasp_c', asset: 'EUR', amount: '50.00', vendor: 'trisa', protocol: 'ivms101', status: 'failed', createdAt: '2026-12-04T08:00:00Z' },
]

describe('Compliance oversight (A15)', () => {
  let fetchMock: ReturnType<typeof vi.fn>

  beforeEach(() => {
    fetchMock = installFetchMock()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  function mockCompliance() {
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/api/v1/admin/compliance/summary')) {
        return Promise.resolve(jsonResponse({ data: SUMMARY }))
      }
      if (url.includes('/api/v1/admin/compliance/watchlist')) {
        return Promise.resolve(jsonResponse({ data: WATCHLIST }))
      }
      if (url.includes('/api/v1/admin/compliance/holds')) {
        return Promise.resolve(jsonResponse({ data: HOLDS, page: PAGE }))
      }
      if (url.includes('/api/v1/admin/compliance/screening')) {
        return Promise.resolve(jsonResponse({ data: SCREENING, page: PAGE }))
      }
      if (url.includes('/api/v1/admin/institutions')) {
        return Promise.resolve(jsonResponse({ data: [
          { id: 'inst_b', name: 'Beta Bank', status: 'PENDING_KYB', kybStatus: 'PENDING' },
          { id: 'inst_a', name: 'Alpha Bank', status: 'ACTIVE', kybStatus: 'APPROVED', kybExpiresAt: '2027-12-31T00:00:00Z' },
        ] }))
      }
      if (url.includes('/api/v1/admin/compliance/approvals')) {
        return Promise.resolve(jsonResponse({ data: [{ id: 'ca_1', kind: 'sanction', action: 'sanction.delete', resourceId: 'entry_9', maker: 'maker_1', status: 'PENDING', createdAt: '2026-12-04T08:00:00Z' }] }))
      }
      if (url.includes('/api/v1/admin/compliance/kyb/')) {
        return Promise.resolve(jsonResponse({ data: { institutionId: 'inst_b', status: 'APPROVED' } }))
      }
      if (url.includes('/api/v1/admin/compliance/travel-rule')) {
        return Promise.resolve(jsonResponse({ data: TRAVEL_RULE, page: PAGE }))
      }
      return Promise.resolve(jsonResponse({ data: {} }))
    })
  }

  it('shows sanctions matches and KYB failures as separate numbers (corrected B-19 shape)', async () => {
    mockCompliance()
    renderWithRouter(<Compliance />, '/compliance?institutionId=inst_b', { ...TEST_SESSION_USER, institutionId: 'inst_b' })
    await waitFor(() => expect(screen.getByText('Screening summary')).toBeInTheDocument())
    const calls = fetchMock.mock.calls.map(([url]) => url as string)
    expect(calls.some((url) => url.includes('/api/v1/admin/compliance/summary'))).toBe(true)
    expect(calls.some((url) => url.includes('institutionId=inst_b'))).toBe(true)
    // "Sanctions matches" and "KYB failures" are distinct labels with distinct counts (2 vs 5).
    expect(screen.getByText('Sanctions matches')).toBeInTheDocument()
    expect(screen.getByText('KYB failures')).toBeInTheDocument()
    expect(screen.getByText('1200')).toBeInTheDocument()
    // No cases/holds store exists — E64 returns null, rendered unavailable, never a fake zero.
    expect(screen.getByText('Open cases')).toBeInTheDocument()
    expect(screen.getAllByText('Not reported').length).toBeGreaterThan(0)
  })

  it('lists holds with reason and amount — read-only', async () => {
    mockCompliance()
    renderWithRouter(<Compliance />, '/compliance?institutionId=inst_b', { ...TEST_SESSION_USER, institutionId: 'inst_b' })
    await waitFor(() => expect(screen.getByText('Sanctions review')).toBeInTheDocument())
    expect(screen.getByText('NGN 2,500.00')).toBeInTheDocument()
    expect(screen.getByText('Ref st_9')).toBeInTheDocument()
    expect(screen.queryByText('acct_9')).not.toBeInTheDocument()
    expect(screen.queryByText('ops_alice')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /release hold/i })).not.toBeInTheDocument()
  })

  it('screening rows keep a sanctions match distinct from a KYB failure', async () => {
    mockCompliance()
    renderWithRouter(<Compliance />, '/compliance?institutionId=inst_b', { ...TEST_SESSION_USER, institutionId: 'inst_b' })
    await waitFor(() => expect(screen.getByText('scr_1')).toBeInTheDocument())
    // The persisted B-19 vocabulary: reason + risk score, not an invented enum.
    expect(screen.getByText('Sanctions match')).toBeInTheDocument()
    expect(screen.getByText('100')).toBeInTheDocument()
    expect(screen.getByText('KYB not completed')).toBeInTheDocument()
    expect(screen.getByText('90')).toBeInTheDocument()
    // The sanctions match is never labelled as a KYB failure.
    expect(screen.queryByText('kyb-failure')).not.toBeInTheDocument()
    expect(screen.queryByText('sanctions-match')).not.toBeInTheDocument()
    // Persisted decision fields pass through unchanged.
    expect(screen.getByText('Vendor live')).toBeInTheDocument()
    expect(screen.getByText('LSEG')).toBeInTheDocument()
    // No case actions exist in Admin.
    expect(screen.queryByRole('button', { name: /release hold/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /clear case/i })).not.toBeInTheDocument()
  })

  it('Travel Rule shows the vendor actually used, and the watchlist version/date', async () => {
    mockCompliance()
    renderWithRouter(<Compliance />, '/compliance?institutionId=inst_b', { ...TEST_SESSION_USER, institutionId: 'inst_b' })
    await waitFor(() => expect(screen.getByText('ex_1')).toBeInTheDocument())
    expect(screen.getByText('Notabene')).toBeInTheDocument()
    expect(screen.getByText('TRISA')).toBeInTheDocument()
    expect(screen.getByText(/01 Dec 2026/)).toBeInTheDocument()
    expect(screen.getAllByText(/Local/).length).toBeGreaterThanOrEqual(1)
  })

  it('prompts for an institution instead of firing requests that require one', async () => {
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/api/v1/admin/compliance/watchlist')) {
        return Promise.resolve(jsonResponse({ data: WATCHLIST }))
      }
      return Promise.resolve(jsonResponse({ data: {} }))
    })
    renderWithRouter(<Compliance />, '/compliance')
    await waitFor(() => expect(screen.getByText('Choose an institution')).toBeInTheDocument())
    const calls = fetchMock.mock.calls.map(([url]) => url as string)
    expect(calls.some((url) => url.includes('/api/v1/admin/compliance/summary'))).toBe(false)
    expect(calls.some((url) => url.includes('/api/v1/admin/compliance/screening'))).toBe(false)
    expect(calls.some((url) => url.includes('/api/v1/admin/compliance/travel-rule'))).toBe(false)
    expect(calls.some((url) => url.includes('/api/v1/admin/compliance/holds'))).toBe(false)
    // The watchlist is not institution-scoped and still loads.
    expect(calls.some((url) => url.includes('/api/v1/admin/compliance/watchlist'))).toBe(true)
  })

  it('shows the 403 state', async () => {
    fetchMock.mockImplementation(() =>
      Promise.resolve(errorResponse('insufficient role', 'Admin Console requires the admin role', 403)),
    )
    renderWithRouter(<Compliance />, '/compliance?institutionId=inst_b', { ...TEST_SESSION_USER, institutionId: 'inst_b' })
    await waitFor(() => expect(screen.getByText('Access denied')).toBeInTheDocument())
  })

  it('KYB and compliance decisions live in Compliance Console — even a compliance role cannot decide here', async () => {
    mockCompliance()
    renderWithRouter(<Compliance />, '/compliance?institutionId=inst_b', { ...TEST_SESSION_USER, roles: ['admin', 'compliance'], institutionId: 'inst_b' })
    await waitFor(() => expect(screen.getByText('Compliance decisions')).toBeInTheDocument())
    expect(screen.getByText(/KYB is decided in the Compliance Console/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Confirm KYB approval' })).not.toBeInTheDocument()
    // Queue stays readable…
    await waitFor(() => expect(screen.getByText('Sanction delete')).toBeInTheDocument())
    expect(screen.getByText('Name not reported (ref maker_1)')).toBeInTheDocument()
    // …but Approve/Reject are disabled for everyone in Admin, with
    // the plain reason named, and no decide write is ever sent.
    expect(screen.getByRole('button', { name: 'Approve' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Reject' })).toBeDisabled()
    expect(
      screen.getByText(/Decisions are made in the Compliance Console\. This queue is view only in the Admin Console — Approve and Reject are disabled here for everyone\./),
    ).toBeInTheDocument()
    expect(screen.queryByText(/Approver only/)).not.toBeInTheDocument()
    expect(
      fetchMock.mock.calls.some(
        ([u, i]) =>
          /\/compliance\/approvals\/ca_1\/(approve|reject)/.test(String(u)) &&
          (i as RequestInit | undefined)?.method === 'POST',
      ),
    ).toBe(false)
    expect(fetchMock.mock.calls.some(([u]) => String(u).includes('/compliance/kyb/'))).toBe(false)
  })

  it.each([
    ['admin', ['admin']],
    ['read-only', ['read-only']],
    ['no recorded role', []],
  ])('%s can read the decisions queue, with Approve/Reject disabled', async (_label, roles) => {
    mockCompliance()
    renderWithRouter(<Compliance />, '/compliance?institutionId=inst_b', { ...TEST_SESSION_USER, roles, institutionId: 'inst_b' })
    await waitFor(() => expect(screen.getByText('Sanction delete')).toBeInTheDocument())
    expect(screen.getByText('Name not reported (ref maker_1)')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Approve' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Reject' })).toBeDisabled()
    expect(
      screen.getByText(/Approve and Reject are disabled here for everyone/),
    ).toBeInTheDocument()
  })

  it('shows a platform queue from the institution directory', async () => {
    mockCompliance()
    renderWithRouter(<Compliance />, '/compliance', { ...TEST_SESSION_USER, institutionId: 'inst_b' })
    await waitFor(() => expect(screen.getByText('Needs attention — all institutions')).toBeInTheDocument())
    expect(screen.getByText('Beta Bank')).toBeInTheDocument()
    expect(screen.getByText('KYB needs attention')).toBeInTheDocument()
  })

  it('bound admin views another institution KYB/compliance, with no approve form', async () => {
    mockCompliance()
    renderWithRouter(<Compliance />, '/compliance?institutionId=inst_a', { ...TEST_SESSION_USER, institutionId: 'inst_b' })
    // View works: summary/screening data loads for the other institution.
    await waitFor(() => expect(screen.getByText('Screening summary')).toBeInTheDocument())
    expect(screen.getByText('View only')).toBeInTheDocument()
    expect(screen.queryByText('Access denied')).not.toBeInTheDocument()
    // Approve stays confined: no KYB approve form for another institution.
    expect(screen.queryByRole('button', { name: 'Confirm KYB approval' })).not.toBeInTheDocument()
    expect(screen.queryByLabelText('KYB approval reason')).not.toBeInTheDocument()
    const calls = fetchMock.mock.calls.map(([url]) => url as string)
    expect(calls.some((url) => url.includes('/compliance/summary') && url.includes('institutionId=inst_a'))).toBe(true)
    expect(calls.some((url) => url.includes('/compliance/screening'))).toBe(true)
    expect(calls.some((url) => url.includes('/compliance/holds'))).toBe(true)
    expect(calls.some((url) => url.includes('/compliance/travel-rule'))).toBe(true)
    // No KYB approve write was attempted.
    expect(calls.some((url) => url.includes('/compliance/kyb/'))).toBe(false)
  })
})

describe('Compliance KYB all-clear gating (full-set needs-attention)', () => {
  let fetchMock: ReturnType<typeof vi.fn>
  beforeEach(() => { fetchMock = installFetchMock() })
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

  const APPROVED_PAGE = [
    { id: 'inst_a', name: 'Alpha Bank', status: 'ACTIVE', kybStatus: 'APPROVED', kybExpiresAt: '2027-12-31T00:00:00Z' },
  ]

  function mock(institutionsBody: unknown) {
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/api/v1/admin/compliance/watchlist')) return Promise.resolve(jsonResponse({ data: WATCHLIST }))
      if (url.includes('/api/v1/admin/institutions')) return Promise.resolve(jsonResponse(institutionsBody))
      if (url.includes('/api/v1/admin/compliance/approvals')) return Promise.resolve(jsonResponse({ data: [] }))
      return Promise.resolve(jsonResponse({ data: {} }))
    })
  }

  it('empty returned queue but full-set needs-attention > 0 is not an all-clear', async () => {
    mock({
      data: APPROVED_PAGE,
      page: PAGE,
      meta: { summary: { total: 10, kybByStatus: { approved: 8, pending: 2 } } },
    })
    renderWithRouter(<Compliance />, '/compliance', { ...TEST_SESSION_USER, institutionId: 'inst_a' })
    await waitFor(() => expect(screen.getByText(/need KYB attention across all institutions/)).toBeInTheDocument())
    expect(screen.getByText('KYB needs attention').parentElement?.textContent).toContain('2')
    expect(screen.queryByText('Every institution has approved, unexpired KYB.')).not.toBeInTheDocument()
  })

  it('full-set needs-attention of zero earns the all-clear', async () => {
    mock({
      data: APPROVED_PAGE,
      page: PAGE,
      meta: { summary: { total: 1, kybByStatus: { approved: 1 } } },
    })
    renderWithRouter(<Compliance />, '/compliance', { ...TEST_SESSION_USER, institutionId: 'inst_a' })
    await waitFor(() => expect(screen.getByText('Every institution has approved, unexpired KYB.')).toBeInTheDocument())
  })

  it('no summary: empty returned page is labelled not an all-clear', async () => {
    mock({ data: APPROVED_PAGE, page: PAGE })
    renderWithRouter(<Compliance />, '/compliance', { ...TEST_SESSION_USER, institutionId: 'inst_a' })
    await waitFor(() => expect(screen.getByText(/not an all-clear for every institution/)).toBeInTheDocument())
    expect(screen.queryByText('Every institution has approved, unexpired KYB.')).not.toBeInTheDocument()
  })
})

describe('Compliance plain labels (re-walk fix)', () => {
  it('raw tokens, vendors and ids become plain name-first text', () => {
    expect(plainComplianceText('sanction.delete')).toBe('Sanction delete')
    expect(plainComplianceText('vendor-live')).toBe('Vendor live')
    expect(plainComplianceText('lseg')).toBe('LSEG')
    expect(plainPerson('ops_alice')).toContain('Name not reported')
    expect(shortRef('12345678-1234-4234-8234-123456789abc')).toBe('Ref 12345678…')
  })
})

