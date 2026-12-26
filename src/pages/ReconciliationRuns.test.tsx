import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { configure, screen, waitFor } from '@testing-library/react'
configure({ asyncUtilTimeout: 10000 })
import userEvent from '@testing-library/user-event'
import { installFetchMock, jsonResponse, renderWithRouter } from '../test-helpers'

import ReconciliationRuns, { currencyDisplayLabel } from './ReconciliationRuns'
const SESSION_INST = '11111111-1111-4111-8111-111111111111'
const RUN = { id: 'run_1', runId: 'run_1', institutionId: SESSION_INST, type: 'rail-report', ledgerBalance: 10000, externalBalance: 10000, variance: 0, status: 'matched', startedAt: '2026-12-14T00:00:00Z' }
describe('Reconciliation runs (Wave 3 hung-page fix)', () => {
  let fetchMock: ReturnType<typeof vi.fn>
  beforeEach(() => { fetchMock = installFetchMock() })
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })
  function mockAll() {
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/api/v1/admin/reconciliation/rail-report/fetch') && init?.method === 'POST') return Promise.resolve(jsonResponse({ data: { rail: 'stellar', items: [] } }))
      if (url.includes('/reconciliation/breaks')) return Promise.resolve(jsonResponse({ data: [{ breakId: 'brk_1', currency: 'NGN', status: 'resolved' }], page: { page: 1, pageSize: 25, totalItems: 1, totalPages: 1 } }))
      if (url.includes('/admin/institutions')) return Promise.resolve(jsonResponse({ data: [{ id: SESSION_INST, name: 'Acme Bank' }] }))
      if (url.includes('/reconciliation/runs')) return Promise.resolve(jsonResponse({ data: [RUN], page: { page: 1, pageSize: 25, totalItems: 1, totalPages: 1 } }))
      return Promise.resolve(jsonResponse({ data: {} }))
    })
  }
  it('lists runs name-first with cards from the shown runs and currency balances', async () => {
    mockAll(); renderWithRouter(<ReconciliationRuns />, '/reconciliation/runs')
    await waitFor(() => expect(screen.getAllByText(/Acme Bank/).length).toBeGreaterThanOrEqual(1))
    expect(screen.getAllByText('Acme Bank').length).toBeGreaterThan(0)
    // Session institution preselected (no URL param) and labelled.
    expect(screen.getByLabelText('Institution filter')).toHaveTextContent('Acme Bank (your institution)')
    expect(screen.queryByText(/your session institution, which is why/)).not.toBeInTheDocument()
    expect(screen.queryByText(/all pages, current filters/)).not.toBeInTheDocument()
    expect(screen.getByText('Matched runs').parentElement?.textContent).toContain('1')
    expect(screen.getByText('None — matched')).toBeInTheDocument()
    await waitFor(() => expect(screen.getAllByText('NGN 10,000.00').length).toBe(2))
    expect(screen.queryByText('Start a reconciliation run')).not.toBeInTheDocument()
  })
  it('cards computed from same dataset as chart/table: 3 matched, 1 variance', async () => {
    const runs = [
      { ...RUN, id: 'run_1', runId: 'run_1' },
      { ...RUN, id: 'run_2', runId: 'run_2' },
      { ...RUN, id: 'run_3', runId: 'run_3' },
      { ...RUN, id: 'run_4', runId: 'run_4', ledgerBalance: 10200, externalBalance: 10199, variance: 1, status: 'variance' },
    ]
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/reconciliation/breaks')) return Promise.resolve(jsonResponse({ data: [{ breakId: 'brk_1', currency: 'NGN', status: 'resolved' }], page: { page: 1, pageSize: 25, totalItems: 1, totalPages: 1 } }))
      if (url.includes('/admin/institutions')) return Promise.resolve(jsonResponse({ data: [{ id: SESSION_INST, name: 'Acme Bank' }] }))
      if (url.includes('/reconciliation/runs')) return Promise.resolve(jsonResponse({ data: runs, page: { page: 1, pageSize: 25, totalItems: 4, totalPages: 1 } }))
      return Promise.resolve(jsonResponse({ data: {} }))
    })
    renderWithRouter(<ReconciliationRuns />, '/reconciliation/runs')
    await waitFor(() => expect(screen.getByText('NGN 10,200.00')).toBeInTheDocument())
    expect(screen.getByText('NGN 10,199.00')).toBeInTheDocument()
    expect(screen.getByText('NGN 1.00')).toBeInTheDocument()
    expect(screen.getByText('Runs shown').parentElement?.textContent).toContain('4')
    expect(screen.getByText('Matched runs').parentElement?.textContent).toContain('3')
    // Card, donut legend and row badge now share the one synonym label.
    expect(screen.getAllByText('Runs with differences').length).toBeGreaterThanOrEqual(2)
    expect(screen.getAllByText('Runs with differences')[0].parentElement?.textContent).toContain('1')
    expect(screen.getByText('Open differences').parentElement?.textContent).toContain('1')
    // The cross-institution network summary is a different dataset and is not read.
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('/reconciliation/network/summary'))).toBe(false)
  })
  it('differences card derives from the shown variance rows, ignoring a disagreeing summary; Other runs is not a card', async () => {
    const runs = [
      { ...RUN, id: 'run_1', runId: 'run_1' },
      // Status says matched but the row carries a difference: it is a variance row.
      { ...RUN, id: 'run_2', runId: 'run_2', ledgerBalance: 10200, externalBalance: 10199, variance: 1, status: 'matched' },
      { ...RUN, id: 'run_3', runId: 'run_3', status: 'pending', variance: undefined },
    ]
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/reconciliation/breaks')) return Promise.resolve(jsonResponse({ data: [{ breakId: 'brk_1', currency: 'NGN', status: 'resolved' }], page: { page: 1, pageSize: 25, totalItems: 1, totalPages: 1 } }))
      if (url.includes('/admin/institutions')) return Promise.resolve(jsonResponse({ data: [{ id: SESSION_INST, name: 'Acme Bank' }] }))
      if (url.includes('/reconciliation/runs')) return Promise.resolve(jsonResponse({
        data: runs,
        page: { page: 1, pageSize: 25, totalItems: 99, totalPages: 4 },
        meta: { summary: { total: 99, byStatus: { matched: 90, variance: 9 } } },
      }))
      return Promise.resolve(jsonResponse({ data: {} }))
    })
    renderWithRouter(<ReconciliationRuns />, '/reconciliation/runs')
    await waitFor(() => expect(screen.getByText('NGN 1.00')).toBeInTheDocument())
    expect(screen.getByText('Runs shown').parentElement?.textContent).toContain('3')
    expect(screen.getAllByText('Runs with differences')[0].parentElement?.textContent).toContain('1')
    expect(screen.getByText('Matched runs').parentElement?.textContent).toContain('1')
    // Other runs: one compact line, not a fifth orphan metric card.
    expect(screen.getByText('Other runs: 1').tagName).toBe('P')
  })
  it('all-institutions scope omits the institution filter', async () => {
    mockAll(); renderWithRouter(<ReconciliationRuns />, '/reconciliation/runs?institutionId=all')
    await waitFor(() => expect(screen.getByText('Matched runs')).toBeInTheDocument())
    const runsCall = fetchMock.mock.calls.map(([url]) => String(url)).find((url) => url.includes('/reconciliation/runs'))
    expect(runsCall).toBeDefined()
    expect(runsCall).not.toContain('institutionId=')
  })
  it('fetch rail report sends only the rail', async () => {
    mockAll(); const user = userEvent.setup(); renderWithRouter(<ReconciliationRuns />, '/reconciliation/runs')
    await waitFor(() => expect(screen.getByText('Fetch a rail report')).toBeInTheDocument())
    await user.click(screen.getByText('Fetch a rail report'))
    await user.type(screen.getByLabelText('Rail for report fetch'), 'stellar')
    await user.click(screen.getByText('Fetch rail report'))
    await waitFor(() => expect(screen.getByText(/Report fetched from stellar/)).toBeInTheDocument())
    const post = fetchMock.mock.calls.find(([url, init]) => (url as string).includes('/api/v1/admin/reconciliation/rail-report/fetch') && (init as RequestInit)?.method === 'POST')
    expect(post).toBeDefined()
    expect(JSON.parse(String((post?.[1] as RequestInit).body))).toEqual({ rail: 'stellar' })
  })
  it('empty state', async () => {
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/admin/institutions')) return Promise.resolve(jsonResponse({ data: [] }))
      return Promise.resolve(jsonResponse({ data: [], page: { page: 1, pageSize: 25, totalItems: 0, totalPages: 0 } }))
    })
    renderWithRouter(<ReconciliationRuns />, '/reconciliation/runs')
    await waitFor(() => expect(screen.getByText('No reconciliation runs match')).toBeInTheDocument())
  })
})

describe('Run currency label (re-walk fix)', () => {
  it('full name + code, never Unknown for a sent code', () => {
    expect(currencyDisplayLabel('NGN')).toBe('Nigerian naira (NGN)')
    expect(currencyDisplayLabel(undefined)).toBe('Currency not reported')
  })
})

