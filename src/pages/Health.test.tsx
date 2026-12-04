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
      service: 'settlement-engine',
      status: 'ok',
      lastSuccessfulCheckAt: '2026-12-04T08:00:00Z',
      lastCheckedAt: '2026-12-04T08:00:00Z',
      detail: null,
    },
    {
      service: 'ledger-engine',
      status: 'down',
      lastSuccessfulCheckAt: '2026-12-04T07:30:00Z',
      lastCheckedAt: '2026-12-04T08:00:00Z',
      detail: 'connection refused',
    },
  ],
  gateway: { status: 'ok', lastSuccessfulCheckAt: '2026-12-04T08:00:00Z' },
  outboxDeadLetters: 3,
  kafkaFailures: 0,
  webhookFailures: 1,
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
    fetchMock.mockResolvedValue(jsonResponse({ data: HEALTH }))
    renderWithRouter(<Health />, '/health')
    await waitFor(() => expect(screen.getByText('settlement-engine')).toBeInTheDocument())
    expect(screen.getByText('ledger-engine')).toBeInTheDocument()
    expect(screen.getByText('down')).toBeInTheDocument()
    expect(screen.getByText('connection refused')).toBeInTheDocument()
    // Down service: 1 service down, named.
    expect(screen.getByText(/1 service\(s\) down:/)).toBeInTheDocument()
    // Gateway + queues.
    expect(screen.getByText(/Outbox dead-letters:/)).toBeInTheDocument()
    expect(screen.getByText('3')).toBeInTheDocument()
    expect(screen.getByText(/Last updated:/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeInTheDocument()
  })

  it('shows Not found while E96 is missing (404 "not implemented")', async () => {
    fetchMock.mockResolvedValue(errorResponse('not implemented', 'not implemented', 404))
    renderWithRouter(<Health />, '/health')
    await waitFor(() => expect(screen.getByText('Not found')).toBeInTheDocument())
  })

  it('shows the 403 state for a non-admin role', async () => {
    fetchMock.mockResolvedValue(errorResponse('insufficient role', 'Admin Console requires the admin role', 403))
    renderWithRouter(<Health />, '/health')
    await waitFor(() => expect(screen.getByText('Access denied')).toBeInTheDocument())
  })
})
