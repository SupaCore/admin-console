import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import Audit from './Audit'
import {
  errorResponse,
  installFetchMock,
  jsonResponse,
  renderWithRouter,
} from '../test-helpers'

const PAGE = { page: 1, pageSize: 25, totalItems: 2, totalPages: 1 }

const ROWS = [
  {
    recordId: 'rec_1',
    actorId: 'super_carol',
    actorRole: 'admin',
    institutionId: 'inst_1',
    action: 'settlement.initiated',
    targetType: 'settlement',
    targetId: 'st_1',
    result: 'success',
    reason: null,
    requestId: 'req_1',
    createdAt: '2026-12-04T08:00:00Z',
  },
  {
    recordId: 'rec_2',
    actorId: 'read_erin',
    actorRole: 'read-only',
    institutionId: null,
    action: 'ledger.journal.posted',
    targetType: 'journal',
    targetId: 'j_2',
    result: 'denied',
    reason: 'insufficient role',
    requestId: 'req_2',
    createdAt: '2026-12-04T08:05:00Z',
  },
]

describe('Audit trail (A18, E88/E90)', () => {
  let fetchMock: ReturnType<typeof vi.fn>

  beforeEach(() => {
    fetchMock = installFetchMock()
    vi.stubGlobal('URL', {
      ...URL,
      createObjectURL: vi.fn(() => 'blob:fake'),
      revokeObjectURL: vi.fn(),
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  it('lists records with actor, role, action, target, result and request id', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse({ data: ROWS, page: PAGE })))
    renderWithRouter(<Audit />, '/audit')
    await waitFor(() => expect(screen.getByText('Super Carol')).toBeInTheDocument())
    expect(screen.getByText('Super Carol')).toBeInTheDocument()
    expect(screen.getByText('Settlement initiated')).toBeInTheDocument()
    // Denied attempts appear as denied attempts.
    expect(screen.getAllByText('Denied').length).toBeGreaterThan(0)
    expect(screen.queryByText('st_1')).not.toBeInTheDocument()
    expect(screen.queryByText('super_carol')).not.toBeInTheDocument()
    expect(screen.queryByText(/append-only/)).not.toBeInTheDocument()
    expect(screen.getByText(/Last updated:/)).toBeInTheDocument()
  })

  it('shows the empty state when no records match', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse({ data: [], page: { page: 1, pageSize: 25, totalItems: 0, totalPages: 0 } })))
    renderWithRouter(<Audit />, '/audit')
    await waitFor(() => expect(screen.getByText('No audit records')).toBeInTheDocument())
  })

  it('shows Not found while E88 is missing (404 "not implemented")', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(errorResponse('not implemented', 'not implemented', 404)))
    renderWithRouter(<Audit />, '/audit')
    await waitFor(() => expect(screen.getByText('Not found')).toBeInTheDocument())
  })

  it('exports CSV via E90 and triggers a download', async () => {
    const user = userEvent.setup()
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/audit/export')) {
        return Promise.resolve(
          new Response('recordId,actorId\nrec_1,super_carol\n', {
            status: 200,
            headers: { 'Content-Type': 'text/csv' },
          }),
        )
      }
      return Promise.resolve(jsonResponse({ data: ROWS, page: PAGE }))
    })
    renderWithRouter(<Audit />, '/audit')
    await waitFor(() => expect(screen.getByText('Super Carol')).toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: 'Download export' }))
    await waitFor(() => expect(screen.getByText(/Export downloaded/)).toBeInTheDocument())
    const exportCalls = fetchMock.mock.calls.filter(([u]) => (u as string).includes('/audit/export'))
    expect(exportCalls).toHaveLength(1)
    expect(exportCalls[0][0] as string).toContain('format=csv')
    expect(URL.createObjectURL).toHaveBeenCalled()
    expect(clickSpy).toHaveBeenCalled()
    clickSpy.mockRestore()
  })

  it('export failure surfaces the backend error', async () => {
    const user = userEvent.setup()
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/audit/export')) {
        return Promise.resolve(errorResponse('insufficient role', 'Admin Console requires the admin role', 403))
      }
      return Promise.resolve(jsonResponse({ data: ROWS, page: PAGE }))
    })
    renderWithRouter(<Audit />, '/audit')
    await waitFor(() => expect(screen.getByText('Super Carol')).toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: 'Download export' }))
    await waitFor(() => expect(screen.getByText('Access denied')).toBeInTheDocument())
  })
})
