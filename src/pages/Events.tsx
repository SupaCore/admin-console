import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Alert, Button, Input } from '@heroui/react'
import {
  DataStateView,
  PageHeader,
  PaginationControls,
  SectionTabs,
  StatusBadge,
  stateForError,
  type DataState,
  FilterBar,
  FilterField,
  LedgerSection,
  LedgerTable,
  MetricCard,
  MetricsRow,
  Modal,
  SkeletonTable,
} from '../components/ui'
import { RoleGate } from '../auth/session-context'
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
import { plainEventType, plainServiceName } from './wave5-plain'
import { canonicalLabel } from '../lib/labels'

/**
 * Backend error text in plain words: no broker/queue terms, no
 * host names, no UUIDs, no snake_case.
 */
function plainError(value: string | null | undefined): string {
  const text = (value ?? '').trim()
  if (!text) return 'No error recorded'
  const cleaned = text
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '')
    .replace(/could not resolve [^\s:]+:\d+/gi, 'the message service could not be reached')
    .replace(/\bkafka\b[^\s]*/gi, 'message service')
    .replace(/\b[a-z0-9-]+:\d{2,5}\b/gi, 'message service')
    .replace(/dead[- ]letter(ed)?/gi, 'failed')
    .replace(/\bpartitions?\b/gi, 'message groups')
    .replace(/\bconsumers?\b/gi, 'service')
    .replace(/\btopics?\b/gi, 'event type')
    .replace(/\bbroker\b/gi, 'message service')
    .replace(/\b[a-z][a-z0-9]*(?:\.[a-z][a-z0-9_]*)+\b/g, (token) => plainEventType(token))
    .replace(/\b[a-z]+(?:_[a-z]+)+\b/g, (token) => token.replace(/_/g, ' '))
    .replace(/\s+/g, ' ')
    .trim()
  return cleaned ? cleaned.charAt(0).toUpperCase() + cleaned.slice(1) : 'No error recorded'
}
function plainEventStatus(status: string | null | undefined): string {
  const k = (status ?? '').trim().toLowerCase()
  if (['dead_letter','dead_lettered','dead','failed'].includes(k)) return 'Failed'
  if (['pending','queued','retrying'].includes(k)) return 'Waiting to retry'
  if (['delivered','success','succeeded'].includes(k)) return 'Delivered'
  return canonicalLabel(k, 'Status not reported')
}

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
  const [search, setSearch] = useState('')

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
            description: 'Nothing is stuck.',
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
          `Replay requested (${canonicalLabel(created.status.toLowerCase())}). A different person must approve it before anything replays.`,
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
      />
      <RefreshBar lastUpdated={lastUpdated} fetchMs={fetchMs} loading={loading} onRefresh={() => { load(); loadMessaging(); loadDeliveries() }} />

      <MetricsRow>
        <MetricCard label="Failed events" value={loaded ? page.totalItems : '—'} hint="All pages" />
        <MetricCard label="Failed events on this page" value={loaded ? items.length : '—'} />
        <MetricCard label="Webhook failures" value={deliveryLoaded ? deliveryPage.totalItems : '—'} hint="All pages" />
        <MetricCard label="Messages waiting" value={messaging?.kafkaLag?.totals?.lagMessages ?? '—'} hint={messaging?.kafkaLag?.totals?.lagMessages == null ? 'Could not be read' : undefined} />
      </MetricsRow>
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
      <FilterBar>
        <FilterField label="Search events by name">
          <Input aria-label="Search events" placeholder="Event, error or status" value={search} onChange={(e) => setSearch(e.target.value)} />
        </FilterField>
      </FilterBar>
      {replayTarget ? (
        <Modal open title={`Request replay — ${plainEventType(replayTarget.eventType)}`} eyebrow="Dual-control filing" onClose={() => setReplayTarget(null)}>
<div className="flex flex-col gap-3">
            <Alert>
              <Alert.Indicator />
              <Alert.Content>
                <Alert.Title>Needs a second person's approval</Alert.Title>
                <Alert.Description>
                  Reconciliation may already have handled this event. One approval replays once.
                </Alert.Description>
              </Alert.Content>
            </Alert>
            <label className="flex flex-col gap-1 text-sm text-fg-muted">
              Reason (required)
              <Input aria-label="Replay reason" value={replayReason} onChange={(e) => setReplayReason(e.target.value)} placeholder="Why replay this event?" />
            </label>
            <div className="flex gap-2">
              <Button variant="primary" size="sm" isDisabled={!replayReason.trim()} onPress={submitReplay}>
                Request replay
              </Button>
              <Button variant="secondary" size="sm" onPress={() => setReplayTarget(null)}>
                Cancel
              </Button>
            </div>
            {replayState ? <DataStateView state={replayState} /> : null}
          </div>
        </Modal>
      ) : null}
      {replayResult ? <p className="mb-4 text-sm text-fg">{replayResult}</p> : null}

      {loading ? (
        <SkeletonTable cols={6} />
      ) : !hasData ? (
        <DataStateView state={state} onRetry={load} />
      ) : null}

      {hasData ? (
        <>
          {(() => {
            const oldest = items
              .map((row) => row.deadLetteredAt ?? row.createdAt)
              .filter(Boolean)
              .sort()[0]
            const days = oldest ? Math.floor((Date.now() - new Date(oldest).getTime()) / 86_400_000) : 0
            return days >= 7 ? (
              <p className="mb-2 text-sm font-medium text-danger-text" role="alert">
Oldest failed event: {formatLagosTime(oldest)} ({days} days ago) — check before replaying.
              </p>
            ) : null
          })()}
          <LedgerTable label="Failed events">
            <thead>
<tr>
              <th scope="col">Event</th>
              <th scope="col">Linked settlement</th>
              <th scope="col">Source</th>
              <th scope="col">Why it failed</th>
              <th scope="col">Attempts</th>
              <th scope="col">Failed since</th>
              <th scope="col">Replay</th>
            </tr>
</thead>
            <tbody>
              {items.length > 0 && items.every((row) => search.trim() && ![plainEventType(row.eventType), row.lastError, row.status].filter(Boolean).join(' ').toLowerCase().includes(search.trim().toLowerCase())) ? (
                <tr><td colSpan={7} className="py-6 text-center text-sm text-fg-muted">
                  No failed events match your search.{' '}
                  <button type="button" className="font-semibold text-accent underline" onClick={() => setSearch('')}>Clear search</button>
                </td></tr>
              ) : null}
              {items.filter((row) => !search.trim() || [plainEventType(row.eventType), row.lastError, row.status].filter(Boolean).join(' ').toLowerCase().includes(search.trim().toLowerCase())).map((row) => (
                <tr key={row.id}>
                  <td>
                    {plainEventType(row.eventType)}
                    {row.status ? <span className="block text-xs text-fg-muted"><StatusBadge status={row.status}>{plainEventStatus(row.status)}</StatusBadge></span> : null}
                  </td>
                  <td>
                    {row.settlementId ? (
                      <Link className="text-accent underline" to={`/settlements/${encodeURIComponent(row.settlementId)}`}>
                        View settlement
                      </Link>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td>{row.eventType?.split('.')[0] ? plainServiceName(row.eventType.split('.')[0]) : 'Not recorded'}</td>
                  <td>{plainError(row.lastError)}</td>
                  <td>{row.attempts ?? '—'}</td>
                  <td>
                    {formatLagosTime(row.deadLetteredAt ?? row.createdAt) ?? 'Not recorded'}
                    {(() => {
                      const at = row.deadLetteredAt ?? row.createdAt
                      const days = at ? Math.floor((Date.now() - new Date(at).getTime()) / 86_400_000) : 0
                      return days >= 7 ? <span className="block text-xs font-semibold text-danger-text">Stale — {days} days old</span> : null
                    })()}
                  </td>
                  <td>
                    <RoleGate action="mutate">
                      <Button variant="secondary" size="sm" onPress={() => setReplayTarget(row)}>
                        Request replay
                      </Button>
                    </RoleGate>
                  </td>
                </tr>
              ))}
            </tbody>
          </LedgerTable>
          <PaginationControls
            page={page}
            onPageChange={(next) => setPageNumber(next)}
            onPageSizeChange={(size) => {
              setPageSize(size)
              setPageNumber(1)
            }}
          />
        </>
      ) : null}
      </>
      ) : null}

      {activeTab === 'messaging' ? (
      <LedgerSection className="mb-4" title={<>Messages waiting &amp; cross-border messaging</>}>
<div className="flex flex-col gap-3">
          {messagingState.status === 'loading' || messaging === null ? (
            <DataStateView state={messagingState} onRetry={loadMessaging} />
          ) : (
            <>
              {messaging.kafkaLag ? (
                <>
                  <p className="text-sm">
                    Messages waiting:{' '}
                    <strong>
                      {messaging.kafkaLag.totals?.lagMessages === null ||
                      messaging.kafkaLag.totals?.lagMessages === undefined
                        ? 'could not be read'
                        : messaging.kafkaLag.totals.lagMessages.toLocaleString('en-GB')}
                    </strong>
                    {messaging.kafkaLag.totals?.unknownPartitions
                      ? ' (some message groups could not be read)'
                      : ''}
                  </p>
                  {(messaging.kafkaLag.partitions ?? []).length > 0 ? (
                    <LedgerTable label="Messages waiting by service">
                      <thead>
<tr>
                        <th scope="col">Service</th>
                        <th scope="col">Event type</th>
                        <th scope="col">Messages waiting</th>
                      </tr>
</thead>
                      <tbody>
                        {(messaging.kafkaLag.partitions ?? []).map((part, index) => (
                          <tr key={`${part.group ?? ''}-${part.topic ?? ''}-${part.partition ?? index}`}>
                            <td>{part.group ? plainServiceName(part.group) : '—'}</td>
                            <td>{part.topic ? plainEventType(part.topic) : '—'}</td>
                            <td>
                              {part.unknown || part.lagMessages === null || part.lagMessages === undefined
                                ? 'Could not be read'
                                : part.lagMessages.toLocaleString('en-GB')}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </LedgerTable>
                  ) : null}
                </>
              ) : (
<p className="text-sm">Messages waiting could not be read.</p>
              )}
              <p className="text-sm text-fg-muted">
                Cross-border connections: {adapters.length} · Cross-border delivery:{' '}
                {messaging.federationDelivery ? 'reported' : 'not reported'}
              </p>
            </>
          )}
        </div>
      </LedgerSection>
      ) : null}

      {activeTab === 'webhooks' ? (
      <LedgerSection className="mb-4" title={<>Webhook delivery failures</>}>
<div className="flex flex-col gap-3">
          {deliveryState.status === 'loading' || !deliveryLoaded ? (
            <DataStateView state={deliveryState} onRetry={loadDeliveries} />
          ) : deliveries.length === 0 ? (
            <DataStateView state={deliveryState} onRetry={loadDeliveries} />
          ) : (
            <>
              <LedgerTable label="Webhook delivery failures">
                <thead>
<tr>
                  <th scope="col">Event</th>
                  <th scope="col">Status</th>
                  <th scope="col">Attempts</th>
                  <th scope="col">Next retry</th>
                  <th scope="col">Error</th>
                </tr>
</thead>
                <tbody>
                  {deliveries.map((row) => (
                    <tr key={row.id}>
                      <td>
                        {plainEventType(row.eventType)}

                      </td>
                      <td>
                        {row.status ? <StatusBadge status={row.status}>{plainEventStatus(row.status)}</StatusBadge> : 'Status not reported'}
                        {row.responseCode ? (
                          <span className="block text-xs text-fg-muted">Server replied {row.responseCode}</span>
                        ) : null}
                      </td>
                      <td>{row.attemptCount ?? '—'}</td>
                      <td>{formatLagosTime(row.nextRetryAt) ?? '—'}</td>
                      <td>{plainError(row.errorMessage)}</td>
                    </tr>
                  ))}
                </tbody>
              </LedgerTable>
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
        </div>
      </LedgerSection>
      ) : null}
    </>
  )
}
