import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { configure, screen, waitFor } from '@testing-library/react'
configure({ asyncUtilTimeout: 10000 })
import userEvent from '@testing-library/user-event'
import { errorResponse, installFetchMock, jsonResponse, renderWithRouter } from '../test-helpers'

import ReconciliationRuns from './ReconciliationRuns'
const RUN = { id: 'run_1', runId: 'run_1', institutionId: 'inst_a', type: 'rail-report', ledgerBalance: 10000, externalBalance: 10000, variance: 0, status: 'matched', startedAt: '2026-12-14T00:00:00Z' }
const SUMMARY = { totalCrossRuns: 5, matchedRuns: 4, varianceRuns: 1, totalComparisons: 9, matched: 8, mismatched: 1, missingFromA: 0, missingFromB: 0, openVariances: 2 }
describe('Reconciliation runs (Wave 3 hung-page fix)', () => {
  let fetchMock: ReturnType<typeof vi.fn>
  beforeEach(() => { fetchMock = installFetchMock() })
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })
  function mockAll() {
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/api/v1/admin/reconciliation/rail-report/fetch') && init?.method === 'POST') return Promise.resolve(jsonResponse({ data: { rail: 'stellar', items: [] } }))
      if (url.includes('/api/v1/admin/reconciliation/network/summary')) return Promise.resolve(jsonResponse({ data: SUMMARY }))
      if (url.includes('/admin/institutions')) return Promise.resolve(jsonResponse({ data: [{ id: 'inst_a', name: 'Acme Bank' }] }))
      if (url.includes('/reconciliation/runs')) return Promise.resolve(jsonResponse({ data: [RUN], page: { page: 1, pageSize: 25, totalItems: 1, totalPages: 1 } }))
      return Promise.resolve(jsonResponse({ data: {} }))
    })
  }
  it('lists runs name-first with real summary fields and chart', async () => {
    mockAll(); renderWithRouter(<ReconciliationRuns />, '/reconciliation/runs')
    await waitFor(() => expect(screen.getByText('Acme Bank')).toBeInTheDocument())
    expect(screen.getByText('Open differences')).toBeInTheDocument()
    expect(screen.getByText('None — matched')).toBeInTheDocument()
    expect(screen.queryByText('Start a reconciliation run')).not.toBeInTheDocument()
  })
  it('summary failure does not hang or blank the list', async () => {
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/api/v1/admin/reconciliation/network/summary')) return Promise.resolve(errorResponse('unavailable', 'down', 503))
      if (url.includes('/admin/institutions')) return Promise.resolve(jsonResponse({ data: [{ id: 'inst_a', name: 'Acme Bank' }] }))
      if (url.includes('/reconciliation/runs')) return Promise.resolve(jsonResponse({ data: [RUN], page: { page: 1, pageSize: 25, totalItems: 1, totalPages: 1 } }))
      return Promise.resolve(jsonResponse({ data: {} }))
    })
    renderWithRouter(<ReconciliationRuns />, '/reconciliation/runs')
    await waitFor(() => expect(screen.getByText('Summary unavailable')).toBeInTheDocument())
    expect(screen.getByText('Acme Bank')).toBeInTheDocument()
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
      if (url.includes('/api/v1/admin/reconciliation/network/summary')) return Promise.resolve(jsonResponse({ data: SUMMARY }))
      if (url.includes('/admin/institutions')) return Promise.resolve(jsonResponse({ data: [] }))
      return Promise.resolve(jsonResponse({ data: [], page: { page: 1, pageSize: 25, totalItems: 0, totalPages: 0 } }))
    })
    renderWithRouter(<ReconciliationRuns />, '/reconciliation/runs')
    await waitFor(() => expect(screen.getByText('No reconciliation runs match')).toBeInTheDocument())
  })
})
