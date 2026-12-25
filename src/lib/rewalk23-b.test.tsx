import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { configure, screen, waitFor } from '@testing-library/react'

configure({ asyncUtilTimeout: 10000 })
import Compliance from '../pages/Compliance'
import Institutions from '../pages/Institutions'
import KybKyc from '../pages/KybKyc'
import {
  activationReason,
  institutionDisplayName,
  mergeSubmissions,
  pendingKybGroupCount,
} from '../pages/kybShared'
import {
  TEST_SESSION_USER,
  installFetchMock,
  jsonResponse,
  renderWithRouter,
} from '../test-helpers'

const UUID = '3f8a2c1e-9b4d-4e7a-8c1f-2d5e6a7b8c9d'
const SUMMARY = {
  institutionId: UUID,
  screeningVolume: 99,
  sanctionsMatches: 9,
  kybFailures: 9,
  sanctionsListEntries: 41,
  amlAlertsOpen: 0,
  openCases: null,
  holdsCount: null,
  travelRuleStatus: { records: 0, vendors: [], latestAt: null },
}
const WATCHLIST = { vendor: '', lastSyncAt: '2026-12-01T00:00:00Z', localCount: 41, listStatus: 'local' }

describe('rewalk23 cluster B — names (defect 3)', () => {
  it('blank, UUID and own-id names are never shown as a name', () => {
    expect(institutionDisplayName({ id: 'inst_a', name: '  ' })).toBe('Unnamed institution')
    expect(institutionDisplayName({ id: UUID, name: UUID })).toBe('Unnamed institution')
    expect(institutionDisplayName({ id: 'inst_a', name: 'inst_a', legalName: 'Alpha Ltd' })).toBe('Alpha Ltd')
    expect(institutionDisplayName({ id: 'inst_a', name: ' Alpha Bank ' })).toBe('Alpha Bank')
    const [row] = mergeSubmissions([{ id: UUID, name: '', status: 'PENDING_KYB' }], [])
    expect(row.name).toBe('Unnamed institution')
  })
})

describe('rewalk23 cluster B — KYB contradictions (defect 4)', () => {
  it('latest onboarding decision speaks when the row has no KYB field', () => {
    const rows = mergeSubmissions(
      [
        { id: 'inst_c', name: 'Bank C', status: 'ACTIVE' },
        { id: 'inst_d', name: 'Bank D', status: 'PENDING_KYB' },
        { id: 'inst_e', name: 'Bank E', status: 'KYB_APPROVED' },
      ],
      [
        { id: 'ob_c', institutionId: 'inst_c', status: 'APPROVED', updatedAt: '2026-10-05T00:00:00Z' },
        { id: 'ob_d', institutionId: 'inst_d', status: 'REJECTED', updatedAt: '2026-10-05T00:00:00Z' },
        { id: 'ob_e', institutionId: 'inst_e', status: 'DRAFT', updatedAt: '2026-10-05T00:00:00Z' },
      ],
    )
    // ACTIVE + approved case is KYB approved (not WAITING/pending);
    // PENDING_KYB + rejected case is rejected; an undecided case
    // never overrides the KYB_APPROVED lifecycle.
    expect(rows.find((r) => r.institutionId === 'inst_c')?.kybStatus).toBe('APPROVED')
    expect(rows.find((r) => r.institutionId === 'inst_d')?.kybStatus).toBe('REJECTED')
    expect(rows.find((r) => r.institutionId === 'inst_e')?.kybStatus).toBe('KYB_APPROVED')
  })

  it('activation wording keeps KYB approved distinct from ACTIVE', () => {
    const reason = activationReason({ status: 'PENDING_KYB', kybStatus: 'APPROVED' })
    expect(reason).toContain('KYB is approved')
    expect(reason).toContain('not active')
    expect(reason).not.toContain('needs KYB approved first')
  })

  it('pending group count covers every undecided spelling the rows use', () => {
    expect(
      pendingKybGroupCount({
        pending: 1, pending_kyb: 2, draft: 3, in_review: 4,
        changes_requested: 5, waiting: 6, additional_info_required: 7,
        approved: 100, rejected: 100,
      }),
    ).toBe(28)
    expect(pendingKybGroupCount(undefined)).toBeUndefined()
  })
})

describe('rewalk23 cluster B — Compliance page (defects 3, 4, 10)', () => {
  let fetchMock: ReturnType<typeof vi.fn>
  beforeEach(() => { fetchMock = installFetchMock() })
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

  // Whole set returned (4 rows, summary total 4) but the summary
  // approved group counts the expired approval: KPIs must follow
  // the rows, not total-minus-approved.
  const INSTITUTIONS = [
    { id: UUID, name: 'Alpha Bank', status: 'KYB_APPROVED' },
    { id: 'inst_b', name: '', legalName: 'Beta Legal Ltd', status: 'ACTIVE' },
    { id: 'inst_c', name: 'inst_c', status: 'PENDING_KYB', kybStatus: 'DRAFT' },
    { id: 'inst_d', name: 'Delta Bank', status: 'ACTIVE', kybStatus: 'APPROVED', kybExpiresAt: '2020-01-01T00:00:00Z' },
  ]

  function mock() {
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/compliance/summary')) return Promise.resolve(jsonResponse({ data: SUMMARY }))
      if (url.includes('/compliance/watchlist')) return Promise.resolve(jsonResponse({ data: WATCHLIST }))
      if (url.includes('/compliance/cases')) {
        return Promise.resolve(jsonResponse({
          data: [{
            id: 'case_1', subjectRef: UUID, institutionId: UUID, institutionVerified: false,
            institutionName: null, source: 'sanctions_screening', sourceLabel: null,
            status: 'IN_REVIEW', statusLabel: null, isOpen: true, assignee: null,
            openedAt: '2026-12-01T00:00:00Z', slaDueAt: null,
          }],
          page: { page: 1, pageSize: 25, totalItems: 1, totalPages: 1 },
        }))
      }
      if (url.includes('/compliance/screening')) {
        return Promise.resolve(jsonResponse({
          data: [{ id: 'scr_1', institutionId: UUID, approved: false, riskScore: 100, reason: 'sanctions match', createdAt: '2026-12-04T08:00:00Z', sanctionsListStatus: 'local', sanctionsWarning: '', vendor: '' }],
          page: { page: 1, pageSize: 25, totalItems: 1, totalPages: 1 },
        }))
      }
      if (url.includes('/compliance/holds')) {
        return Promise.resolve(jsonResponse({
          data: [{ id: 'hold_1', institutionId: UUID, accountId: 'acct_9', currency: 'NGN', amountMinor: 100, reason: 'review', status: 'ACTIVE', createdAt: '2026-12-02T10:00:00Z' }],
          page: { page: 1, pageSize: 25, totalItems: 1, totalPages: 1 },
        }))
      }
      if (url.includes('/compliance/travel-rule')) return Promise.resolve(jsonResponse({ data: [], page: { page: 1, pageSize: 25, totalItems: 0, totalPages: 0 } }))
      if (url.includes('/compliance/approvals')) return Promise.resolve(jsonResponse({ data: [] }))
      if (url.includes('/api/v1/admin/institutions')) {
        return Promise.resolve(jsonResponse({
          data: INSTITUTIONS,
          page: { page: 1, pageSize: 100, totalItems: 4, totalPages: 1 },
          meta: { summary: { total: 4, kybByStatus: { approved: 2, pending: 1, waiting: 1 } } },
        }))
      }
      return Promise.resolve(jsonResponse({ data: {} }))
    })
  }

  it('queue/KPI agree with rows: KYB_APPROVED not queued, expired approved queued and counted', async () => {
    mock()
    renderWithRouter(<Compliance />, '/compliance', { ...TEST_SESSION_USER, institutionId: 'inst_b' })
    await waitFor(() => expect(screen.getByText('Needs attention — all institutions')).toBeInTheDocument())
    // Queue rows: Beta (ACTIVE, no KYB record), unnamed (DRAFT),
    // Delta (approved but expired). Alpha (KYB_APPROVED lifecycle,
    // no explicit KYB field) is approved, not "not recorded".
    expect(await screen.findByText('Beta Legal Ltd')).toBeInTheDocument()
    expect(screen.getByText('Unnamed institution')).toBeInTheDocument()
    expect(screen.getByText('Delta Bank')).toBeInTheDocument()
    expect(screen.queryByText('Alpha Bank')).not.toBeInTheDocument()
    expect(screen.queryByText('NOT RECORDED')).not.toBeInTheDocument()
    expect(screen.queryByText('DRAFT')).not.toBeInTheDocument()
    expect(screen.getByText('Active — KYB record missing')).toBeInTheDocument()
    expect(screen.getByText('Waiting for review')).toBeInTheDocument()
    expect(screen.getByText('Expired')).toBeInTheDocument()
    // KPIs follow the 3 queue rows / 1 approved-unexpired, not the
    // summary group (approved 2 incl. expired => needs 2).
    expect(screen.getByText('KYB needs attention').parentElement?.textContent).toContain('3')
    expect(screen.getAllByText('KYB approved').some((el) => el.parentElement?.textContent?.includes('1'))).toBe(true)
    expect(screen.queryByText('Every institution has approved, unexpired KYB.')).not.toBeInTheDocument()
  })

  it('case/screening names resolve through the directory; KPIs count the full lists', async () => {
    mock()
    renderWithRouter(<Compliance />, `/compliance?institutionId=${UUID}`, { ...TEST_SESSION_USER, institutionId: UUID })
    await waitFor(() => expect(screen.getByText('Screening summary')).toBeInTheDocument())
    // Case title/subject and screening institution show the name,
    // never the UUID subjectRef/institutionId.
    expect(await screen.findByText('Sanctions screening — Alpha Bank')).toBeInTheDocument()
    expect(screen.getAllByText('Alpha Bank').length).toBeGreaterThanOrEqual(2)
    expect(screen.queryByText(UUID)).not.toBeInTheDocument()
    expect(screen.getByText('In review')).toBeInTheDocument()
    // Full lists returned: volume 1, sanctions 1, KYB failures 0,
    // open cases 1, holds 1 — not the summary's 99/9/9/null/null.
    expect(screen.getByText('Screening volume').parentElement?.textContent).toContain('1')
    expect(screen.getByText('Sanctions matches').parentElement?.textContent).toContain('1')
    expect(screen.getByText('KYB failures').parentElement?.textContent).toContain('0')
    expect(screen.getByText('Open cases').parentElement?.textContent).toContain('1')
    expect(screen.getByText('Open holds').parentElement?.textContent).toContain('1')
  })
})

describe('rewalk23 cluster B — KYB/Institutions headers (defects 4, 10)', () => {
  let fetchMock: ReturnType<typeof vi.fn>
  beforeEach(() => { fetchMock = installFetchMock() })
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

  it('KYB header: approved case counts approved; summary spellings count pending on a partial page', async () => {
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/api/v1/admin/onboarding')) {
        return Promise.resolve(jsonResponse({
          data: [{ id: 'ob_c', institutionId: 'inst_c', status: 'APPROVED', updatedAt: '2026-10-05T00:00:00Z' }],
        }))
      }
      if (url.includes('/api/v1/admin/institutions')) {
        return Promise.resolve(jsonResponse({
          data: [
            { id: 'inst_a', name: 'Bank A', status: 'PENDING_KYB', kybStatus: 'pending' },
            { id: 'inst_c', name: 'Bank C', status: 'ACTIVE' },
          ],
          page: { page: 1, pageSize: 100, totalItems: 40, totalPages: 1 },
          meta: { summary: { total: 40, kybByStatus: { approved: 10, draft: 5, in_review: 5, pending: 5, waiting: 5 } } },
        }))
      }
      return Promise.resolve(jsonResponse({ data: {} }))
    })
    renderWithRouter(<KybKyc />, '/kyb')
    // Partial page: summary counts, with draft/in_review pending
    // spellings included (20 pending, not 10).
    expect(await screen.findByText(/40 submissions · 10 approved · 20 pending KYB/)).toBeInTheDocument()
    expect(screen.getAllByText('KYB approved').length).toBeGreaterThan(0)
  })

  it('Institutions: UUID name falls back to legal name; raw display string cannot contradict KYB', async () => {
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/api/v1/admin/institutions')) {
        return Promise.resolve(jsonResponse({
          data: [{
            id: UUID, name: UUID, legalName: 'Alpha Legal Ltd', jurisdiction: 'NG',
            status: 'PENDING_KYB', kybStatus: 'PENDING', kybStatusDisplay: 'APPROVED',
          }],
        }))
      }
      return Promise.resolve(jsonResponse({ data: {} }))
    })
    renderWithRouter(<Institutions />, '/institutions')
    expect(await screen.findByRole('link', { name: 'Alpha Legal Ltd' })).toBeInTheDocument()
    expect(screen.queryByText(UUID)).not.toBeInTheDocument()
    expect(screen.getByText('Waiting for review')).toBeInTheDocument()
    expect(screen.queryByText('APPROVED')).not.toBeInTheDocument()
    expect(screen.getByText(/1 institutions · 0 active · 1 of 1 waiting for a KYB decision/)).toBeInTheDocument()
  })
})
