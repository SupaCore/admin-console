import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { configure, screen, waitFor } from '@testing-library/react'
configure({ asyncUtilTimeout: 10000 })
import userEvent from '@testing-library/user-event'
import Pricing from './Pricing'
import { errorResponse, installFetchMock, jsonResponse, renderWithRouter, TEST_SESSION_USER } from '../test-helpers'

const PAGE = { page: 1, pageSize: 25, totalItems: 0, totalPages: 0 }
const FX = [
  { pair: 'NGN/USD', fromCurrency: 'NGN', toCurrency: 'USD', rate: '0.00065', source: 'sandbox-feed', quotedAt: '2026-12-04T20:00:00Z', expiresAt: '2099-01-01T00:00:00Z' },
  { pair: 'NGN/EUR', fromCurrency: 'NGN', toCurrency: 'EUR', rate: '0.00060', source: 'sandbox-feed', quotedAt: '2026-12-04T19:00:00Z', expiresAt: '2026-12-04T19:05:00Z' },
]
const INSTITUTIONS = [{ id: 'inst_a', name: 'Acme Bank' }]
const FEES = [{ id: 'fee_1', institutionId: 'inst_a', feeType: 'settlement', rateBps: 10, minFee: 100, capFee: 50000, currency: 'NGN' }]
const ROUTING_VIEW = { region: 'NG', routes: [{ ruleId: 'rt_1', name: 'NG-USD primary', corridor: 'NG-USD', rail: 'circle', priority: 1, condition: 'Always', action: 'Use circle' }] }
const CREATED = { changeRequestId: 'cr_1', kind: 'fee', targetType: 'fee-schedule', targetId: 'fee_1', currentValue: { rateBps: 10 }, proposedChange: { rateBps: 25, currency: 'NGN' }, reason: 'align', status: 'PENDING', createdAt: '2026-12-04T20:10:00Z' }

describe('Fees, exchange rates & routing (Wave 2)', () => {
  let fetchMock: ReturnType<typeof vi.fn>
  beforeEach(() => { fetchMock = installFetchMock() })
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

  function mockPricing() {
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/api/v1/admin/change-requests') && init?.method === 'POST') return Promise.resolve(jsonResponse({ data: CREATED }))
      if (url.includes('/api/v1/admin/change-requests')) return Promise.resolve(jsonResponse({ data: [], page: PAGE }))
      if (url.includes('/api/v1/admin/pricing/fx')) return Promise.resolve(jsonResponse({ data: FX }))
      if (url.includes('/api/v1/admin/institutions')) return Promise.resolve(jsonResponse({ data: INSTITUTIONS }))
      if (url.includes('/api/v1/admin/fees/schedules')) {
        if (!url.includes('institutionId=inst_a')) return Promise.resolve(errorResponse('validation', 'institutionId required', 400))
        return Promise.resolve(jsonResponse({ data: FEES }))
      }
      if (url.includes('/api/v1/admin/pricing/routing')) return Promise.resolve(jsonResponse({ data: ROUTING_VIEW }))
      return Promise.resolve(jsonResponse({ data: [] }))
    })
  }

  it('loads each section, fees by institution, routing from the view object', async () => {
    mockPricing()
    renderWithRouter(<Pricing />, '/pricing', { ...TEST_SESSION_USER, institutionId: 'inst_a' })
    await waitFor(() => expect(screen.getByText('NGN/USD')).toBeInTheDocument())
    await waitFor(() => expect(screen.getByText('settlement')).toBeInTheDocument())
    expect(screen.getByText('0.1%')).toBeInTheDocument()
    expect(screen.getByText('NGN 1.00')).toBeInTheDocument()
    expect(screen.getByText('NG-USD primary')).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByText(/Last updated: never/)).not.toBeInTheDocument())
    expect(screen.getByText('expired — stale rate, do not use')).toBeInTheDocument()
    // The session institution was preselected — the picker
    // says so instead of looking like a choice already made.
    expect(
      screen.getByText('Your institution, preselected from your session — choose another if needed.'),
    ).toBeInTheDocument()
  })

  it('export disables when search leaves zero fee/route rows, enables again when cleared', async () => {
    mockPricing()
    const user = userEvent.setup()
    renderWithRouter(<Pricing />, '/pricing', { ...TEST_SESSION_USER, institutionId: 'inst_a' })
    await waitFor(() => expect(screen.getByText('settlement')).toBeInTheDocument())
    expect(screen.getByRole('button', { name: 'Export CSV' })).not.toBeDisabled()
    await user.type(screen.getByLabelText('Search fees and routes'), 'zzz-no-match')
    await waitFor(() => expect(screen.getByText('0 rows shown')).toBeInTheDocument())
    expect(screen.getByRole('button', { name: 'Export CSV' })).toBeDisabled()
    await user.clear(screen.getByLabelText('Search fees and routes'))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Export CSV' })).not.toBeDisabled())
  })

  it('one failing section does not hang the page', async () => {
    mockPricing()
    const base = fetchMock.getMockImplementation()! as (url: string, init?: RequestInit) => Promise<Response>
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/api/v1/admin/pricing/routing')) return Promise.resolve(errorResponse('unavailable', 'routing down', 503))
      return base(url, init)
    })
    renderWithRouter(<Pricing />, '/pricing', { ...TEST_SESSION_USER, institutionId: 'inst_a' })
    await waitFor(() => expect(screen.getByText('NGN/USD')).toBeInTheDocument())
    await waitFor(() => expect(screen.getByText('settlement')).toBeInTheDocument())
    await waitFor(() => expect(screen.getAllByText(/Retry/).length).toBeGreaterThan(0))
    // Settled failure is honestly Unavailable — only after loading ends.
    await waitFor(() => expect(screen.getByText('Routing rules').parentElement?.textContent).toContain('Unavailable'))
  })

  it('files a structured fee change in major units with a checker diff, never a live edit', async () => {
    mockPricing()
    const user = userEvent.setup()
    renderWithRouter(<Pricing />, '/pricing', { ...TEST_SESSION_USER, institutionId: 'inst_a' })
    await waitFor(() => expect(screen.getByText('settlement')).toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: 'Create fee or routing rule' }))
    // No prefills: pick the fee schedule and fee type explicitly
    // (picking the schedule loads its live values into the form).
    await user.click(screen.getByLabelText('Fee schedule'))
    await user.click(await screen.findByRole('option', { name: /settlement · NGN/ }))
    await user.click(screen.getByLabelText('Fee type'))
    await user.click(await screen.findByRole('option', { name: 'Settlement' }))
    await user.clear(screen.getByLabelText('Fee rate percent'))
    await user.click(screen.getByLabelText('Fee rate percent'))
    await user.paste('0.25')
    await user.clear(screen.getByLabelText('Currency'))
    await user.click(screen.getByLabelText('Currency'))
    await user.paste('NGN')
    await user.clear(screen.getByLabelText('Lowest fee'))
    await user.click(screen.getByLabelText('Lowest fee'))
    await user.paste('10.50')
    await user.click(screen.getByLabelText('Reason'))
    await user.paste('align with corridor pricing')
    await user.click(screen.getByText('Review what will change'))
    await waitFor(() => expect(screen.getByText('Checker review — exactly what will change')).toBeInTheDocument())
    expect(screen.getByText('0.25%')).toBeInTheDocument()
    expect(screen.getByText('NGN 10.50')).toBeInTheDocument()
    await user.click(screen.getByText('Send for checker approval'))
    await waitFor(() => expect(screen.getByText(/Change filed \(cr_1\)/)).toBeInTheDocument())
    const post = fetchMock.mock.calls.find(([url, init]) => (url as string).includes('/change-requests') && init?.method === 'POST')
    const body = JSON.parse(String(post?.[1]?.body))
    expect(body.targetType).toBe('fee-schedule')
    expect(body.proposedChange.rateBps).toBe(25)
    expect(body.proposedChange.minFee).toBe(1050)
    const mutations = fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST' || init?.method === 'PUT')
    expect(mutations.some(([url]) => (url as string).includes('/api/v1/admin/fees/schedules'))).toBe(false)
    expect(mutations.some(([url]) => (url as string).includes('/api/v1/admin/risk/limits'))).toBe(false)
  })

  it('no transient Unavailable or 0 while sections load; counts land settled, descriptive text out', async () => {
    const releases: Array<() => void> = []
    const deferred = (body: unknown) =>
      new Promise((resolve) => { releases.push(() => resolve(jsonResponse(body))) })
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/api/v1/admin/change-requests')) return Promise.resolve(jsonResponse({ data: [], page: PAGE }))
      if (url.includes('/api/v1/admin/institutions')) return deferred({ data: INSTITUTIONS })
      if (url.includes('/api/v1/admin/pricing/fx')) return deferred({ data: FX })
      if (url.includes('/api/v1/admin/fees/schedules')) return deferred({ data: FEES })
      if (url.includes('/api/v1/admin/pricing/routing')) return deferred({ data: ROUTING_VIEW })
      return Promise.resolve(jsonResponse({ data: [] }))
    })
    renderWithRouter(<Pricing />, '/pricing', { ...TEST_SESSION_USER, institutionId: 'inst_a' })
    // Mid-load: skeleton metrics, no Unavailable, no 0-rows claim,
    // no scope/descriptive paragraph.
    expect(screen.queryByText('Unavailable')).not.toBeInTheDocument()
    expect(screen.queryByText(/0 rows shown/)).not.toBeInTheDocument()
    expect(screen.queryByText(/platform-wide/)).not.toBeInTheDocument()
    expect(screen.queryByText(/Fees below are/)).not.toBeInTheDocument()
    expect(screen.getAllByText('Exchange rates')[0].parentElement?.querySelector('.skeleton-block')).not.toBeNull()
    // Settle everything (fees fetch starts once the institution lands).
    for (let i = 0; i < 6 && releases.length > 0; i += 1) {
      releases.splice(0).forEach((release) => release())
      await waitFor(() => expect(screen.queryByText('Unavailable')).not.toBeInTheDocument())
    }
    await waitFor(() => expect(screen.getByText('NGN/USD')).toBeInTheDocument())
    await waitFor(() => expect(screen.getByText('settlement')).toBeInTheDocument())
    expect(screen.getAllByText('Exchange rates')[0].parentElement?.textContent).toContain('2')
    expect(screen.getByText('Fee schedules').parentElement?.textContent).toContain('1')
    expect(screen.queryByText('Unavailable')).not.toBeInTheDocument()
  })

  it('shows access denied per section instead of a stuck skeleton', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(errorResponse('insufficient role', 'Admin Console requires the admin role', 403)))
    renderWithRouter(<Pricing />, '/pricing', { ...TEST_SESSION_USER, institutionId: 'inst_a' })
    await waitFor(() => expect(screen.getAllByText('Access denied').length).toBeGreaterThan(0))
  })
})

describe('Pricing zero vs unavailable', () => {
  let fetchMock: ReturnType<typeof vi.fn>
  beforeEach(() => { fetchMock = installFetchMock() })
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })
  it('real zeros say none configured, selector stays visible, no filler metric', async () => {
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/api/v1/admin/institutions')) return Promise.resolve(jsonResponse({ data: INSTITUTIONS }))
      if (url.includes('/api/v1/admin/change-requests')) return Promise.resolve(jsonResponse({ data: [], page: PAGE }))
      return Promise.resolve(jsonResponse({ data: [] }))
    })
    renderWithRouter(<Pricing />, '/pricing', { ...TEST_SESSION_USER, institutionId: 'inst_a' })
    await waitFor(() => expect(screen.getByText(/No exchange rates yet/)).toBeInTheDocument())
    await waitFor(() => expect(screen.getByText(/No fee schedules yet for Acme Bank/)).toBeInTheDocument())
    expect(screen.getByText(/No routing rules yet/)).toBeInTheDocument()
    expect(screen.getByLabelText('Institution')).toBeInTheDocument()
    expect(screen.queryByText('Institutions')).not.toBeInTheDocument()
    expect(screen.queryByText('Nothing shown to chart')).not.toBeInTheDocument()
    // Zero exportable rows: Export CSV is disabled AND styled
    // as disabled (dashed/faded via the bar wrapper), with the
    // reason on the wrapper — never an enabled-looking button
    // that downloads an empty file.
    const exportButton = screen.getByRole('button', { name: 'Export CSV' })
    expect(exportButton).toBeDisabled()
    expect(screen.getByText('0 rows shown')).toBeInTheDocument()
    const bar = exportButton.closest('div[title]') as HTMLElement
    expect(bar.getAttribute('title')).toMatch(/Nothing to export/)
    expect(bar.className).toContain('[&_button:disabled]:border-dashed')
    expect(bar.className).toContain('[&_button:disabled]:opacity-60!')
  })
})
