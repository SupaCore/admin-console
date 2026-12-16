import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { configure, screen, waitFor } from '@testing-library/react'
configure({ asyncUtilTimeout: 10000 })
import userEvent from '@testing-library/user-event'
import KybKyc from './KybKyc'
import KybKycDetail from './KybKycDetail'
import { TEST_SESSION_USER, installFetchMock, jsonResponse, renderAt, renderWithRouter } from '../test-helpers'

const INSTITUTIONS = [
  { id: 'inst_a', name: 'Bank A', jurisdiction: 'NG', status: 'PENDING_KYB', kybStatus: 'pending', kybExpiresAt: null },
  { id: 'inst_b', name: 'Bank B', jurisdiction: 'GH', status: 'PENDING_KYB', kybStatus: 'pending', kybExpiresAt: null },
  { id: 'inst_c', name: 'Bank C', jurisdiction: 'NG', status: 'ACTIVE', kybExpiresAt: '2099-01-01T00:00:00Z' },
]
const ONBOARDING = [
  { id: 'ob_1', institutionId: 'inst_a', status: 'IN_REVIEW', submittedAt: '2026-11-02T00:00:00Z', decidedBy: 'checker-1', decisionReason: 'Awaiting documents', createdAt: '2026-11-01T00:00:00Z', updatedAt: '2026-11-20T00:00:00Z' },
  { id: 'ob_3', institutionId: 'inst_c', status: 'APPROVED', submittedAt: '2026-10-01T00:00:00Z', decidedBy: 'checker-2', decisionReason: 'Documents verified', decidedAt: '2026-10-05T00:00:00Z', createdAt: '2026-10-01T00:00:00Z', updatedAt: '2026-10-05T00:00:00Z' },
]

describe('KYB / KYC (Wave B)', () => {
  let fetchMock: ReturnType<typeof vi.fn>
  beforeEach(() => { fetchMock = installFetchMock() })
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

  function mockAll() {
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/compliance/kyb/inst_a/approve')) return Promise.resolve(jsonResponse({ data: { status: 'approved' } }))
      if (url.includes('/onboarding/ob_1/approve')) return Promise.resolve(jsonResponse({ data: { id: 'ob_1', institutionId: 'inst_a', status: 'APPROVED' } }))
      if (url.includes('/onboarding/ob_new/submit')) return Promise.resolve(jsonResponse({ data: { id: 'ob_new', institutionId: 'inst_b', status: 'SUBMITTED' } }))
      if (url.endsWith('/api/v1/admin/onboarding') && init?.method === 'POST') return Promise.resolve(jsonResponse({ data: { id: 'ob_new', institutionId: 'inst_b', status: 'DRAFT' } }))
      if (url.includes('/api/v1/admin/onboarding')) return Promise.resolve(jsonResponse({ data: ONBOARDING }))
      if (url.includes('/api/v1/admin/institutions/inst_')) {
        const id = url.includes('inst_a') ? 'inst_a' : url.includes('inst_c') ? 'inst_c' : 'inst_b'
        const row = INSTITUTIONS.find((r) => r.id === id)!
        return Promise.resolve(jsonResponse({ data: { institution: row, onboarding: ONBOARDING.filter((o) => o.institutionId === id), kybStatus: id === 'inst_c' ? 'APPROVED' : 'PENDING', kybExpiresAt: row.kybExpiresAt, rails: null, corridors: null } }))
      }
      if (url.includes('/api/v1/admin/institutions')) return Promise.resolve(jsonResponse({ data: INSTITUTIONS }))
      return Promise.resolve(jsonResponse({ data: {} }))
    })
  }

  it('list shows Approve for onboarded and Onboard for not onboarded', async () => {
    mockAll()
    renderWithRouter(<KybKyc />, '/kyb')
    await screen.findByRole('link', { name: 'Bank A' })
    expect(screen.getByRole('link', { name: 'Approve' })).toHaveAttribute('href', '/kyb/inst_a')
    expect(screen.getByRole('link', { name: 'Onboard' })).toHaveAttribute('href', '/kyb/inst_b')
    expect(screen.getByText('Not onboarded')).toBeInTheDocument()
    expect(screen.getByText(/3 submissions · 1 approved · 2 pending KYB/)).toBeInTheDocument()
    expect(screen.getByText('checker-1')).toBeInTheDocument()
  })

  it('active + approved shows View only, in list and detail, with no Decision section', async () => {
    mockAll()
    renderWithRouter(<KybKyc />, '/kyb')
    await screen.findByRole('link', { name: 'Bank C' })
    expect(screen.getByRole('link', { name: 'View' })).toHaveAttribute('href', '/kyb/inst_c')
    expect(screen.getAllByRole('link', { name: 'Approve' })).toHaveLength(1)
  })

  it('active + approved detail has no Approve/Onboard decision', async () => {
    mockAll()
    renderAt(<KybKycDetail />, '/kyb/:institutionId', '/kyb/inst_c')
    await screen.findByRole('heading', { name: 'Bank C' })
    expect(screen.getByRole('link', { name: 'View' })).toHaveAttribute('href', '/institutions/inst_c')
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Onboard' })).not.toBeInTheDocument()
    expect(screen.queryByText('Decision')).not.toBeInTheDocument()
    expect(screen.getByText('checker-2')).toBeInTheDocument()
    expect(screen.getByText('Documents verified')).toBeInTheDocument()
  })

  it('onboarded submission detail approves via the form modal', async () => {
    mockAll()
    const user = userEvent.setup()
    renderAt(<KybKycDetail />, '/kyb/:institutionId', '/kyb/inst_a', { ...TEST_SESSION_USER, institutionId: 'inst_a' })
    await screen.findByRole('heading', { name: 'Bank A' })
    await user.click(screen.getAllByRole('button', { name: 'Approve' })[0])
    await screen.findByRole('dialog', { name: 'Approve KYB / KYC' })
    await user.click(screen.getByLabelText('I confirm the documents were checked'))
    await user.type(screen.getByLabelText('Reason'), 'Documents verified')
    const buttons = screen.getAllByRole('button', { name: 'Approve' })
    await user.click(buttons[buttons.length - 1])
    await waitFor(() => expect(screen.getByText(/KYB approved for Bank A/)).toBeInTheDocument())
    const urls = fetchMock.mock.calls.map(([url]) => url as string)
    expect(urls.some((u) => u.includes('/api/v1/admin/compliance/kyb/inst_a/approve'))).toBe(true)
    expect(urls.some((u) => u.includes('/api/v1/admin/onboarding/ob_1/approve'))).toBe(true)
  })

  it('not-onboarded submission detail onboards via the form modal', async () => {
    mockAll()
    const user = userEvent.setup()
    renderAt(<KybKycDetail />, '/kyb/:institutionId', '/kyb/inst_b', { ...TEST_SESSION_USER, institutionId: 'inst_b' })
    await screen.findByRole('heading', { name: 'Bank B' })
    await user.click(screen.getByRole('button', { name: 'Onboard' }))
    await screen.findByRole('dialog', { name: 'Onboard institution' })
    await user.type(screen.getByLabelText('Reason'), 'Pilot partner')
    const buttons = screen.getAllByRole('button', { name: 'Onboard' })
    await user.click(buttons[buttons.length - 1])
    await waitFor(() => expect(screen.getByText(/Onboarding started for Bank B/)).toBeInTheDocument())
    const calls = fetchMock.mock.calls.map(([url, init]) => [url as string, init as RequestInit] as [string, RequestInit])
    expect(calls.some(([url, init]) => url.endsWith('/api/v1/admin/onboarding') && init?.method === 'POST')).toBe(true)
    expect(calls.some(([url]) => url.includes('/onboarding/ob_new/submit'))).toBe(true)
  })

  it('bound admin views another institution detail with no decision buttons', async () => {
    mockAll()
    renderAt(<KybKycDetail />, '/kyb/:institutionId', '/kyb/inst_a', { ...TEST_SESSION_USER, institutionId: 'inst_b' })
    await screen.findByRole('heading', { name: 'Bank A' })
    expect(screen.getByText(/View only/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Reject' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Request changes' })).not.toBeInTheDocument()
    expect(screen.queryByText('Decision')).not.toBeInTheDocument()
    const calls = fetchMock.mock.calls.map(([url, init]) => [url as string, init as RequestInit] as [string, RequestInit])
    expect(calls.some(([url, init]) => url.includes('/compliance/kyb/') && init?.method === 'POST')).toBe(false)
  })
})
