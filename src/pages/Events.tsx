import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Alert, Button, Card, Input, Table } from '@heroui/react'
import {
  DataStateView,
  PageHeader,
  PaginationControls,
  SectionTabs,
  stateForError,
  type DataState,
} from '../components/ui'
import RefreshBar from '../components/RefreshBar'
import {
  fetchEventsMessaging,
  fetchOutbox,
  fetchWebhookDeliveries,
  newIdempotencyKey,
  requestOutboxReplay,
  type MessagingState,
  type OutboxItem,
  type PageInfo,
  type WebhookDelivery,
} from '../api'
import { formatLagosTime } from '../lib/money'

/**
 * A24 Events, outbox & messaging (`/events`) — Phase A4.
 *
 * Outbox dead-letters + replay (E111/E111b), Kafka consumer lag/failures,
 * messaging-gateway cross-border state (E114), webhook delivery failures
 * (E112), notification send log (on Alerts).
 *
 * Endpoint status: E111 (outbox list) and E112 (webhook deliveries) are
 * MISSING (B-30) — the page calls them and renders the backend's honest
 * 404 until they land. E111b (replay) and E114 (messaging state) EXIST.
 *
 * A dead-letter is an event that never reached reconciliation — a money
 * risk, not a log line. Replay (E111b) is dual control: it creates a PENDING
 * approval (E22, action `outbox.replay`, 202); approve is one-shot, so a
 * replay can never double-execute from one approval. An effect failure
 * leaves the approval APPROVED with `executeError` recorded.
 *
 * Kafka consumer lag has NO backend source anywhere (verified by grep 4 Dec
 * 2026): `kafkaLag` is null + `meta.unavailable`, never a fabricated zero.
 * The one real delivery-lag signal that exists is the federation
 * exchange-delivery status (E114). No canned 202 is ever shown for
 * messaging-gateway state.
 */
type EventsTab = 'outbox' | 'messaging' | 'webhooks'

export default function Events() {
  const [activeTab, setActiveTab] = useState<EventsTab>('outbox')
  const [state, setState] = useState<DataState>({ status: 'loading' })
  const [loading, setLoading] = useState(true)
  const [items, setItems] = useState<OutboxItem[]>([])
  const [page, setPage] = useState<PageInfo>({ page: 1, pageSize: 25, totalItems: 0, totalPages: 0 })
  const [pageNumber, setPageNumber] = useState(1)
  const [pageSize, setPageSize] = useState(25)
  const [loaded, setLoaded] = useState(false)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [fetchMs, setFetchMs] = useState<number | null>(null)

  const load = useCallback(() => {
    const started = Date.now()
    setLoading(true)
    setState({ status: 'loading' })
    setLoaded(false)
    fetchOutbox({ page: pageNumber, pageSize })
      .then((result) => {
        setItems(result.items)
        setPage(result.page)
        setLoaded(true)
        setLoading(false)
        setLastUpdated(new Date())
        setFetchMs(Date.now() - started)
        if (result.items.length === 0) {
          setState({
            status: 'empty',
            title: 'No outbox dead-letters',
            description: 'The outbox has no dead-letter events on this page.',
          })
        }
      })
      .catch((error: unknown) => {
        setLoading(false)
        setState(stateForError(error))
      })
  }, [pageNumber, pageSize])

  useEffect(() => {
    load()
  }, [load])

  // Replay (E111b) — dual control.
  const [replayTarget, setReplayTarget] = useState<OutboxItem | null>(null)
  const [replayReason, setReplayReason] = useState('')
  const [replayState, setReplayState] = useState<DataState | null>(null)
  const [replayResult, setReplayResult] = useState<string | null>(null)

  const submitReplay = () => {
    if (!replayTarget || !replayReason.trim()) {
      setReplayState({ status: 'error', message: 'A reason is required.' })
      return
    }
    setReplayState({ status: 'loading' })
    requestOutboxReplay(
      replayTarget.id,
      { reason: replayReason.trim() },
      { idempotencyKey: newIdempotencyKey() },
    )
      .then((created) => {
        setReplayResult(
          `Replay requested for ${replayTarget.id} (approval ${created.approvalId}). Status: ${created.status} — a different person must approve it in the approvals queue. Approve is one-shot, so the replay can never double-execute from one approval. A replay re-publishes an event reconciliation may have already handled.`,
        )
        setReplayState(null)
        setReplayTarget(null)
        setReplayReason('')
      })
      .catch((error: unknown) => {
        setReplayState(stateForError(error))
      })
  }

  // Messaging state (E114).
  const [messaging, setMessaging] = useState<MessagingState | null>(null)
  const [messagingState, setMessagingState] = useState<DataState>({ status: 'loading' })

  const loadMessaging = useCallback(() => {
    setMessagingState({ status: 'loading' })
    fetchEventsMessaging()
      .then((result) => {
        setMessaging(result)
        setMessagingState({ status: 'empty', title: '', description: '' })
      })
      .catch((error: unknown) => {
        setMessagingState(stateForError(error))
      })
  }, [])

  useEffect(() => {
    loadMessaging()
  }, [loadMessaging])

  // Webhook deliveries (E112, MISSING).
  const [deliveries, setDeliveries] = useState<WebhookDelivery[]>([])
  const [deliveryPage, setDeliveryPage] = useState<PageInfo>({ page: 1, pageSize: 25, totalItems: 0, totalPages: 0 })
  const [deliveryPageNumber, setDeliveryPageNumber] = useState(1)
  const [deliveryPageSize, setDeliveryPageSize] = useState(25)
  const [deliveryState, setDeliveryState] = useState<DataState>({ status: 'loading' })
  const [deliveryLoaded, setDeliveryLoaded] = useState(false)

  const loadDeliveries = useCallback(() => {
    setDeliveryState({ status: 'loading' })
    setDeliveryLoaded(false)
    fetchWebhookDeliveries({ page: deliveryPageNumber, pageSize: deliveryPageSize })
      .then((result) => {
        setDeliveries(result.items)
        setDeliveryPage(result.page)
        setDeliveryLoaded(true)
        if (result.items.length === 0) {
          setDeliveryState({
            status: 'empty',
            title: 'No webhook delivery failures',
            description: 'No webhook delivery failures on this page.',
          })
        } else {
          setDeliveryState({ status: 'empty', title: '', description: '' })
        }
      })
      .catch((error: unknown) => {
        setDeliveryState(stateForError(error))
      })
  }, [deliveryPageNumber, deliveryPageSize])

  useEffect(() => {
    loadDeliveries()
  }, [loadDeliveries])

  const hasData = loaded && items.length > 0
  const adapters = messaging?.adapters ?? []

  return (
    <>
      <PageHeader
        title="Events, outbox & messaging"
        description="Outbox dead-letters and replay, Kafka consumer lag/failures, messaging-gateway cross-border state, webhook delivery failures. A dead-letter is a money risk, not a log line."
      />
      <RefreshBar lastUpdated={lastUpdated} fetchMs={fetchMs} loading={loading} onRefresh={load} />

      <SectionTabs
        tabs={[
          { id: 'outbox', label: 'Outbox' },
          { id: 'messaging', label: 'Messaging' },
          { id: 'webhooks', label: 'Webhooks' },
        ]}
        activeId={activeTab}
        onChange={(id) => setActiveTab(id as EventsTab)}
      />

      {activeTab === 'outbox' ? (
      <>
      {replayTarget ? (
        <Card className="mb-4 border border-line bg-canvas-elevated">
          <Card.Header>
            <Card.Title>Request replay for {replayTarget.id}</Card.Title>
          </Card.Header>
          <Card.Content className="flex flex-col gap-3">
            <Alert>
              <Alert.Indicator />
              <Alert.Content>
                <Alert.Title>Dual control — a replay re-publishes an event</Alert.Title>
                <Alert.Description>
                  Reconciliation may have already handled this event. This creates a pending
                  approval (E22, action <span className="font-mono">outbox.replay</span>); a
                  different person must approve it. Approve is one-shot.
                </Alert.Description>
              </Alert.Content>
            </Alert>
            <label className="flex flex-col gap-1 text-sm text-fg-muted">
              Reason (required)
              <Input aria-label="Replay reason" value={replayReason} onChange={(e) => setReplayReason(e.target.value)} placeholder="Why replay this event?" />
            </label>
            <div className="flex gap-2">
              <Button variant="primary" size="sm" onPress={submitReplay}>
                Request replay
              </Button>
              <Button variant="secondary" size="sm" onPress={() => setReplayTarget(null)}>
                Cancel
              </Button>
            </div>
            {replayState ? <DataStateView state={replayState} /> : null}
          </Card.Content>
        </Card>
      ) : null}
      {replayResult ? <p className="mb-4 text-sm text-fg">{replayResult}</p> : null}

      {loading ? (
        <DataStateView state={{ status: 'loading' }} />
      ) : !hasData ? (
        <DataStateView state={state} onRetry={load} />
      ) : null}

      {hasData ? (
        <>
          <Table aria-label="Outbox dead-letters">
            <Table.Content>
            <Table.Header>
              <Table.Column isRowHeader>Event</Table.Column>
              <Table.Column>Settlement</Table.Column>
              <Table.Column>Journal</Table.Column>
              <Table.Column>Reason</Table.Column>
              <Table.Column>Attempts</Table.Column>
              <Table.Column>Last attempt</Table.Column>
              <Table.Column>Replay</Table.Column>
            </Table.Header>
            <Table.Body>
              {items.map((row) => (
                <Table.Row key={row.id}>
                  <Table.Cell>
                    <span className="font-mono">{row.id}</span>
                  </Table.Cell>
                  <Table.Cell>
                    {row.settlementId ? (
                      <Link className="font-mono text-accent underline" to={`/settlements/${encodeURIComponent(row.settlementId)}`}>
                        {row.settlementId}
                      </Link>
                    ) : (
                      '—'
                    )}
                  </Table.Cell>
                  <Table.Cell>
                    {row.journalId ? (
                      <Link className="font-mono text-accent underline" to={`/ledger/journals/${encodeURIComponent(row.journalId)}`}>
                        {row.journalId}
                      </Link>
                    ) : (
                      '—'
                    )}
                  </Table.Cell>
                  <Table.Cell>{row.reason ?? '—'}</Table.Cell>
                  <Table.Cell>{row.attempts ?? '—'}</Table.Cell>
                  <Table.Cell>{formatLagosTime(row.lastAttemptAt) ?? '—'}</Table.Cell>
                  <Table.Cell>
                    <Button variant="secondary" size="sm" onPress={() => setReplayTarget(row)}>
                      Request replay
                    </Button>
                  </Table.Cell>
                </Table.Row>
              ))}
            </Table.Body>
            </Table.Content>
          </Table>
          <PaginationControls
            page={page}
            onPageChange={(next) => setPageNumber(next)}
            onPageSizeChange={(size) => {
              setPageSize(size)
              setPageNumber(1)
            }}
          />
          <p className="mt-4 text-sm text-fg-muted">
            Replay requests are decided in the{' '}
            <Link className="text-accent underline" to="/approvals">
              approvals queue
            </Link>{' '}
            by a different person than the maker.
          </p>
        </>
      ) : null}
      </>
      ) : null}

      {activeTab === 'messaging' ? (
      <Card className="mb-4 border border-line bg-canvas-elevated">
        <Card.Header>
          <Card.Title>Messaging-gateway state (E114)</Card.Title>
        </Card.Header>
        <Card.Content className="flex flex-col gap-3">
          {messagingState.status === 'loading' || messaging === null ? (
            <DataStateView state={messagingState} onRetry={loadMessaging} />
          ) : (
            <>
              {adapters.length === 0 ? (
                <p className="text-sm text-fg-muted">No messaging adapters returned.</p>
              ) : (
                <Table aria-label="Messaging adapters">
                  <Table.Content>
                  <Table.Header>
                    <Table.Column isRowHeader>Adapter</Table.Column>
                    <Table.Column>Status</Table.Column>
                    <Table.Column>Last checked</Table.Column>
                  </Table.Header>
                  <Table.Body>
                    {adapters.map((a) => (
                      <Table.Row key={a.id}>
                        <Table.Cell>
                          <span className="font-mono">{a.id}</span>
                        </Table.Cell>
                        <Table.Cell>{a.status ?? '—'}</Table.Cell>
                        <Table.Cell>{formatLagosTime(a.lastCheckedAt) ?? '—'}</Table.Cell>
                      </Table.Row>
                    ))}
                  </Table.Body>
                  </Table.Content>
                </Table>
              )}
              <p className="text-sm">
                Federation exchange-delivery: {messaging.federationDelivery?.status ?? 'unavailable'}
                {messaging.federationDelivery?.lagSeconds !== null &&
                messaging.federationDelivery?.lagSeconds !== undefined
                  ? ` (lag ${messaging.federationDelivery.lagSeconds}s)`
                  : ''}
                {messaging.federationDelivery?.lastCheckedAt
                  ? ` — last checked ${formatLagosTime(messaging.federationDelivery.lastCheckedAt)}`
                  : ''}
              </p>
              <p className="text-sm">
                Kafka consumer lag:{' '}
                <strong>
                  {messaging.kafkaLag === null || messaging.kafkaLag === undefined
                    ? 'unavailable — no backend source exists (never a fabricated zero)'
                    : `${messaging.kafkaLag}`}
                </strong>
              </p>
            </>
          )}
        </Card.Content>
      </Card>
      ) : null}

      {activeTab === 'webhooks' ? (
      <Card className="mb-4 border border-line bg-canvas-elevated">
        <Card.Header>
          <Card.Title>Webhook delivery failures (E112)</Card.Title>
        </Card.Header>
        <Card.Content className="flex flex-col gap-3">
          <p className="text-sm text-fg-muted">
            Admin sees delivery <em>failures</em> only. Webhook management is Developer Portal, not
            Admin — Admin never manages subscriptions.
          </p>
          {deliveryState.status === 'loading' || !deliveryLoaded ? (
            <DataStateView state={deliveryState} onRetry={loadDeliveries} />
          ) : deliveries.length === 0 ? (
            <DataStateView state={deliveryState} onRetry={loadDeliveries} />
          ) : (
            <>
              <Table aria-label="Webhook delivery failures">
                <Table.Content>
                <Table.Header>
                  <Table.Column isRowHeader>Delivery</Table.Column>
                  <Table.Column>Subscription</Table.Column>
                  <Table.Column>Event</Table.Column>
                  <Table.Column>Status</Table.Column>
                  <Table.Column>Attempts</Table.Column>
                  <Table.Column>Last attempt</Table.Column>
                  <Table.Column>Error</Table.Column>
                </Table.Header>
                <Table.Body>
                  {deliveries.map((row) => (
                    <Table.Row key={row.id}>
                      <Table.Cell>
                        <span className="font-mono">{row.id}</span>
                      </Table.Cell>
                      <Table.Cell>
                        <span className="font-mono">{row.subscriptionId ?? '—'}</span>
                      </Table.Cell>
                      <Table.Cell>{row.event ?? '—'}</Table.Cell>
                      <Table.Cell>{row.status ?? '—'}</Table.Cell>
                      <Table.Cell>{row.attempts ?? '—'}</Table.Cell>
                      <Table.Cell>{formatLagosTime(row.lastAttemptAt) ?? '—'}</Table.Cell>
                      <Table.Cell>{row.error ?? '—'}</Table.Cell>
                    </Table.Row>
                  ))}
                </Table.Body>
                </Table.Content>
              </Table>
              <PaginationControls
                page={deliveryPage}
                onPageChange={(next) => setDeliveryPageNumber(next)}
                onPageSizeChange={(size) => {
                  setDeliveryPageSize(size)
                  setDeliveryPageNumber(1)
                }}
              />
            </>
          )}
        </Card.Content>
      </Card>
      ) : null}
    </>
  )
}
