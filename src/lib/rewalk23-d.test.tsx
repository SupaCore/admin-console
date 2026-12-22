import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { configure, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import Alerts from '../pages/Alerts'
import Network from '../pages/Network'
import { PaginationControls } from '../components/ui/PaginationControls'
import { LedgerTable } from '../components/ui/LedgerTable'
import {
  installFetchMock,
  jsonResponse,
  renderWithRouter,
} from '../test-helpers'

configure({ asyncUtilTimeout: 10000 })

/**
 * Rewalk23 cluster D — defects 8 (alerts), 9 (network),
 * 11 (tables/pagination), 12 (raw values).
 */

const PAGE = { page: 1, pageSize: 25, totalItems: 1, totalPages: 1 }
const ALERT_UUID = '3ebc7f73-1234-4abc-9def-0123456789ab'
const LINKED_UUID = '99999999-9999-4999-8999-999999999999'

describe('defect 11 — pagination text and guards', () => {
  it('never renders NaN / 1–0 ranges from a malformed page block', () => {
    render(
      <PaginationControls
        page={{ page: Number.NaN, pageSize: 0, totalItems: 1, totalPages: 9 }}
        onPageChange={vi.fn()}
        onPageSizeChange={vi.fn()}
      />,
    )
    expect(screen.getByText(/Page 1 of 1 — showing 1–1 of 1 item$/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled()
  })

  it('a non-standard page size is a real selected option', () => {
    render(
      <PaginationControls
        page={{ page: 2, pageSize: 10, totalItems: 25, totalPages: 3 }}
        onPageChange={vi.fn()}
        onPageSizeChange={vi.fn()}
      />,
    )
    expect(screen.getByText(/Page 2 of 3 — showing 11–20 of 25 items/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Items per page/ })).toHaveTextContent('10 per page')
  })
})

describe('defect 11 — ledger table wrapping and scroll hint', () => {
  it('long tokens wrap in-cell and no scroll hint shows when the table fits', () => {
    render(
      <MemoryRouter>
        <LedgerTable label="Things">
          <thead>
            <tr><th scope="col">Reference</th></tr>
          </thead>
          <tbody>
            <tr><td>{'x'.repeat(120)}</td></tr>
          </tbody>
        </LedgerTable>
      </MemoryRouter>,
    )
    const table = screen.getByRole('table', { name: 'Things' })
    expect(table.className).toContain('[overflow-wrap:anywhere]')
    expect(screen.queryByText(/Scroll sideways/)).not.toBeInTheDocument()
  })

  it('scroll hint appears at any width when the region overflows', () => {
    const scrollWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollWidth')
    const clientWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth')
    Object.defineProperty(HTMLElement.prototype, 'scrollWidth', { configurable: true, get: () => 900 })
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 300 })
    try {
      render(
        <LedgerTable label="Wide things">
          <tbody>
            <tr><td>Row</td></tr>
          </tbody>
        </LedgerTable>,
      )
      expect(screen.getByText(/Scroll sideways to see every column/)).toBeInTheDocument()
      expect(screen.getByRole('region', { name: /Wide things/ })).toHaveAttribute('tabIndex', '0')
    } finally {
      if (scrollWidth) Object.defineProperty(HTMLElement.prototype, 'scrollWidth', scrollWidth)
      if (clientWidth) Object.defineProperty(HTMLElement.prototype, 'clientWidth', clientWidth)
    }
  })
})

describe('defects 8 + 12 — alerts, incidents, notifications', () => {
  let fetchMock: ReturnType<typeof vi.fn>
  beforeEach(() => { fetchMock = installFetchMock() })
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

  const acked = {
    id: ALERT_UUID,
    severity: 'critical',
    status: 'acknowledged',
    source: 'settlement-engine',
    title: `Rail dispatch failed for ${LINKED_UUID}`,
    detail: JSON.stringify({ code: 'rail_dispatch_failed', message: 'Rail dispatch failed' }),
    relatedEntity: LINKED_UUID,
    acknowledgedAt: '2026-12-22T08:00:00Z',
    createdAt: '2026-12-22T07:00:00Z',
  }
  const resolved = {
    id: 'al_resolved',
    severity: 'warning',
    status: 'resolved',
    source: 'ledger-engine',
    title: 'Ledger lag cleared',
    detail: JSON.stringify({ internal_code: 'lag_cleared' }),
    createdAt: '2026-12-22T06:00:00Z',
  }

  function mockAll() {
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/incidents')) {
        return Promise.resolve(jsonResponse({
          data: [{
            id: 'inc_1', title: 'Rail dispatch incident', status: 'in_progress',
            severity: 'critical', owner: null, assignedBy: null,
            createdAt: '2026-12-22T08:05:00Z',
          }],
          page: PAGE,
        }))
      }
      if (url.includes('/notifications')) {
        return Promise.resolve(jsonResponse({
          data: [{
            id: 'nt_1', institutionId: 'inst_1', institutionName: 'Beta Bank',
            category: 'settlement-failure', eventType: 'settlement.failed',
            subject: 'Your settlement could not be completed', channel: 'email', status: 'delivered',
            recipient: 'ops@beta.example', createdAt: '2026-12-22T08:06:00Z',
          }],
          page: PAGE,
        }))
      }
      if (url.includes('/institutions')) return Promise.resolve(jsonResponse({ data: [], page: PAGE }))
      // Same acknowledged record twice (join fan-out) + one resolved.
      return Promise.resolve(jsonResponse({
        data: [acked, acked, resolved],
        page: { ...PAGE, totalItems: 3 },
      }))
    })
  }

  it('counts deduped rows, plain-labels raw values, states acknowledge/resolve', async () => {
    const user = userEvent.setup()
    mockAll()
    renderWithRouter(<Alerts />, '/alerts')

    await waitFor(() =>
      expect(screen.getByText(/Rail dispatch failed for \(ref 99999999…\)/)).toBeInTheDocument(),
    )
    // Duplicate record counted once; JSON detail never dumped.
    expect(screen.getAllByText(/2 rows on this page/).length).toBeGreaterThan(0)
    expect(screen.getByText(/1 duplicate row removed/)).toBeInTheDocument()
    expect(document.body.textContent).not.toContain(LINKED_UUID)
    expect(document.body.textContent).not.toContain('internal_code')
    expect(document.body.textContent).not.toContain('rail_dispatch_failed')
    // Acknowledged: no Acknowledge button, Resolve stays, state explained.
    expect(screen.queryByRole('button', { name: 'Acknowledge' })).not.toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Resolve' })).toHaveLength(1)
    expect(screen.getByText(/Someone is on it — still open/)).toBeInTheDocument()
    expect(screen.getByText('Closed')).toBeInTheDocument()

    // Search narrows this page only and says so; empty search is explicit.
    fireEvent.change(screen.getByLabelText('Search alerts'), { target: { value: 'zzz-no-match' } })
    await waitFor(() =>
      expect(screen.getByText(/0 of 2 rows on this page match your search/)).toBeInTheDocument(),
    )
    expect(screen.getByText(/No alerts on this page match/)).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Search alerts'), { target: { value: '' } })

    // Incidents: plain status/severity/owner labels.
    await user.click(screen.getByRole('tab', { name: /^Incidents/ }))
    await waitFor(() => expect(screen.getByText('In Progress')).toBeInTheDocument())
    expect(screen.getByText(/Unassigned — needs an owner/)).toBeInTheDocument()

    // Create incident from the alert names it; no raw UUID prefilled.
    await user.click(screen.getByRole('tab', { name: /^Alerts/ }))
    await waitFor(() => expect(screen.getAllByRole('button', { name: 'Create incident' }).length).toBeGreaterThan(0))
    await user.click(screen.getAllByRole('button', { name: 'Create incident' })[0])
    await waitFor(() => expect(screen.getByText('Linked alert')).toBeInTheDocument())
    expect(screen.getByText(/\(ref 3ebc7f73…\)/)).toBeInTheDocument()
    expect(screen.queryByLabelText('Alert ID')).not.toBeInTheDocument()
    expect(document.body.textContent).not.toContain(ALERT_UUID)

    // Notifications: plain event/category/channel, exact code secondary.
    await user.click(screen.getByRole('tab', { name: /^Notifications/ }))
    await waitFor(() => expect(screen.getByText('Settlement failed')).toBeInTheDocument())
    expect(screen.getByText('settlement.failed')).toBeInTheDocument()
    expect(screen.getByText('Settlement Failure')).toBeInTheDocument()
    expect(screen.getAllByText('Email').length).toBeGreaterThanOrEqual(2)
  })

  it('changing a filter restarts at page 1', async () => {
    const user = userEvent.setup()
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/incidents')) return Promise.resolve(jsonResponse({ data: [], page: PAGE }))
      if (url.includes('/notifications')) return Promise.resolve(jsonResponse({ data: [], page: PAGE }))
      if (url.includes('/institutions')) return Promise.resolve(jsonResponse({ data: [], page: PAGE }))
      return Promise.resolve(jsonResponse({
        data: [resolved],
        page: { page: 1, pageSize: 25, totalItems: 60, totalPages: 3 },
      }))
    })
    renderWithRouter(<Alerts />, '/alerts')
    await waitFor(() => expect(screen.getByText('Ledger lag cleared')).toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: 'Next' }))
    await waitFor(() =>
      expect(fetchMock.mock.calls.some(([u]) => String(u).includes('page=2'))).toBe(true),
    )
    await user.click(screen.getByRole('button', { name: /Severity filter/ }))
    await user.click(await screen.findByRole('option', { name: 'Critical' }))
    await waitFor(() => {
      const alertCalls = fetchMock.mock.calls
        .map(([u]) => String(u))
        .filter((u) => u.includes('/alerts') && u.includes('severity=critical'))
      expect(alertCalls.length).toBeGreaterThan(0)
      expect(alertCalls.at(-1)).toContain('page=1')
    })
  })
})

describe('defects 9 + 12 — network counts, prefilled filters, raw values', () => {
  let fetchMock: ReturnType<typeof vi.fn>
  beforeEach(() => { fetchMock = installFetchMock() })
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

  const ROW = {
    integrationId: 'circle-usdc', name: 'Circle USDC', category: 'stablecoins',
    networkOrRail: 'xrpl', type: 'api', environment: 'sandbox', health: 'unknown',
    activationStatus: 'planned', supportedCurrencies: ['usd'], supportedCorridors: ['ng-us'],
    supportedJurisdictions: ['us'], supportedAssets: ['usdc'],
    complianceRequirements: ['travel_rule'], version: '1',
  }
  const SUMMARY = {
    countsByStatus: { planned: 2, not_activated: 1, ACTIVE: 3 },
    countsByCategory: { stablecoin: 1, stablecoins: 2 },
    corridors: 4, corridorsByStatus: { planned: 4 }, institutions: 2,
  }

  function mockAll() {
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/network/summary')) return Promise.resolve(jsonResponse({ data: SUMMARY }))
      if (url.includes('/integrations/circle-usdc/health')) {
        return Promise.resolve(jsonResponse({
          data: {
            integrationId: 'circle-usdc', getStatus: 'stored-only',
            credential: { present: true }, goLiveGate: 'not-started',
            gateBlockingReason: JSON.stringify({ code: 'kyb_pending' }),
          },
        }))
      }
      if (url.includes('/integrations/circle-usdc/capabilities')) {
        return Promise.resolve(jsonResponse({
          data: { retry: true, finalityModel: 'probabilistic_finality' },
        }))
      }
      if (url.includes('/integrations/circle-usdc')) return Promise.resolve(jsonResponse({ data: ROW }))
      if (url.includes('/admin/integrations')) {
        return Promise.resolve(jsonResponse({ data: [ROW, ROW], page: { ...PAGE, totalItems: 2 } }))
      }
      return Promise.resolve(jsonResponse({ data: {} }))
    })
  }

  it('chart scope is stated, merged bars do not link to one status, active reads ACTIVE', async () => {
    mockAll()
    renderWithRouter(<Network />, '/network?status=not_activated&environment=sandbox')
    await waitFor(() => expect(screen.getByText('Circle USDC')).toBeInTheDocument())

    // Duplicate row removed and disclosed; search scope is honest.
    expect(screen.getByText(/1 duplicate row removed/)).toBeInTheDocument()
    // Whole-registry chart scope vs filtered table.
    expect(screen.getAllByText(/Whole registry — the filters below change the table/).length)
      .toBeGreaterThanOrEqual(2)
    // planned + not_activated merge into one bar; it must not link
    // to only one of them (rows would not add up to the count).
    const plannedBar = screen.getAllByText('Planned — Not Activated')
      .find((el) => el.closest('li'))
    expect(plannedBar).toBeTruthy()
    expect(plannedBar?.closest('a')).toBeNull()
    // Active metric reads the ACTIVE key.
    expect(screen.getAllByText('Active')[0].parentElement?.textContent).toContain('3')
    // Prefilled filters show plain labels, not raw codes.
    expect(screen.getByRole('button', { name: /Environment filter/ })).toHaveTextContent('Sandbox')
    expect(screen.getByRole('button', { name: /Status filter/ }).textContent)
      .toMatch(/Planned — Not Activated \(not activated\)/)
    // Rail name canonicalised in the table.
    expect(screen.getByText('XRPL')).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('Search integrations'), { target: { value: 'zzz-no-match' } })
    await waitFor(() =>
      expect(screen.getByText(/Showing 0 of 1 rows on this page matching/)).toBeInTheDocument(),
    )
    expect(screen.getByText(/No integrations on this page match/)).toBeInTheDocument()
  })

  it('detail plain-labels assets, compliance and capability values', async () => {
    const user = userEvent.setup()
    mockAll()
    renderWithRouter(<Network />, '/network')
    await waitFor(() => expect(screen.getByText('View detail')).toBeInTheDocument())
    await user.click(screen.getByText('View detail'))
    await waitFor(() => expect(screen.getByText('What this connection can do')).toBeInTheDocument())
    expect(screen.getByText('USDC')).toBeInTheDocument()
    expect(screen.getByText('Travel Rule')).toBeInTheDocument()
    expect(screen.getByText('Probabilistic Finality')).toBeInTheDocument()
    expect(screen.getByText('NG-US')).toBeInTheDocument()
    expect(document.body.textContent).not.toContain('kyb_pending')
    expect(document.body.textContent).not.toContain('probabilistic_finality')
  })
})
