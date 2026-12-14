import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Alert, Button, Card, Input, Table } from '@heroui/react'
import {
  DataStateView,
  PageHeader,
  PaginationControls,
  SectionTabs,
  StatusBadge,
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
import { plainEventType, plainServiceName, shortId } from './wave5-plain'

/**
 * Events (`/events`) — Wave 5.
 *
 * Failed events that never reached reconciliation (a money risk,
 * not a log line), messages waiting to be processed, cross-border
 * messaging state, and webhook delivery failures. Replaying a
 * failed event needs a second person's approval and can only run
 * once per approval. A count the backend cannot read shows as
 * unavailable — never a fabricated zero.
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
            title: 'No failed events',
            description: 'Every event has reached reconciliation — nothing is stuck on this page.',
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
          `Replay requested (request ${shortId(created.approvalId)}, ${created.status.toLowerCase()}). A different person must approve it in the approvals queue before anything replays.`,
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
        title="Events"
        description="Failed events, messages waiting to be processed, cross-border messaging, and webhook failures."
      />
      <RefreshBar lastUpdated={lastUpdated} fetchMs={fetchMs} loading={loading} onRefresh={load} />

      <SectionTabs
        tabs={[
          { id: 'outbox', label: 'Failed events' },
          { id: 'messaging', label: 'Messages waiting' },
          { id: 'webhooks', label: 'Webhook failures' },
        ]}
        activeId={activeTab}
        onChange={(id) => setActiveTab(id as EventsTab)}
      />

      {activeTab === 'outbox' ? (
      <>
      {replayTarget ? (
        <Card className="mb-4 border border-line bg-canvas-elevated">
          <Card.Header>
            <Card.Title>Request replay — {plainEventType(replayTarget.eventType)}</Card.Title>
          </Card.Header>
          <Card.Content className="flex flex-col gap-3">
            <Alert>
              <Alert.Indicator />
              <Alert.Content>
                <Alert.Title>Dual control — a replay re-publishes an event</Alert.Title>
                <Alert.Description>
                  Reconciliation may already have handled this event. Your request goes to the
                  approvals queue and a different person must approve it. One approval replays
                  once — it can never double-run.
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
          <Table aria-label="Failed events">
            <Table.Content>
            <Table.Header>
              <Table.Column isRowHeader>Event</Table.Column>
              <Table.Column>Linked settlement</Table.Column>
              <Table.Column>Why it failed</Table.Column>
              <Table.Column>Attempts</Table.Column>
              <Table.Column>Failed since</Table.Column>
              <Table.Column>Replay</Table.Column>
            </Table.Header>
            <Table.Body>
              {items.map((row) => (
                <Table.Row key={row.id}>
                  <Table.Cell>
                    {plainEventType(row.eventType)}
                    <span className="block text-xs text-fg-muted">
                      Ref <span className="font-mono">{shortId(row.id)}</span>
                      {row.status ? <> · <StatusBadge status={row.status} /></> : null}
                    </span>
                  </Table.Cell>
                  <Table.Cell>
                    {row.settlementId ? (
                      <Link className="font-mono text-accent underline" to={`/settlements/${encodeURIComponent(row.settlementId)}`}>
                        {shortId(row.settlementId)}
                      </Link>
                    ) : (
                      '—'
                    )}
                  </Table.Cell>
                  <Table.Cell>{row.lastError || 'No error recorded'}</Table.Cell>
                  <Table.Cell>{row.attempts ?? '—'}</Table.Cell>
                  <Table.Cell>{formatLagosTime(row.deadLetteredAt ?? row.createdAt) ?? '—'}</Table.Cell>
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
          <Card.Title>Messages waiting &amp; cross-border messaging</Card.Title>
        </Card.Header>
        <Card.Content className="flex flex-col gap-3">
          {messagingState.status === 'loading' || messaging === null ? (
            <DataStateView state={messagingState} onRetry={loadMessaging} />
          ) : (
            <>
              {messaging.kafkaLag ? (
                <>
                  <p className="text-sm">
                    Messages waiting to be processed:{' '}
                    <strong>
                      {messaging.kafkaLag.totals?.lagMessages === null ||
                      messaging.kafkaLag.totals?.lagMessages === undefined
                        ? 'unavailable'
                        : messaging.kafkaLag.totals.lagMessages.toLocaleString('en-GB')}
                    </strong>
                    {messaging.kafkaLag.totals?.unknownPartitions
                      ? ` (${messaging.kafkaLag.totals.unknownPartitions} partition(s) unknown)`
                      : ''}
                  </p>
                  {(messaging.kafkaLag.partitions ?? []).length > 0 ? (
                    <Table aria-label="Messages waiting by consumer">
                      <Table.Content>
                      <Table.Header>
                        <Table.Column isRowHeader>Consumer</Table.Column>
                        <Table.Column>Topic</Table.Column>
                        <Table.Column>Messages waiting</Table.Column>
                      </Table.Header>
                      <Table.Body>
                        {(messaging.kafkaLag.partitions ?? []).map((part, index) => (
                          <Table.Row key={`${part.group ?? ''}-${part.topic ?? ''}-${part.partition ?? index}`}>
                            <Table.Cell>{part.group ? plainServiceName(part.group) : '—'}</Table.Cell>
                            <Table.Cell>{part.topic ?? '—'}</Table.Cell>
                            <Table.Cell>
                              {part.unknown || part.lagMessages === null || part.lagMessages === undefined
                                ? 'unknown'
                                : part.lagMessages.toLocaleString('en-GB')}
                            </Table.Cell>
                          </Table.Row>
                        ))}
                      </Table.Body>
                      </Table.Content>
                    </Table>
                  ) : null}
                </>
              ) : (
                <p className="text-sm">
                  Messages waiting: <strong>unavailable</strong> — the count could not be read.
                  That is not the same as zero waiting.
                </p>
              )}
              <p className="text-sm text-fg-muted">
                Cross-border adapters:{' '}
                {adapters.length === 0
                  ? 'none returned.'
                  : `${adapters.length} returned by the messaging gateway.`}{' '}
                Federation delivery:{' '}
                {messaging.federationDelivery ? 'reported.' : 'unavailable.'}
              </p>
            </>
          )}
        </Card.Content>
      </Card>
      ) : null}

      {activeTab === 'webhooks' ? (
      <Card className="mb-4 border border-line bg-canvas-elevated">
        <Card.Header>
          <Card.Title>Webhook delivery failures</Card.Title>
        </Card.Header>
        <Card.Content className="flex flex-col gap-3">
          <p className="text-sm text-fg-muted">
            Failed deliveries only. Webhook subscriptions are managed in the Developer Portal,
            not here.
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
                  <Table.Column isRowHeader>Event</Table.Column>
                  <Table.Column>Status</Table.Column>
                  <Table.Column>Attempts</Table.Column>
                  <Table.Column>Next retry</Table.Column>
                  <Table.Column>Error</Table.Column>
                </Table.Header>
                <Table.Body>
                  {deliveries.map((row) => (
                    <Table.Row key={row.id}>
                      <Table.Cell>
                        {plainEventType(row.eventType)}
                        <span className="block text-xs text-fg-muted">
                          Ref <span className="font-mono">{shortId(row.id)}</span>
                          {row.subscriptionId ? (
                            <> · Subscription <span className="font-mono">{shortId(row.subscriptionId)}</span></>
                          ) : null}
                        </span>
                      </Table.Cell>
                      <Table.Cell>
                        {row.status ? <StatusBadge status={row.status} /> : '—'}
                        {row.responseCode ? (
                          <span className="block text-xs text-fg-muted">HTTP {row.responseCode}</span>
                        ) : null}
                      </Table.Cell>
                      <Table.Cell>{row.attemptCount ?? '—'}</Table.Cell>
                      <Table.Cell>{formatLagosTime(row.nextRetryAt) ?? '—'}</Table.Cell>
                      <Table.Cell>{row.errorMessage || 'No error recorded'}</Table.Cell>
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
