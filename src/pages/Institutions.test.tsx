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
    expect(screen.getByText(/3 institutions · 1 active · 1 pending KYB · 1 suspended/)).toBeInTheDocument()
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

  it('shows the 403 state', async () => {
    fetchMock.mockImplementation(() =>
      Promise.resolve(errorResponse('insufficient role', 'Admin Console requires the admin role', 403)),
    )
    renderWithRouter(<Institutions />, '/institutions')
    await waitFor(() => expect(screen.getByText('Access denied')).toBeInTheDocument())
  })
})
