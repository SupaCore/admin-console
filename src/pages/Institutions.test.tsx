import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { configure, screen, waitFor } from '@testing-library/react'

// Slow shared-CPU runner: the default 1s waitFor flakes on first paint
// (vitest.config already gives interaction tests a 15s testTimeout).
configure({ asyncUtilTimeout: 10000 })
import userEvent from '@testing-library/user-event'
import Institutions from './Institutions'
import {
  errorResponse,
  installFetchMock,
  jsonResponse,
  renderWithRouter,
} from '../test-helpers'

const INSTITUTIONS = [
  { id: 'inst_a', name: 'Bank A', status: 'active', kybStatus: 'approved', kybExpiresAt: '2099-01-01T00:00:00Z' },
  { id: 'inst_b', name: 'Bank B', status: 'active', kybStatus: 'approved', kybExpiresAt: '2026-01-01T00:00:00Z' },
]

const ONBOARDING = [
  { onboardingId: 'ob_1', institutionId: 'inst_a', status: 'completed', stage: 'certified', createdAt: '2026-11-01T00:00:00Z', updatedAt: '2026-11-20T00:00:00Z' },
]

const DETAIL_A = {
  id: 'inst_a',
  name: 'Bank A',
  status: 'active',
  kybStatus: 'approved',
  kybExpiresAt: '2099-01-01T00:00:00Z',
  rails: ['circle'],
  corridors: ['NG-USD'],
  contact: 'ops@banka.example',
  onboardingStatus: 'completed',
  certificationStatus: 'certified',
}

const DETAIL_B = {
  id: 'inst_b',
  name: 'Bank B',
  status: 'active',
  kybStatus: 'approved',
  kybExpiresAt: '2026-01-01T00:00:00Z',
  rails: ['circle'],
  corridors: ['NG-USD'],
  contact: 'ops@bankb.example',
  onboardingStatus: 'completed',
  certificationStatus: 'certified',
}

describe('Institutions & onboarding (A16)', () => {
  let fetchMock: ReturnType<typeof vi.fn>

  beforeEach(() => {
    fetchMock = installFetchMock()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  function mockInstitutions() {
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/api/v1/institutions/inst_a/status') && init?.method === 'PATCH') {
        return Promise.resolve(jsonResponse({ data: { ...DETAIL_A, status: 'suspended' } }))
      }
      if (url.includes('/api/v1/admin/institutions/inst_a')) {
        return Promise.resolve(jsonResponse({ data: DETAIL_A }))
      }
      if (url.includes('/api/v1/admin/institutions/inst_b')) {
        return Promise.resolve(jsonResponse({ data: DETAIL_B }))
      }
      if (url.includes('/api/v1/admin/institutions')) {
        return Promise.resolve(jsonResponse({ data: INSTITUTIONS }))
      }
      if (url.includes('/api/v1/admin/onboarding')) {
        return Promise.resolve(jsonResponse({ data: ONBOARDING }))
      }
      return Promise.resolve(jsonResponse({ data: {} }))
    })
  }

  it('lists institutions via E72 with KYB status and expiry', async () => {
    mockInstitutions()
    renderWithRouter(<Institutions />, '/institutions')
    await waitFor(() => expect(screen.getAllByText('Bank A').length).toBeGreaterThan(0))
    expect(screen.getAllByText('Bank B').length).toBeGreaterThan(0)
    const calls = fetchMock.mock.calls.map(([url]) => url as string)
    expect(calls.some((url) => url.includes('/api/v1/admin/institutions'))).toBe(true)
    expect(calls.some((url) => url.includes('/api/v1/admin/onboarding'))).toBe(true)
  })

  it('an onboarding (E77) failure still renders the institutions list with onboarding unavailable', async () => {
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/api/v1/admin/institutions')) {
        return Promise.resolve(jsonResponse({ data: INSTITUTIONS }))
      }
      if (url.includes('/api/v1/admin/onboarding')) {
        return Promise.resolve(errorResponse('INTERNAL_ERROR', 'get certification', 500))
      }
      return Promise.resolve(jsonResponse({ data: {} }))
    })
    renderWithRouter(<Institutions />, '/institutions')
    await waitFor(() => expect(screen.getAllByText('Bank A').length).toBeGreaterThan(0))
    expect(screen.getAllByText('Bank B').length).toBeGreaterThan(0)
    expect(screen.getByText(/Onboarding unavailable/)).toBeInTheDocument()
    expect(screen.queryByText(/No onboarding records returned/)).not.toBeInTheDocument()
  })

  it('an institution with expired KYB shows as expired with the expiry date', async () => {
    mockInstitutions()
    const user = userEvent.setup()
    renderWithRouter(<Institutions />, '/institutions')
    await waitFor(() => expect(screen.getAllByText('Bank B').length).toBeGreaterThan(0))
    // List row already flags the expired KYB.
    expect(screen.getAllByText(/\(expired\)/)).toHaveLength(1)
    const buttons = screen.getAllByText('View detail')
    await user.click(buttons[1])
    await waitFor(() => expect(screen.getByText(/expired-KYB institution must not appear as active/)).toBeInTheDocument())
  })

  it('detail shows enabled rails/corridors and onboarding state via E76', async () => {
    mockInstitutions()
    const user = userEvent.setup()
    renderWithRouter(<Institutions />, '/institutions')
    await waitFor(() => expect(screen.getAllByText('Bank A').length).toBeGreaterThan(0))
    await user.click(screen.getAllByText('View detail')[0])
    await waitFor(() => expect(screen.getByText('ops@banka.example')).toBeInTheDocument())
    expect(screen.getByText('circle')).toBeInTheDocument()
    expect(screen.getByText('NG-USD')).toBeInTheDocument()
    // Wave 1: onboarding queue shows status by institution name; the
    // detail card carries the certification state.
    expect(screen.getByText('certified')).toBeInTheDocument()
  })

  it('a status change posts E75 with a reason and an idempotency key', async () => {
    mockInstitutions()
    const user = userEvent.setup()
    renderWithRouter(<Institutions />, '/institutions')
    await waitFor(() => expect(screen.getAllByText('Bank A').length).toBeGreaterThan(0))
    await user.click(screen.getAllByText('View detail')[0])
    await waitFor(() => expect(screen.getByText('ops@banka.example')).toBeInTheDocument())

    // Select "suspended" as the new status.
    await user.click(screen.getByLabelText('New institution status'))
    await user.click(screen.getByText('suspended'))
    await user.click(screen.getByLabelText('Status change reason'))
    await user.paste('KYB documents under review')
    await user.click(screen.getByText('Apply status change'))

    await waitFor(() => expect(screen.getByText(/is now suspended/)).toBeInTheDocument())
    const patchCall = fetchMock.mock.calls.find(
      ([url, init]) =>
        (url as string).includes('/api/v1/institutions/inst_a/status') && init?.method === 'PATCH',
    )
    expect(patchCall).toBeDefined()
    const [, init] = patchCall as [string, RequestInit]
    expect(new Headers(init.headers).get('Idempotency-Key')).toBeTruthy()
    expect(JSON.parse(init.body as string)).toEqual({ status: 'suspended', reason: 'KYB documents under review' })
  })

  it('shows the 403 state', async () => {
    fetchMock.mockImplementation(() =>
      Promise.resolve(errorResponse('insufficient role', 'Admin Console requires the admin role', 403)),
    )
    renderWithRouter(<Institutions />, '/institutions')
    await waitFor(() => expect(screen.getByText('Access denied')).toBeInTheDocument())
  })
})
