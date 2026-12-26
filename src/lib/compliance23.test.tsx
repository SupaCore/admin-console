import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { configure, screen, waitFor } from '@testing-library/react'
configure({ asyncUtilTimeout: 10000 })
import Compliance from '../pages/Compliance'
import ComplianceInstitutionDetail from '../pages/ComplianceInstitutionDetail'
import ComplianceCaseDetail from '../pages/ComplianceCaseDetail'
import LedgerCorrections from '../pages/LedgerCorrections'
import { resolveKybDisplay } from '../pages/kybShared'
import {
  TEST_SESSION_USER,
  errorResponse,
  installFetchMock,
  jsonResponse,
  renderAt,
  renderWithRouter,
} from '../test-helpers'

/**
 * 23 Dec Admin defects: Compliance View → dedicated detail page,
 * Decisions waiting load failure, ACTIVE-but-KYB-waiting
 * contradiction, reconciliation-runs copy (covered in
 * ReconciliationRuns.test), ledger-corrections unavailable flash.
 */
const PAGE = { page: 1, pageSize: 25, totalItems: 1, totalPages: 1 }
const SUMMARY = {
  institutionId: 'inst_b',
  screeningVolume: 3,
  sanctionsMatches: 1,
  kybFailures: 1,
  sanctionsListEntries: 41,
  amlAlertsOpen: 0,
  openCases: 1,
  holdsCount: 0,
  travelRuleStatus: { records: 0, vendors: [], latestAt: null },
}
const CASE = {
  id: 'case_1',
  source: 'sanctions',
  sourceLabel: 'Sanctions screening',
  subjectRef: 'Beta Bank',
  institutionId: 'inst_b',
  institutionVerified: true,
  institutionName: 'Beta Bank',
  status: 'OPEN',
  statusLabel: 'Open',
  assignee: 'ops_alice',
  openedAt: '2026-12-20T08:00:00Z',
  slaDueAt: '2026-12-27T08:00:00Z',
  disposition: null,
  notes: [{ id: 'n1', author: 'ops_alice', body: 'Checking the match.', at: '2026-12-20T09:00:00Z' }],
  notesCount: 1,
  attachments: [],
  history: [{ action: 'Case opened', actor: 'system', at: '2026-12-20T08:00:00Z' }],
}

describe('resolveKybDisplay (ACTIVE vs KYB waiting)', () => {
  const now = new Date('2026-12-23T00:00:00Z').getTime()
  it('ACTIVE + waiting + future expiry is KYB approved, with the backend contradiction named', () => {
    const resolved = resolveKybDisplay(
      { status: 'ACTIVE', kybStatus: 'WAITING', kybExpiresAt: '2027-01-19T00:00:00Z' },
      now,
    )
    expect(resolved.label).toBe('KYB approved')
    expect(resolved.approvedUnexpired).toBe(true)
    expect(resolved.needsAttention).toBe(false)
    expect(resolved.contradiction).toMatch(/Backend record needs fixing/)
  })
  it('ACTIVE + waiting + past expiry (the 19th) is Expired, never waiting', () => {
    const resolved = resolveKybDisplay(
      { status: 'ACTIVE', kybStatus: 'PENDING', kybExpiresAt: '2026-12-19T00:00:00Z' },
      now,
    )
    expect(resolved.label).toBe('Expired')
    expect(resolved.needsAttention).toBe(true)
    expect(resolved.contradiction).toMatch(/expiry has passed/)
  })
  it('ACTIVE with no KYB record is record-missing, approval not invented', () => {
    const resolved = resolveKybDisplay({ status: 'ACTIVE' }, now)
    expect(resolved.label).toBe('Active — KYB record missing')
    expect(resolved.approvedUnexpired).toBe(false)
    expect(resolved.needsAttention).toBe(true)
  })
  it('approved + expired flag is Expired', () => {
    const resolved = resolveKybDisplay(
      { status: 'ACTIVE', kybStatus: 'APPROVED', kybExpiresAt: '2027-01-19T00:00:00Z', kybExpired: true },
      now,
    )
    expect(resolved.label).toBe('Expired')
  })
})

describe('Compliance View navigation + Decisions waiting', () => {
  let fetchMock: ReturnType<typeof vi.fn>
  beforeEach(() => { fetchMock = installFetchMock() })
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

  function mock(approvalsBody: unknown, approvalsStatus = 200) {
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/compliance/summary')) return Promise.resolve(jsonResponse({ data: SUMMARY }))
      if (url.includes('/compliance/watchlist')) return Promise.resolve(jsonResponse({ data: { listStatus: 'local', lastSyncAt: '2026-12-01T00:00:00Z', localCount: 41 } }))
      if (url.includes('/compliance/cases')) return Promise.resolve(jsonResponse({ data: [CASE], page: PAGE }))
      if (url.includes('/compliance/approvals')) {
        return Promise.resolve(
          approvalsStatus === 200
            ? jsonResponse(approvalsBody)
            : errorResponse('unknown status', 'unknown status PENDING', approvalsStatus),
        )
      }
      if (url.includes('/api/v1/admin/institutions')) {
        return Promise.resolve(jsonResponse({
          data: [
            { id: 'inst_b', name: 'Beta Bank', status: 'PENDING_KYB', kybStatus: 'PENDING' },
            // ACTIVE + waiting + future expiry: approved, not queued.
            { id: 'inst_a', name: 'Alpha Bank', status: 'ACTIVE', kybStatus: 'WAITING', kybExpiresAt: '2099-01-19T00:00:00Z' },
          ],
        }))
      }
      return Promise.resolve(jsonResponse({ data: [], page: PAGE }))
    })
  }

  it('queue View is a link to the dedicated institution detail page; ACTIVE+waiting+expiry is not queued as waiting', async () => {
    mock({ data: [] })
    renderWithRouter(<Compliance />, '/compliance', { ...TEST_SESSION_USER, institutionId: 'inst_b' })
    const view = await screen.findByRole('link', { name: 'View Beta Bank' })
    expect(view).toHaveAttribute('href', '/compliance/institutions/inst_b')
    expect(screen.queryByText('Alpha Bank')).not.toBeInTheDocument()
    expect(screen.queryByText(/Waiting — no KYB/)).not.toBeInTheDocument()
    expect(screen.getByText('KYB approved').parentElement?.textContent).toContain('1')
    expect(screen.getByText('KYB needs attention').parentElement?.textContent).toContain('1')
  })

  it('case View is a link to the dedicated case detail page, not a modal', async () => {
    mock({ data: [] })
    renderWithRouter(<Compliance />, '/compliance?institutionId=inst_b', { ...TEST_SESSION_USER, institutionId: 'inst_b' })
    const view = await screen.findByRole('link', { name: /View case/ })
    expect(view).toHaveAttribute('href', '/compliance/cases/case_1?institutionId=inst_b')
  })

  it('Decisions waiting sends lowercase status=pending and reads a wrapped approvals shape', async () => {
    mock({ data: { approvals: [{ id: 'ca_1', action: 'sanction.delete', maker: 'maker_1', status: 'pending', createdAt: '2026-12-04T08:00:00Z' }] } })
    renderWithRouter(<Compliance />, '/compliance?institutionId=inst_b', { ...TEST_SESSION_USER, institutionId: 'inst_b' })
    await waitFor(() => expect(screen.getByText(/Sanction delete/i)).toBeInTheDocument())
    const approvalsCall = fetchMock.mock.calls.map(([url]) => String(url)).find((url) => url.includes('/compliance/approvals'))
    expect(approvalsCall).toContain('status=pending')
    expect(approvalsCall).not.toContain('PENDING')
    expect(screen.queryByText(/Decisions waiting could not be loaded/)).not.toBeInTheDocument()
    // Queue readable, decisions disabled in Admin for everyone —
    // they live in the Compliance Console.
    expect(screen.getAllByText(/Name not reported/).length).toBeGreaterThan(0)
    expect(screen.getByRole('button', { name: 'Approve' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Reject' })).toBeDisabled()
    expect(
      screen.getByText(/Decisions are made in the Compliance Console/),
    ).toBeInTheDocument()
  })

  it('Decisions waiting failure shows the backend reason, not a bare could-not-load', async () => {
    mock(null, 400)
    renderWithRouter(<Compliance />, '/compliance?institutionId=inst_b', { ...TEST_SESSION_USER, institutionId: 'inst_b' })
    await waitFor(() =>
      expect(screen.getByText(/Decisions waiting could not be loaded: unknown status PENDING/)).toBeInTheDocument(),
    )
  })
})

describe('Compliance detail pages', () => {
  let fetchMock: ReturnType<typeof vi.fn>
  beforeEach(() => { fetchMock = installFetchMock() })
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

  it('institution detail shows full info, resolved KYB and a back link', async () => {
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/compliance/summary')) return Promise.resolve(jsonResponse({ data: SUMMARY }))
      if (url.includes('/compliance/watchlist')) return Promise.resolve(jsonResponse({ data: { listStatus: 'local', lastSyncAt: '2026-12-01T00:00:00Z' } }))
      if (url.includes('/compliance/cases')) return Promise.resolve(jsonResponse({ data: [CASE], page: PAGE }))
      if (url.includes('/api/v1/admin/institutions/inst_a')) {
        return Promise.resolve(jsonResponse({
          data: {
            id: 'inst_a', name: 'Alpha Bank', legalName: 'Alpha Bank Ltd', jurisdiction: 'NG',
            status: 'ACTIVE', kybStatus: 'WAITING', kybExpiresAt: '2099-01-19T00:00:00Z',
            contactEmail: 'ops@alpha.example', registrationNumber: 'RC123',
          },
        }))
      }
      return Promise.resolve(jsonResponse({ data: [], page: PAGE }))
    })
    renderAt(
      <ComplianceInstitutionDetail />,
      '/compliance/institutions/:institutionId',
      '/compliance/institutions/inst_a',
    )
    await waitFor(() => expect(screen.getByText('Institution and KYB')).toBeInTheDocument())
    expect(screen.getByRole('link', { name: /Back to Compliance/ })).toHaveAttribute('href', '/compliance')
    expect(screen.getByText('KYB approved')).toBeInTheDocument()
    expect(screen.getByText(/Backend record needs fixing/)).toBeInTheDocument()
    expect(screen.queryByText(/Waiting — no KYB/)).not.toBeInTheDocument()
    expect(screen.getByText('Screening summary')).toBeInTheDocument()
    expect(screen.getByText('Compliance cases')).toBeInTheDocument()
    expect(screen.getByText('Holds on money')).toBeInTheDocument()
    expect(screen.getAllByText('Travel Rule records').length).toBeGreaterThanOrEqual(1)
    expect(screen.getByRole('link', { name: /View case/ })).toHaveAttribute(
      'href',
      '/compliance/cases/case_1?institutionId=inst_a',
    )
  })

  it('case detail shows the full record with notes/history and a back link', async () => {
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/compliance/cases/case_1')) return Promise.resolve(jsonResponse({ data: CASE }))
      return Promise.resolve(jsonResponse({ data: {} }))
    })
    renderAt(
      <ComplianceCaseDetail />,
      '/compliance/cases/:caseId',
      '/compliance/cases/case_1?institutionId=inst_b',
    )
    await waitFor(() => expect(screen.getByText('Checking the match.')).toBeInTheDocument())
    expect(screen.getByText('Case opened')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Back to institution compliance/ })).toHaveAttribute(
      'href',
      '/compliance/institutions/inst_b',
    )
    expect(screen.getByText(/View only — case decisions/)).toBeInTheDocument()
  })
})

describe('Ledger corrections loading (no unavailable flash)', () => {
  let fetchMock: ReturnType<typeof vi.fn>
  beforeEach(() => { fetchMock = installFetchMock() })
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

  it('a transient 503 is retried behind the skeleton, then data loads', async () => {
    let mainCalls = 0
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/ledger/corrections') && url.includes('pageSize=25')) {
        mainCalls += 1
        if (mainCalls === 1) {
          return Promise.resolve(errorResponse('service unavailable', 'service unavailable', 503))
        }
      }
      return Promise.resolve(jsonResponse({
        data: [{ id: 'cr_1', journalId: 'j_1', reason: 'Wrong currency.', maker: 'ops_alice', status: 'pending', createdAt: '2026-11-27T08:00:00Z' }],
        page: PAGE,
      }))
    })
    renderWithRouter(<LedgerCorrections />, '/ledger/corrections')
    // During the retry window the unavailable state must not show.
    await new Promise((resolve) => setTimeout(resolve, 250))
    expect(screen.queryByText('Service unavailable')).not.toBeInTheDocument()
    await waitFor(() => expect(screen.getByText('cr_1')).toBeInTheDocument())
    expect(screen.queryByText('Service unavailable')).not.toBeInTheDocument()
    expect(mainCalls).toBeGreaterThanOrEqual(2)
  })

  it('unavailable shows only when the retry also fails', async () => {
    fetchMock.mockImplementation(() =>
      Promise.resolve(errorResponse('service unavailable', 'service unavailable', 503)),
    )
    renderWithRouter(<LedgerCorrections />, '/ledger/corrections')
    await waitFor(() => expect(screen.getByText('Service unavailable')).toBeInTheDocument())
  })
})
