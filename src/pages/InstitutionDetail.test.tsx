import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { configure, screen, waitFor } from '@testing-library/react'
configure({ asyncUtilTimeout: 10000 })
import userEvent from '@testing-library/user-event'
import InstitutionDetail, { currencyDisplayLabel, plainInstitutionText } from './InstitutionDetail'
import { installFetchMock, jsonResponse, renderAt } from '../test-helpers'

const DETAIL = {
  institution: { id: 'inst_a', name: 'Bank A', legalName: 'Bank A Ltd', jurisdiction: 'NG', status: 'ACTIVE', institutionType: 'bank', contactName: 'Adaeze Okafor', contactEmail: 'ops@banka.example', registrationNumber: 'RC123456', createdAt: '2026-11-01T00:00:00Z' },
  trust: null,
  onboarding: [{ id: 'ob_1', institutionId: 'inst_a', status: 'IN_REVIEW', createdAt: '2026-11-01T00:00:00Z', updatedAt: '2026-11-20T00:00:00Z' }],
  kybStatus: 'APPROVED',
  kybExpiresAt: '2099-01-01T00:00:00Z',
  kybExpired: false,
  rails: null,
  corridors: null,
}

describe('Institution detail page (Wave B)', () => {
  let fetchMock: ReturnType<typeof vi.fn>
  beforeEach(() => { fetchMock = installFetchMock() })
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

  function mockAll() {
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/api/v1/admin/institutions/inst_a/status') && init?.method === 'PATCH') {
        return Promise.resolve(jsonResponse({ data: { approvalId: 'ap_9', action: 'institution.suspend', targetType: 'institution', targetId: 'inst_a', makerId: 'user-1', status: 'PENDING', reason: 'review', createdAt: '2026-12-14T00:00:00Z', expiresAt: '2026-12-15T00:00:00Z', requiredSignoffs: 1, decisions: [] } }, 202))
      }
      if (url.includes('/api/v1/admin/institutions/inst_a')) return Promise.resolve(jsonResponse({ data: DETAIL }))
      if (url.includes('/api/v1/admin/settlements')) return Promise.resolve(jsonResponse({ data: [{ id: 'st_1', institutionId: 'inst_a', rail: 'circle', corridor: 'NG-USD', amountMinor: 1050, currency: 'USD', status: 'completed', createdAt: '2026-12-01T00:00:00Z' }], page: { page: 1, pageSize: 50, totalItems: 1, totalPages: 1 } }))
      if (url.includes('/api/v1/admin/ledger/accounts')) return Promise.resolve(jsonResponse({ data: [{ accountId: 'acct_1', institutionId: 'inst_a', currency: 'USD', type: 'settlement', availableMinor: 50000, status: 'active' }], page: { page: 1, pageSize: 50, totalItems: 1, totalPages: 1 } }))
      if (url.includes('/api/v1/admin/treasury')) return Promise.resolve(jsonResponse({ data: { institutionId: 'inst_a', positions: [{ accountId: 'acct_1', currency: 'USD', availableMinor: 50000, reservedMinor: 10000, creditLineMinor: 100000 }], movements: [{ movementId: 'mv_1', type: 'funding', amountMinor: 2500, currency: 'USD', status: 'completed', createdAt: '2026-12-02T00:00:00Z' }], creditLines: [] } }))
      return Promise.resolve(jsonResponse({ data: {} }))
    })
  }

  it('renders info from the nested BFF detail shape', async () => {
    mockAll()
    renderAt(<InstitutionDetail />, '/institutions/:id', '/institutions/inst_a')
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Bank A' })).toBeInTheDocument())
    expect(screen.getByText('Bank A Ltd')).toBeInTheDocument()
    expect(screen.getByText('Nigeria (NG)')).toBeInTheDocument()
    expect(screen.getByText('Adaeze Okafor')).toBeInTheDocument()
    expect(screen.getByText('ops@banka.example')).toBeInTheDocument()
    expect(screen.getByText('RC123456')).toBeInTheDocument()
    // Rails/corridors derived from settlements when detail arrays are empty.
    await waitFor(() => expect(screen.getByText(/Circle \(from settlements\)/)).toBeInTheDocument())
    expect(screen.getByText(/NG-USD \(from settlements\)/)).toBeInTheDocument()
    // Save is visibly disabled until a status is chosen.
    const save = screen.getByRole('button', { name: 'Save' })
    expect(save).toBeDisabled()
    expect(save.className).not.toMatch(/opacity-50/)
  })

  it('settlements, transactions and reserves sections show real rows', async () => {
    mockAll()
    const user = userEvent.setup()
    renderAt(<InstitutionDetail />, '/institutions/:id', '/institutions/inst_a')
    await screen.findByRole('heading', { name: 'Bank A' })
    await user.click(screen.getByRole('tab', { name: /Settlements/ }))
    await waitFor(() => expect(screen.getByText('NG-USD')).toBeInTheDocument())
    expect(screen.getByText('Circle')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'st_1' })).toHaveAttribute('href', '/settlements/st_1')
    expect(screen.queryByText('Settlement')).not.toBeInTheDocument()
    expect(screen.getByText(/10\.50/)).toBeInTheDocument()
    await user.click(screen.getByRole('tab', { name: /Transactions/ }))
    await waitFor(() => expect(screen.getByText('Funding')).toBeInTheDocument())
    expect(screen.getByText(/Totals:/)).toBeInTheDocument()
    expect(screen.getAllByText(/500\.00/).length).toBeGreaterThan(0)
    expect(screen.getByText('Settlement · US dollar (USD)')).toBeInTheDocument()
    await user.click(screen.getByRole('tab', { name: /Reserves/ }))
    await waitFor(() => expect(screen.getByText(/100\.00/)).toBeInTheDocument())
  })

  it('update save goes through the BFF session route and files for approval', async () => {
    mockAll()
    const user = userEvent.setup()
    renderAt(<InstitutionDetail />, '/institutions/:id', '/institutions/inst_a')
    await screen.findByRole('heading', { name: 'Bank A' })
    await user.click(screen.getByLabelText('New institution status'))
    await user.click(await screen.findByRole('option', { name: 'Suspended' }))
    await user.type(screen.getByLabelText('Status change reason'), 'KYB documents under review')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(screen.getByText(/Filed for approval/)).toBeInTheDocument())
    const calls = fetchMock.mock.calls.map(([url, init]) => [url as string, init as RequestInit] as [string, RequestInit])
    const patch = calls.find(([url, init]) => url.includes('/status') && init?.method === 'PATCH')
    expect(patch).toBeDefined()
    expect(patch![0]).toContain('/api/v1/admin/institutions/inst_a/status')
    expect(calls.some(([url]) => url.includes('/api/v1/institutions/inst_a/status'))).toBe(false)
    expect(new Headers(patch![1].headers).get('Idempotency-Key')).toBeTruthy()
    expect(JSON.parse(patch![1].body as string)).toEqual({ status: 'suspended', reason: 'KYB documents under review' })
  })

  it('no movements with balances says so instead of a bare zero', async () => {
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/api/v1/admin/institutions/inst_a')) return Promise.resolve(jsonResponse({ data: DETAIL }))
      if (url.includes('/api/v1/admin/settlements')) return Promise.resolve(jsonResponse({ data: [], page: { page: 1, pageSize: 50, totalItems: 0, totalPages: 1 } }))
      if (url.includes('/api/v1/admin/ledger/accounts')) return Promise.resolve(jsonResponse({ data: [{ accountId: 'acct_1', institutionId: 'inst_a', currency: 'USD', type: 'settlement', availableMinor: 50000, status: 'active' }, { accountId: 'acct_2', institutionId: 'inst_a', currency: 'USD', type: 'reserve', availableMinor: 25000, status: 'active' }], page: { page: 1, pageSize: 50, totalItems: 2, totalPages: 1 } }))
      if (url.includes('/api/v1/admin/treasury')) return Promise.resolve(jsonResponse({ data: { institutionId: 'inst_a', positions: [], movements: [], creditLines: [] } }))
      return Promise.resolve(jsonResponse({ data: {} }))
    })
    const user = userEvent.setup()
    renderAt(<InstitutionDetail />, '/institutions/:id', '/institutions/inst_a')
    await screen.findByRole('heading', { name: 'Bank A' })
    await user.click(screen.getByRole('tab', { name: /Transactions/ }))
    await waitFor(() => expect(screen.getByText('No movements yet — balances above.')).toBeInTheDocument())
    // Per-currency total sums both USD accounts: 500.00 + 250.00.
    expect(screen.getByText(/750\.00/)).toBeInTheDocument()
    expect(screen.getByText('Reserve · US dollar (USD)')).toBeInTheDocument()
  })
})

describe('Institution detail plain labels (re-walk fix)', () => {
  it('uuid names and raw tokens never show as names', () => {
    expect(plainInstitutionText('12345678-1234-4234-8234-123456789abc')).toContain('Name not reported')
    expect(plainInstitutionText('rail_report')).toBe('Rail report')
    expect(currencyDisplayLabel('NGN')).toBe('Nigerian naira (NGN)')
  })
})

