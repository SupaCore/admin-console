import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, configure, screen, waitFor } from '@testing-library/react'
configure({ asyncUtilTimeout: 10000 })
import userEvent from '@testing-library/user-event'
import Policy from './Policy'
import { errorResponse, installFetchMock, jsonResponse, renderWithRouter, TEST_SESSION_USER } from '../test-helpers'

const PAGE = { page: 1, pageSize: 25, totalItems: 0, totalPages: 0 }
const INSTITUTIONS = [{ id: 'inst_a', name: 'Acme Bank' }]
const POLICY = [
  {
    id: 'pol_1',
    region: 'NG',
    name: 'Settlement limits',
    status: 'ACTIVE',
    currentVersion: 3,
    updatedAt: '2026-11-15T00:00:00Z',
    limits: [{ scope: 'institution', currency: 'NGN', maxAmountMinor: 50000000, minAmountMinor: 1000 }],
  },
]
const RISK_LIMITS = [{ institutionId: 'inst_a', currency: 'NGN', maxExposure: 50000000, updatedAt: '2026-11-15T00:00:00Z' }]
const CREATED = {
  changeRequestId: 'cr_2',
  kind: 'policy',
  targetType: 'policy',
  targetId: 'pol_1',
  proposedChange: { maxAmountMinor: 75000000, currency: 'NGN' },
  reason: 'raise the cap',
  status: 'PENDING',
  createdAt: '2026-12-04T20:12:00Z',
}

describe('Policies & risk limits (Wave 2)', () => {
  let fetchMock: ReturnType<typeof vi.fn>
  beforeEach(() => { fetchMock = installFetchMock() })
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

  function mockPolicy() {
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/api/v1/admin/change-requests') && init?.method === 'POST') return Promise.resolve(jsonResponse({ data: CREATED }))
      if (url.includes('/api/v1/admin/change-requests')) return Promise.resolve(jsonResponse({ data: [], page: PAGE }))
      if (url.includes('/api/v1/admin/institutions')) return Promise.resolve(jsonResponse({ data: INSTITUTIONS }))
      if (url.includes('/api/v1/admin/policy')) {
        if (!url.includes('region=NG')) return Promise.resolve(errorResponse('validation', 'region query parameter is required', 400))
        return Promise.resolve(jsonResponse({ data: POLICY }))
      }
      if (url.includes('/api/v1/admin/risk/limits')) {
        if (!url.includes('institutionId=inst_a')) return Promise.resolve(errorResponse('validation', 'institutionId required', 400))
        return Promise.resolve(jsonResponse({ data: RISK_LIMITS }))
      }
      return Promise.resolve(jsonResponse({ data: [] }))
    })
  }

  it('loads policies by region and risk limits by institution name', async () => {
    mockPolicy()
    renderWithRouter(<Policy />, '/policy', { ...TEST_SESSION_USER, institutionId: 'inst_a' })
    await waitFor(() => expect(screen.getAllByText('Settlement limits').length).toBeGreaterThan(0))
    expect(screen.getByText('v3')).toBeInTheDocument()
    await waitFor(() => expect(screen.getAllByText('NGN 500,000.00').length).toBeGreaterThan(0))
    expect(screen.getAllByText('Acme Bank').length).toBeGreaterThan(0)
    // The session institution is preselected, and the picker says so.
    expect(screen.getByText(/Your institution, preselected from your session/)).toBeInTheDocument()
  })

  it('one failing section does not hang the page', async () => {
    mockPolicy()
    const base = fetchMock.getMockImplementation()! as (url: string, init?: RequestInit) => Promise<Response>
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/api/v1/admin/risk/limits')) return Promise.resolve(errorResponse('unavailable', 'risk down', 503))
      return base(url, init)
    })
    renderWithRouter(<Policy />, '/policy', { ...TEST_SESSION_USER, institutionId: 'inst_a' })
    await waitFor(() => expect(screen.getAllByText('Settlement limits').length).toBeGreaterThan(0))
    await waitFor(() => expect(screen.getAllByText(/Retry/).length).toBeGreaterThan(0))
  })

  it('files a structured policy change in major units with a checker diff, never a live edit', async () => {
    mockPolicy()
    const user = userEvent.setup()
    renderWithRouter(<Policy />, '/policy', { ...TEST_SESSION_USER, institutionId: 'inst_a' })
    await waitFor(() => expect(screen.getAllByText('Settlement limits').length).toBeGreaterThan(0))
    await user.click(screen.getByRole('button', { name: 'File a policy or limit change' }))
    expect(screen.getByText('1. Details')).toBeInTheDocument()
    // No prefills: pick the policy, status and scope explicitly.
    await user.click(screen.getAllByLabelText('Policy').at(-1)!)
    await user.click(await screen.findByRole('option', { name: 'Settlement limits' }))
    await user.click(screen.getByLabelText('Policy status'))
    await user.click(await screen.findByRole('option', { name: 'Active' }))
    await user.click(screen.getByLabelText('Applies to'))
    await user.click(await screen.findByRole('option', { name: 'One institution' }))
    await user.clear(screen.getByLabelText('Currency'))
    await user.click(screen.getByLabelText('Currency'))
    await user.paste('NGN')
    await user.clear(screen.getByLabelText('Highest amount'))
    await user.click(screen.getByLabelText('Highest amount'))
    await user.paste('750000.00')
    await user.click(screen.getByLabelText('Reason'))
    await user.paste('raise the cap for Acme Bank')
    await user.click(screen.getByText('Review what will change'))
    await waitFor(() => expect(screen.getByText('Checker review — exactly what will change')).toBeInTheDocument())
    expect(screen.getByText('2. Review')).toBeInTheDocument()
    expect(screen.getByText('NGN 750,000.00')).toBeInTheDocument()
    await user.click(screen.getByText('Send for checker approval'))
    await waitFor(() => expect(screen.getByText(/Change filed \(cr_2\)/)).toBeInTheDocument())
    const post = fetchMock.mock.calls.find(([url, init]) => (url as string).includes('/change-requests') && init?.method === 'POST')
    const body = JSON.parse(String(post?.[1]?.body))
    expect(body.targetType).toBe('policy')
    expect(body.targetId).toBe('pol_1')
    expect(body.proposedChange.maxAmountMinor).toBe(75000000)
    const mutations = fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST' || init?.method === 'PUT')
    expect(mutations.some(([url]) => (url as string).includes('/api/v1/admin/risk/limits'))).toBe(false)
  })

  it('shows access denied per section instead of a stuck skeleton', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(errorResponse('insufficient role', 'Admin Console requires the admin role', 403)))
    renderWithRouter(<Policy />, '/policy', { ...TEST_SESSION_USER, institutionId: 'inst_a' })
    await waitFor(() => expect(screen.getAllByText('Access denied').length).toBeGreaterThan(0))
  })

  it('a policy call that never answers ends in error + Retry, not a stuck spinner', async () => {
    vi.useFakeTimers()
    try {
      fetchMock.mockImplementation((url: string) => {
        if (url.includes('/api/v1/admin/policy')) return new Promise(() => {})
        if (url.includes('/api/v1/admin/institutions')) return Promise.resolve(jsonResponse({ data: INSTITUTIONS }))
        if (url.includes('/api/v1/admin/risk/limits')) return Promise.resolve(jsonResponse({ data: RISK_LIMITS }))
        return Promise.resolve(jsonResponse({ data: [], page: PAGE }))
      })
      renderWithRouter(<Policy />, '/policy', { ...TEST_SESSION_USER, institutionId: 'inst_a' })
      await act(async () => { vi.advanceTimersByTime(10_001) })
      expect(screen.getAllByText(/took too long/i).length).toBeGreaterThan(0)
      expect(screen.getAllByText(/Retry/).length).toBeGreaterThan(0)
    } finally {
      vi.useRealTimers()
    }
  })

  it('zero policies/limits are unambiguous and expired changes sit under History', async () => {
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/api/v1/admin/change-requests')) return Promise.resolve(jsonResponse({ data: [{ changeRequestId: 'cr_old', kind: 'policy', targetId: 'pol_1', proposedChange: { proofOnly: true, durableStore: 'postgres' }, reason: 'restart proof', status: 'EXPIRED', createdAt: '2026-12-04T20:12:00Z' }], page: PAGE }))
      if (url.includes('/api/v1/admin/institutions')) return Promise.resolve(jsonResponse({ data: INSTITUTIONS }))
      if (url.includes('/api/v1/admin/policy')) return Promise.resolve(jsonResponse({ data: [] }))
      if (url.includes('/api/v1/admin/risk/limits')) return Promise.resolve(jsonResponse({ data: [] }))
      return Promise.resolve(jsonResponse({ data: [] }))
    })
    renderWithRouter(<Policy />, '/policy', { ...TEST_SESSION_USER, institutionId: 'inst_a' })
    await waitFor(() => expect(screen.getByText(/No policy is set for Nigeria/)).toBeInTheDocument())
    await waitFor(() => expect(screen.getByText(/No risk limit is set for Acme Bank/)).toBeInTheDocument())
    expect(screen.getByText('Policies in Nigeria')).toBeInTheDocument()
    expect(screen.getByLabelText('Region')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByText(/History — decided or expired/)).toBeInTheDocument())
    expect(screen.getByText('Nothing is waiting for a checker.')).toBeInTheDocument()
    expect(screen.queryByText(/proofOnly|durableStore/)).not.toBeInTheDocument()
    expect(screen.queryByText(/Last updated: never/)).not.toBeInTheDocument()
  })
})

describe('Policy count scope hints (summary fallback labelling)', () => {
  let fetchMock: ReturnType<typeof vi.fn>
  beforeEach(() => { fetchMock = installFetchMock() })
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

  function mock(withSummary: boolean) {
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/api/v1/admin/change-requests')) return Promise.resolve(jsonResponse({ data: [], page: PAGE }))
      if (url.includes('/api/v1/admin/institutions')) {
        return Promise.resolve(jsonResponse({
          data: INSTITUTIONS,
          page: PAGE,
          ...(withSummary ? { meta: { summary: { total: 12 } } } : {}),
        }))
      }
      if (url.includes('/api/v1/admin/policy')) {
        return Promise.resolve(jsonResponse({
          data: POLICY,
          page: PAGE,
          ...(withSummary ? { meta: { summary: { total: 9, byStatus: { active: 4 } } } } : {}),
        }))
      }
      if (url.includes('/api/v1/admin/risk/limits')) return Promise.resolve(jsonResponse({ data: RISK_LIMITS }))
      return Promise.resolve(jsonResponse({ data: [] }))
    })
  }

  it('without meta.summary the fallback counts are labelled on this page, never all pages', async () => {
    mock(false)
    renderWithRouter(<Policy />, '/policy', { ...TEST_SESSION_USER, institutionId: 'inst_a' })
    await waitFor(() => expect(screen.getAllByText('Settlement limits').length).toBeGreaterThan(0))
    expect(screen.getByText('Policies in Nigeria').parentElement?.textContent).toContain('On this page')
    expect(screen.getByText('Active policies in Nigeria').parentElement?.textContent).toContain('On this page')
    expect(screen.getByText('Institutions').parentElement?.textContent).toContain('Returned page only')
    expect(screen.queryByText(/all pages/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/Scope:/)).not.toBeInTheDocument()
    expect(screen.queryByText('All institutions')).not.toBeInTheDocument()
  })

  it('with meta.summary the full-set counts are labelled all pages', async () => {
    mock(true)
    renderWithRouter(<Policy />, '/policy', { ...TEST_SESSION_USER, institutionId: 'inst_a' })
    await waitFor(() => expect(screen.getByText('Policies in Nigeria').parentElement?.textContent).toContain('9'))
    expect(screen.getByText('Policies in Nigeria').parentElement?.textContent).toContain('All pages')
    expect(screen.getByText('Active policies in Nigeria').parentElement?.textContent).toContain('4')
    expect(screen.getByText('Active policies in Nigeria').parentElement?.textContent).toContain('All pages')
    expect(screen.getByText('Institutions').parentElement?.textContent).toContain('12')
    expect(screen.getByText('Institutions').parentElement?.textContent).toContain('All institutions')
  })
})

describe('policy names are never UUIDs', () => {
  it('a UUID policy name and snake_case limit scope render plainly', async () => {
    const fetchMock = installFetchMock()
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/api/v1/admin/change-requests')) return Promise.resolve(jsonResponse({ data: [], page: PAGE }))
      if (url.includes('/api/v1/admin/institutions')) return Promise.resolve(jsonResponse({ data: INSTITUTIONS }))
      if (url.includes('/api/v1/admin/policy')) return Promise.resolve(jsonResponse({ data: [{ id: 'x', region: 'NG', name: '123e4567-e89b-12d3-a456-426614174000', status: 'PENDING_REVIEW', currentVersion: 1, limits: [{ scope: 'per_transaction', currency: 'NGN', maxAmountMinor: 10000 }] }] }))
      return Promise.resolve(jsonResponse({ data: [] }))
    })
    renderWithRouter(<Policy />, '/policy', { ...TEST_SESSION_USER, institutionId: 'inst_a' })
    await waitFor(() => expect(screen.getByText('Policy name not recorded')).toBeInTheDocument())
    expect(screen.queryByText(/123e4567/)).not.toBeInTheDocument()
    expect(screen.getAllByText(/Per Transaction/).length).toBeGreaterThan(0)
    expect(screen.getAllByText('Pending Review').length).toBeGreaterThan(0)
    vi.unstubAllGlobals()
  })
})
