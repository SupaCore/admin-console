import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import Events from './Events'
import {
  errorResponse,
  installFetchMock,
  jsonResponse,
  renderWithRouter,
} from '../test-helpers'

const PAGE = { page: 1, pageSize: 25, totalItems: 1, totalPages: 1 }

const OUTBOX = [
  {
    id: 'ob_1',
    eventId: 'evt_1',
    settlementId: 'st_9',
    eventType: 'settlement.completed',
    aggregateId: 'st_9',
    status: 'dead_letter',
    lastError: 'reconciliation unreachable',
    attempts: 3,
    deadLetteredAt: '2026-12-04T08:00:00Z',
    createdAt: '2026-12-04T07:00:00Z',
  },
]

const MESSAGING = {
  adapters: [{ id: 'messaging-gateway', status: 'ok' }],
  adapterHealth: { status: 'ok' },
  federationDelivery: { status: 'ok' },
  kafkaLag: {
    partitions: [
      { group: 'settlements', topic: 'settlement.events', partition: 0, lagMessages: 12, unknown: false },
    ],
    totals: { lagMessages: 12, unknownPartitions: 0, pollFailures: 0 },
  },
}

describe('Events, outbox & messaging (A24, E111/E111b/E112/E114)', () => {
  let fetchMock: ReturnType<typeof vi.fn>

  beforeEach(() => {
    fetchMock = installFetchMock()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  function mockAll(outboxResponse: Response, deliveriesResponse?: Response) {
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/replay') && init?.method === 'POST') {
        return Promise.resolve(
          jsonResponse(
            {
              data: {
                approvalId: 'ap_ob_1',
                action: 'outbox.replay',
                targetType: 'outbox',
                targetId: 'ob_1',
                makerId: 'super_carol',
                status: 'PENDING',
                reason: 'Reconciliation is back.',
                createdAt: '2026-12-04T08:00:00Z',
                expiresAt: '2026-12-05T08:00:00Z',
                requiredSignoffs: 1,
                decisions: [],
              },
            },
            202,
          ),
        )
      }
      if (url.includes('/events') && !url.includes('/outbox')) {
        return Promise.resolve(jsonResponse({ data: MESSAGING }))
      }
      if (url.includes('/webhooks/deliveries')) {
        return Promise.resolve(deliveriesResponse ?? errorResponse('not implemented', 'not implemented', 404))
      }
      return Promise.resolve(outboxResponse.clone())
    })
  }

  it('lists dead-letters with linked settlement/journal and shows messaging state', async () => {
    const user = userEvent.setup()
    mockAll(jsonResponse({ data: OUTBOX, page: PAGE }))
    renderWithRouter(<Events />, '/events')
    await waitFor(() => expect(screen.getByText('Settlement completed')).toBeInTheDocument())
    expect(screen.getByRole('link', { name: 'View settlement' })).toHaveAttribute('href', '/settlements/st_9')
    expect(screen.getByText('Reconciliation unreachable')).toBeInTheDocument()
    expect(screen.queryByText(/st_9|dead_letter|kafka/i)).not.toBeInTheDocument()
    await user.click(screen.getByRole('tab', { name: 'Messages waiting' }))
    await waitFor(() => expect(screen.getByText(/Messages waiting:/)).toBeInTheDocument())
    expect(screen.getByText('Settlement events')).toBeInTheDocument()
    expect(screen.queryByText('settlement.events')).not.toBeInTheDocument()
    await user.click(screen.getByRole('tab', { name: 'Webhook failures' }))
    await waitFor(() => expect(screen.getByText('Not found')).toBeInTheDocument())
    expect(screen.getByText(/Last updated:/)).toBeInTheDocument()
  })

  it('shows Not found for the outbox list while E111 is missing, but messaging still loads', async () => {
    const user = userEvent.setup()
    mockAll(errorResponse('not implemented', 'not implemented', 404))
    renderWithRouter(<Events />, '/events')
    await waitFor(() => expect(screen.getAllByText('Not found').length).toBeGreaterThan(0))
    await user.click(screen.getByRole('tab', { name: 'Messages waiting' }))
    await waitFor(() => expect(screen.getByText(/Messages waiting:/)).toBeInTheDocument())
  })

  it('replay request creates a pending approval (E111b, 202) and names the double-execution guard', async () => {
    const user = userEvent.setup()
    mockAll(jsonResponse({ data: OUTBOX, page: PAGE }))
    renderWithRouter(<Events />, '/events')
    await waitFor(() => expect(screen.getByText('Settlement completed')).toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: 'Request replay' }))
    // Single change event, not per-keystroke typing: userEvent.type re-renders
    // the controlled input per character and exceeds the 15s test timeout on
    // this slow VM. The keystroke behaviour is not what this test proves.
    fireEvent.change(screen.getByLabelText('Replay reason'), { target: { value: 'Reconciliation is back.' } })
    // The replay card renders BEFORE the outbox table in DOM order, so the
    // card's submit is the FIRST "Request replay" button, not the last.
    const submitButtons = screen.getAllByRole('button', { name: 'Request replay' })
    await user.click(submitButtons[0])
    await waitFor(() =>
      expect(screen.getByText(/Replay requested \(Pending\)/)).toBeInTheDocument(),
    )
    expect(screen.getByText(/A different person must approve it/)).toBeInTheDocument()
    const replayCalls = fetchMock.mock.calls.filter(([u, i]) => (u as string).includes('/replay') && (i as RequestInit).method === 'POST')
    expect(replayCalls).toHaveLength(1)
    expect(new Headers((replayCalls[0][1] as RequestInit).headers).get('Idempotency-Key')).toBeTruthy()
  })
})
