import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import Health from './Health'
import {
  errorResponse,
  installFetchMock,
  jsonResponse,
  renderWithRouter,
} from '../test-helpers'

const HEALTH = {
  services: [
    {
      name: 'settlement-engine',
      status: 'up',
      httpStatus: 200,
      checkedAt: '2026-12-04T08:00:00Z',
      lastSuccessfulCheckAt: '2026-12-04T08:00:00Z',
      lastCheckedAt: '2026-12-04T08:00:00Z',
      detail: null,
    },
    {
      name: 'ledger-engine',
      status: 'down',
      httpStatus: 0,
      checkedAt: '2026-12-04T08:00:00Z',
      lastSuccessfulCheckAt: '2026-12-04T07:30:00Z',
      lastCheckedAt: '2026-12-04T08:00:00Z',
      detail: 'connection refused',
    },
  ],
  gateway: { status: 'ok', service: 'api-gateway', checkedAt: '2026-12-04T08:00:00Z' },
  notes: [],
}

describe('System health (A20, E96)', () => {
  let fetchMock: ReturnType<typeof vi.fn>

  beforeEach(() => {
    fetchMock = installFetchMock()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  it('shows per-service readiness with the last successful check for a down service', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse({ data: HEALTH })))
    renderWithRouter(<Health />, '/health')
    await waitFor(() => expect(screen.getAllByText('Settlements').length).toBeGreaterThan(0))
    expect(screen.getByText('Ledger')).toBeInTheDocument()
    expect(screen.getByText('Down')).toBeInTheDocument()
    expect(screen.getByText('Ledger Engine')).toBeInTheDocument()
    // Down service: 1 service down, named.
    expect(screen.getByText(/1 service down:/)).toBeInTheDocument()
    // Gateway + queues.
    expect(screen.getByText('Services up')).toBeInTheDocument()
    expect(screen.getByText('1 of 2 deployed')).toBeInTheDocument()
    expect(screen.getByText(/Last updated:/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeInTheDocument()
  })

  it('shows not-deployed services as not deployed, never as down', async () => {
    const body = {
      ...HEALTH,
      services: [
        HEALTH.services[0],
        {
          name: 'governance',
          status: 'not-deployed',
          httpStatus: 0,
          checkedAt: '2026-12-04T08:00:00Z',
          lastSuccessfulCheckAt: null,
        },
      ],
    }
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse({ data: body })))
    renderWithRouter(<Health />, '/health')
    await waitFor(() => expect(screen.getByText('Not deployed in staging')).toBeInTheDocument())
    expect(screen.getAllByText(/Not deployed in staging yet/).length).toBeGreaterThan(0)
    expect(screen.getByText('1 of 1 deployed')).toBeInTheDocument()
    expect(screen.queryByText(/service down:/)).not.toBeInTheDocument()
    expect(screen.queryByText('Down')).not.toBeInTheDocument()
  })

  it('shows Not found while E96 is missing (404 "not implemented")', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(errorResponse('not implemented', 'not implemented', 404)))
    renderWithRouter(<Health />, '/health')
    await waitFor(() => expect(screen.getByText('Not found')).toBeInTheDocument())
  })

  it('shows the 403 state for a non-admin role', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(errorResponse('insufficient role', 'Admin Console requires the admin role', 403)))
    renderWithRouter(<Health />, '/health')
    await waitFor(() => expect(screen.getByText('Access denied')).toBeInTheDocument())
  })
})
