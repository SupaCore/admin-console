import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { configure, screen, waitFor } from '@testing-library/react'
configure({ asyncUtilTimeout: 10000 })
import userEvent from '@testing-library/user-event'
import Institutions from './Institutions'
import { errorResponse, installFetchMock, jsonResponse, renderWithRouter } from '../test-helpers'

const INSTITUTIONS = [
  { id: 'inst_a', name: 'Bank A', legalName: 'Bank A Ltd', jurisdiction: 'NG', status: 'active', kybStatus: 'approved', kybExpiresAt: '2099-01-01T00:00:00Z' },
  { id: 'inst_b', name: 'Bank B', legalName: 'Bank B Ltd', jurisdiction: 'GH', status: 'active', kybStatus: 'approved', kybExpiresAt: '2026-01-01T00:00:00Z' },
]

describe('Institutions directory (Wave B)', () => {
  let fetchMock: ReturnType<typeof vi.fn>
  beforeEach(() => { fetchMock = installFetchMock() })
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

  function mockList() {
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/api/v1/admin/institutions')) return Promise.resolve(jsonResponse({ data: INSTITUTIONS }))
      return Promise.resolve(jsonResponse({ data: {} }))
    })
  }

  it('lists institutions by name and links each row to its detail page', async () => {
    mockList()
    renderWithRouter(<Institutions />, '/institutions')
    const link = await screen.findByRole('link', { name: 'Bank A' })
    expect(link).toHaveAttribute('href', '/institutions/inst_a')
    expect(screen.getByRole('link', { name: 'Bank B' })).toHaveAttribute('href', '/institutions/inst_b')
    // Expired KYB is flagged on the row.
    expect(screen.getAllByText(/\(expired\)/)).toHaveLength(1)
    expect(screen.queryByText(/Planned/)).not.toBeInTheDocument()
  })

  it('search filters by name reactively', async () => {
    mockList()
    const user = userEvent.setup()
    renderWithRouter(<Institutions />, '/institutions')
    await screen.findByRole('link', { name: 'Bank A' })
    await user.type(screen.getByLabelText('Search institutions by name'), 'Bank B')
    await waitFor(() => expect(screen.queryByRole('link', { name: 'Bank A' })).not.toBeInTheDocument())
    expect(screen.getByRole('link', { name: 'Bank B' })).toBeInTheDocument()
  })

  it('derives KYB from status when the backend field is absent, with counts and filter options', async () => {
    const rows = [
      { id: 'inst_p', name: 'Pending Bank', jurisdiction: 'TEST SANDBOX', status: 'PENDING_KYB', institutionType: 'bank', createdAt: '2026-11-01T00:00:00Z' },
      { id: 'inst_a2', name: 'Active Bank', jurisdiction: 'NG', status: 'ACTIVE', institutionType: 'fintech', createdAt: '2026-11-02T00:00:00Z' },
      { id: 'inst_s', name: 'Held Bank', jurisdiction: 'GH', status: 'SUSPENDED', createdAt: '2026-11-03T00:00:00Z' },
    ]
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/api/v1/admin/institutions')) return Promise.resolve(jsonResponse({ data: rows }))
      return Promise.resolve(jsonResponse({ data: {} }))
    })
    const user = userEvent.setup()
    renderWithRouter(<Institutions />, '/institutions')
    await screen.findByRole('link', { name: 'Pending Bank' })
    // KYB column is never blank: Pending / Approved / Suspended derived.
    expect(screen.getByText('Pending')).toBeInTheDocument()
    expect(screen.getByText('Approved')).toBeInTheDocument()
    expect(screen.getByText(/3 institutions · 1 active · 1 of 3 pending KYB · 1 suspended/)).toBeInTheDocument()
    expect(screen.getByText('Bank')).toBeInTheDocument()
    expect(screen.getByText('Fintech')).toBeInTheDocument()
    // Odd stored jurisdiction displays as-is; known codes are human.
    expect(screen.getByText('TEST SANDBOX')).toBeInTheDocument()
    expect(screen.getByText('Nigeria (NG)')).toBeInTheDocument()
    // Status label keeps the acronym.
    expect(screen.getByText('Pending KYB')).toBeInTheDocument()
    // KYB filter offers the derived states, human-labelled.
    await user.click(screen.getByLabelText('KYB filter'))
    expect(await screen.findByRole('option', { name: 'Pending' })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'Approved' })).toBeInTheDocument()
    await user.click(screen.getByRole('option', { name: 'Pending' }))
    await waitFor(() => expect(screen.queryByRole('link', { name: 'Active Bank' })).not.toBeInTheDocument())
    expect(screen.getByRole('link', { name: 'Pending Bank' })).toBeInTheDocument()
  })

  it('summary pending-KYB count matches the rows for mixed explicit and derived KYB', async () => {
    // Regression: "2 pending KYB" above a table full of Pending
    // KYB rows. Explicit kybStatus "PENDING_KYB", explicit
    // "pending" and a status-derived pending must all count the
    // same way the KYB column and filter see them; an explicit
    // approved wins over a PENDING_KYB institution status.
    const rows = [
      { id: 'inst_1', name: 'Explicit Pending Kyb Bank', jurisdiction: 'NG', status: 'PENDING_KYB', kybStatus: 'PENDING_KYB' },
      { id: 'inst_2', name: 'Explicit Pending Bank', jurisdiction: 'NG', status: 'ACTIVE', kybStatus: 'pending' },
      { id: 'inst_3', name: 'Derived Pending Bank', jurisdiction: 'NG', status: 'PENDING_KYB' },
      { id: 'inst_4', name: 'Approved Awaiting Activation Bank', jurisdiction: 'NG', status: 'PENDING_KYB', kybStatus: 'approved' },
      { id: 'inst_5', name: 'Derived Approved Bank', jurisdiction: 'NG', status: 'ACTIVE' },
    ]
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/api/v1/admin/institutions')) return Promise.resolve(jsonResponse({ data: rows }))
      return Promise.resolve(jsonResponse({ data: {} }))
    })
    const user = userEvent.setup()
    renderWithRouter(<Institutions />, '/institutions')
    await screen.findByRole('link', { name: 'Explicit Pending Kyb Bank' })
    // 3 of the 5 rows show KYB "Pending"; the summary says so,
    // with its scope, instead of under-counting explicit values.
    expect(screen.getAllByText('Pending')).toHaveLength(3)
    expect(
      screen.getByText(/5 institutions · 2 active · 3 of 5 pending KYB · 0 suspended/),
    ).toBeInTheDocument()
    // One canonical KYB filter state, matching the same 3 rows.
    await user.click(screen.getByLabelText('KYB filter'))
    expect(await screen.findByRole('option', { name: 'Pending' })).toBeInTheDocument()
    expect(screen.queryByRole('option', { name: 'Pending KYB' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('option', { name: 'Pending' }))
    await waitFor(() =>
      expect(screen.queryByRole('link', { name: 'Derived Approved Bank' })).not.toBeInTheDocument(),
    )
    expect(screen.getByRole('link', { name: 'Explicit Pending Kyb Bank' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Explicit Pending Bank' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Derived Pending Bank' })).toBeInTheDocument()
    expect(
      screen.queryByRole('link', { name: 'Approved Awaiting Activation Bank' }),
    ).not.toBeInTheDocument()
  })

  it('live shape: 22 pending-KYB rows count as 22, not 2', async () => {
    // Regression (live, 16 Dec 2026): "2 of 25 pending KYB" above
    // 22 rows with Status "Pending KYB" (3 active). Only 2 rows
    // carried kybStatus PENDING (no onboarding case yet); the
    // other 20 carried their undecided onboarding state verbatim
    // from the BFF derivation (DRAFT / IN_REVIEW /
    // CHANGES_REQUESTED), which the summary did not count.
    const undecided = ['IN_REVIEW', 'DRAFT', 'CHANGES_REQUESTED']
    const rows = [
      ...Array.from({ length: 22 }, (_, i) => ({
        id: `inst_p${i}`,
        name: `Pending Bank ${i}`,
        jurisdiction: 'NG',
        status: 'PENDING_KYB',
        kybStatus: i < 2 ? 'PENDING' : undecided[i % undecided.length],
        onboardingStatus: i < 2 ? undefined : undecided[i % undecided.length],
      })),
      ...Array.from({ length: 3 }, (_, i) => ({
        id: `inst_a${i}`,
        name: `Active Bank ${i}`,
        jurisdiction: 'NG',
        status: 'ACTIVE',
        kybStatus: 'APPROVED',
      })),
    ]
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/api/v1/admin/institutions')) return Promise.resolve(jsonResponse({ data: rows }))
      return Promise.resolve(jsonResponse({ data: {} }))
    })
    const user = userEvent.setup()
    renderWithRouter(<Institutions />, '/institutions')
    await screen.findByRole('link', { name: 'Pending Bank 0' })
    expect(
      screen.getByText(/25 institutions · 3 active · 22 of 25 pending KYB · 0 suspended/),
    ).toBeInTheDocument()
    // KYB column agrees with the header: 22 Pending badges.
    expect(screen.getAllByText('Pending')).toHaveLength(22)
    expect(screen.getAllByText('Pending KYB')).toHaveLength(22)
    // One canonical KYB filter state matching the same 22 rows.
    await user.click(screen.getByLabelText('KYB filter'))
    expect(await screen.findByRole('option', { name: 'Pending' })).toBeInTheDocument()
    expect(screen.queryByRole('option', { name: 'In review' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('option', { name: 'Pending' }))
    await waitFor(() =>
      expect(screen.queryByRole('link', { name: 'Active Bank 0' })).not.toBeInTheDocument(),
    )
    expect(screen.getByText(/22 of 25 institutions/)).toBeInTheDocument()
  })

  it('shows the 403 state', async () => {
    fetchMock.mockImplementation(() =>
      Promise.resolve(errorResponse('insufficient role', 'Admin Console requires the admin role', 403)),
    )
    renderWithRouter(<Institutions />, '/institutions')
    await waitFor(() => expect(screen.getByText('Access denied')).toBeInTheDocument())
  })
})
