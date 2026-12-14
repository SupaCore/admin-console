import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Alert, Button, Card, Input, ListBox, Select, Table } from '@heroui/react'
import {
  DataStateView,
  FilterBar,
  FilterField,
  PageHeader,
  PaginationControls,
  SectionTabs,
  stateForError,
  type DataState,
} from '../components/ui'
import RefreshBar from '../components/RefreshBar'
import {
  assignIncident,
  createIncident,
  fetchAlerts,
  fetchIncidents,
  fetchNotifications,
  newIdempotencyKey,
  type AlertItem,
  type IncidentItem,
  type NotificationLogItem,
  type PageInfo,
} from '../api'
import { formatLagosTime } from '../lib/money'

/**
 * A19 Alerts & incidents (`/alerts`) — Phase A4.
 *
 * Alerts: failed settlements, ledger discrepancies, liquidity shortages,
 * delayed events. E92 (alert list) is MISSING (B-25) — the page calls it
 * and renders the backend's honest 404 until it lands. Each alert links to
 * its settlement/ledger/reconciliation record where the backend returns one.
 *
 * Incidents (E93/E93a/E94, EXISTS): the incident lives in the
 * network-operations service; the BFF adds an assignment overlay
 * (owner/note/assignedBy/assignedAt, audited) and a derived severity (the
 * maximum severity of the incident's related alerts, or null). An alert
 * with no owner and no runbook is noise — assignment is part of the
 * contract, not a UI nicety. Incident runbooks: backend
 * `docs/admin-incident-runbooks.md` (B-31).
 *
 * Notification log (E95a, EXISTS, read-only): who was paged, by what
 * channel, with what severity. Severity → channel → recipients mapping is
 * in backend `docs/admin-alert-delivery.md` (B-31).
 */
type AlertsTab = 'alerts' | 'incidents' | 'notifications'

export default function Alerts() {
  const [activeTab, setActiveTab] = useState<AlertsTab>('alerts')
  const [state, setState] = useState<DataState>({ status: 'loading' })
  const [loading, setLoading] = useState(true)
  const [items, setItems] = useState<AlertItem[]>([])
  const [page, setPage] = useState<PageInfo>({ page: 1, pageSize: 25, totalItems: 0, totalPages: 0 })
  const [pageNumber, setPageNumber] = useState(1)
  const [pageSize, setPageSize] = useState(25)
  const [loaded, setLoaded] = useState(false)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [fetchMs, setFetchMs] = useState<number | null>(null)
  const [severityFilter, setSeverityFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')

  const load = useCallback(() => {
    const started = Date.now()
    setLoading(true)
    setState({ status: 'loading' })
    setLoaded(false)
    fetchAlerts(
      { severity: severityFilter || undefined, status: statusFilter || undefined },
      { page: pageNumber, pageSize },
    )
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
            title: 'No alerts',
            description: 'No alerts match these filters.',
          })
        } else {
          setState({ status: 'empty', title: '', description: '' })
        }
      })
      .catch((error: unknown) => {
        setLoading(false)
        setState(stateForError(error))
      })
  }, [severityFilter, statusFilter, pageNumber, pageSize])

  useEffect(() => {
    load()
  }, [load])

  // Incidents (E93) + assign (E94) + create-from-alert (E93a).
  const [incidents, setIncidents] = useState<IncidentItem[]>([])
  const [incidentPage, setIncidentPage] = useState<PageInfo>({ page: 1, pageSize: 25, totalItems: 0, totalPages: 0 })
  const [incidentPageNumber, setIncidentPageNumber] = useState(1)
  const [incidentPageSize, setIncidentPageSize] = useState(25)
  const [incidentState, setIncidentState] = useState<DataState>({ status: 'loading' })
  const [incidentLoaded, setIncidentLoaded] = useState(false)
  const [incidentStatusFilter, setIncidentStatusFilter] = useState('')
  const [assignTarget, setAssignTarget] = useState<IncidentItem | null>(null)
  const [ownerId, setOwnerId] = useState('')
  const [assignNote, setAssignNote] = useState('')
  const [assignState, setAssignState] = useState<DataState | null>(null)
  const [assignResult, setAssignResult] = useState<string | null>(null)

  const loadIncidents = useCallback(() => {
    setIncidentState({ status: 'loading' })
    setIncidentLoaded(false)
    fetchIncidents(
      { status: incidentStatusFilter || undefined },
      { page: incidentPageNumber, pageSize: incidentPageSize },
    )
      .then((result) => {
        setIncidents(result.items)
        setIncidentPage(result.page)
        setIncidentLoaded(true)
        if (result.items.length === 0) {
          setIncidentState({
            status: 'empty',
            title: 'No incidents',
            description: 'No incidents match these filters. Create one from an alert below.',
          })
        } else {
          setIncidentState({ status: 'empty', title: '', description: '' })
        }
      })
      .catch((error: unknown) => {
        setIncidentState(stateForError(error))
      })
  }, [incidentStatusFilter, incidentPageNumber, incidentPageSize])

  useEffect(() => {
    loadIncidents()
  }, [loadIncidents])

  const submitAssign = () => {
    if (!assignTarget || !ownerId.trim()) {
      setAssignState({ status: 'error', message: 'An owner ID is required.' })
      return
    }
    setAssignState({ status: 'loading' })
    assignIncident(
      assignTarget.id,
      { ownerId: ownerId.trim(), note: assignNote.trim() || undefined },
      { idempotencyKey: newIdempotencyKey() },
    )
      .then((updated) => {
        setAssignResult(`Incident ${updated.id} assigned to ${updated.owner ?? ownerId.trim()}.`)
        setAssignState(null)
        setAssignTarget(null)
        setOwnerId('')
        setAssignNote('')
        loadIncidents()
      })
      .catch((error: unknown) => {
        setAssignState(stateForError(error))
      })
  }

  // Create incident from an alert (E93a).
  const [createTitle, setCreateTitle] = useState('')
  const [createAlertId, setCreateAlertId] = useState('')
  const [createState, setCreateState] = useState<DataState | null>(null)
  const [createResult, setCreateResult] = useState<string | null>(null)

  const submitCreate = () => {
    if (!createTitle.trim()) {
      setCreateState({ status: 'error', message: 'A title is required.' })
      return
    }
    setCreateState({ status: 'loading' })
    createIncident(
      { title: createTitle.trim(), alertId: createAlertId.trim() || undefined },
      { idempotencyKey: newIdempotencyKey() },
    )
      .then((created) => {
        setCreateResult(`Incident ${created.id} created from alert ${createAlertId.trim() || '—'}.`)
        setCreateState(null)
        setCreateTitle('')
        setCreateAlertId('')
        loadIncidents()
      })
      .catch((error: unknown) => {
        setCreateState(stateForError(error))
      })
  }

  // Notification send log (E95a, read-only).
  const [notifications, setNotifications] = useState<NotificationLogItem[]>([])
  const [notificationPage, setNotificationPage] = useState<PageInfo>({ page: 1, pageSize: 25, totalItems: 0, totalPages: 0 })
  const [notificationPageNumber, setNotificationPageNumber] = useState(1)
  const [notificationPageSize, setNotificationPageSize] = useState(25)
  const [notificationState, setNotificationState] = useState<DataState>({ status: 'loading' })
  const [notificationLoaded, setNotificationLoaded] = useState(false)

  const loadNotifications = useCallback(() => {
    setNotificationState({ status: 'loading' })
    setNotificationLoaded(false)
    fetchNotifications({}, { page: notificationPageNumber, pageSize: notificationPageSize })
      .then((result) => {
        setNotifications(result.items)
        setNotificationPage(result.page)
        setNotificationLoaded(true)
        if (result.items.length === 0) {
          setNotificationState({
            status: 'empty',
            title: 'No notifications sent',
            description: 'The notification send log is empty for this page.',
          })
        } else {
          setNotificationState({ status: 'empty', title: '', description: '' })
        }
      })
      .catch((error: unknown) => {
        setNotificationState(stateForError(error))
      })
  }, [notificationPageNumber, notificationPageSize])

  useEffect(() => {
    loadNotifications()
  }, [loadNotifications])

  const hasData = loaded && items.length > 0

  const alertLink = (row: AlertItem): string | null => {
    if (row.settlementId) return `/settlements/${encodeURIComponent(row.settlementId)}`
    if (row.ledgerJournalId) return `/ledger/journals/${encodeURIComponent(row.ledgerJournalId)}`
    if (row.reconciliationId) return `/reconciliation`
    return null
  }

  return (
    <>
      <PageHeader
        title="Alerts & incidents"
        description="Failed settlements, ledger discrepancies, liquidity shortages, delayed events — with an incident log carrying status and owner, and the notification send log."
      />
      <RefreshBar lastUpdated={lastUpdated} fetchMs={fetchMs} loading={loading} onRefresh={load} />

      <SectionTabs
        tabs={[
          { id: 'alerts', label: 'Alerts', count: page.totalItems > 0 ? page.totalItems : undefined },
          { id: 'incidents', label: 'Incidents', count: incidentPage.totalItems > 0 ? incidentPage.totalItems : undefined },
          { id: 'notifications', label: 'Notifications' },
        ]}
        activeId={activeTab}
        onChange={(id) => setActiveTab(id as AlertsTab)}
      />

      {activeTab === 'alerts' ? (
      <>
      <FilterBar>
          <FilterField label="Severity">
            <Select
              aria-label="Severity filter"
              selectedKey={severityFilter}
              onSelectionChange={(key) => setSeverityFilter(key == null ? '' : String(key))}
            >
              <Select.Trigger>
                <Select.Value />
                <Select.Indicator />
              </Select.Trigger>
              <Select.Popover>
                <ListBox>
                  {['', 'Critical', 'Major', 'Warning', 'Info'].map((s) => (
                    <ListBox.Item key={s} id={s}>
                      {s === '' ? 'All severities' : s}
                    </ListBox.Item>
                  ))}
                </ListBox>
              </Select.Popover>
            </Select>
          </FilterField>
          <FilterField label="Status">
            <Select
              aria-label="Status filter"
              selectedKey={statusFilter}
              onSelectionChange={(key) => setStatusFilter(key == null ? '' : String(key))}
            >
              <Select.Trigger>
                <Select.Value />
                <Select.Indicator />
              </Select.Trigger>
              <Select.Popover>
                <ListBox>
                  {['', 'open', 'acknowledged', 'resolved'].map((s) => (
                    <ListBox.Item key={s} id={s}>
                      {s === '' ? 'All statuses' : s}
                    </ListBox.Item>
                  ))}
                </ListBox>
              </Select.Popover>
            </Select>
          </FilterField>
      </FilterBar>

      {loading ? (
        <DataStateView state={{ status: 'loading' }} />
      ) : !hasData ? (
        <DataStateView state={state} onRetry={load} />
      ) : null}

      {hasData ? (
        <>
          <Table aria-label="Alerts">
            <Table.Content>
            <Table.Header>
              <Table.Column isRowHeader>Alert</Table.Column>
              <Table.Column>Severity</Table.Column>
              <Table.Column>Status</Table.Column>
              <Table.Column>Source</Table.Column>
              <Table.Column>Message</Table.Column>
              <Table.Column>Linked record</Table.Column>
              <Table.Column>Created</Table.Column>
            </Table.Header>
            <Table.Body>
              {items.map((row) => {
                const link = alertLink(row)
                return (
                  <Table.Row key={row.id}>
                    <Table.Cell>
                      <span className="font-mono">{row.id}</span>
                    </Table.Cell>
                    <Table.Cell>{row.severity ?? '—'}</Table.Cell>
                    <Table.Cell>{row.status ?? '—'}</Table.Cell>
                    <Table.Cell>{row.source ?? '—'}</Table.Cell>
                    <Table.Cell>{row.title ?? row.message ?? '—'}</Table.Cell>
                    <Table.Cell>
                      {link ? (
                        <Link className="font-mono text-accent underline" to={link}>
                          Open record
                        </Link>
                      ) : (
                        '—'
                      )}
                    </Table.Cell>
                    <Table.Cell>{formatLagosTime(row.createdAt) ?? '—'}</Table.Cell>
                  </Table.Row>
                )
              })}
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
        </>
      ) : null}
      </>
      ) : null}

      {activeTab === 'incidents' ? (
      <>
      <Card className="mb-4 border border-line bg-canvas-elevated">
        <Card.Header>
          <Card.Title>Incidents (E93)</Card.Title>
        </Card.Header>
        <Card.Content className="flex flex-col gap-3">
          <p className="text-sm text-fg-muted">
            Severity is derived — the maximum severity of the incident&apos;s related alerts
            (Critical &gt; Major &gt; Warning &gt; Info), or null when it has no related alerts.
            Runbooks: backend <span className="font-mono">docs/admin-incident-runbooks.md</span>.
          </p>
          <label className="flex max-w-xs flex-col gap-1 text-sm text-fg-muted">
            Status
            <Select
              aria-label="Incident status filter"
              selectedKey={incidentStatusFilter}
              onSelectionChange={(key) => setIncidentStatusFilter(key == null ? '' : String(key))}
            >
              <Select.Trigger>
                <Select.Value />
                <Select.Indicator />
              </Select.Trigger>
              <Select.Popover>
                <ListBox>
                  {['', 'open', 'acknowledged', 'resolved', 'closed'].map((s) => (
                    <ListBox.Item key={s} id={s}>
                      {s === '' ? 'All statuses' : s}
                    </ListBox.Item>
                  ))}
                </ListBox>
              </Select.Popover>
            </Select>
          </label>
          {incidentState.status === 'loading' || !incidentLoaded ? (
            <DataStateView state={incidentState} onRetry={loadIncidents} />
          ) : incidents.length === 0 ? (
            <DataStateView state={incidentState} onRetry={loadIncidents} />
          ) : (
            <>
              <Table aria-label="Incidents">
                <Table.Content>
                <Table.Header>
                  <Table.Column isRowHeader>Incident</Table.Column>
                  <Table.Column>Title</Table.Column>
                  <Table.Column>Status</Table.Column>
                  <Table.Column>Severity</Table.Column>
                  <Table.Column>Owner</Table.Column>
                  <Table.Column>Assigned by</Table.Column>
                  <Table.Column>Created</Table.Column>
                  <Table.Column>Assign</Table.Column>
                </Table.Header>
                <Table.Body>
                  {incidents.map((row) => (
                    <Table.Row key={row.id}>
                      <Table.Cell>
                        <span className="font-mono">{row.id}</span>
                      </Table.Cell>
                      <Table.Cell>{row.title ?? '—'}</Table.Cell>
                      <Table.Cell>{row.status ?? '—'}</Table.Cell>
                      <Table.Cell>{row.severity ?? 'unavailable'}</Table.Cell>
                      <Table.Cell>{row.owner ?? <span className="text-fg-muted">unassigned</span>}</Table.Cell>
                      <Table.Cell>{row.assignedBy ?? '—'}</Table.Cell>
                      <Table.Cell>{formatLagosTime(row.createdAt) ?? '—'}</Table.Cell>
                      <Table.Cell>
                        <Button variant="secondary" size="sm" onPress={() => setAssignTarget(row)}>
                          Assign
                        </Button>
                      </Table.Cell>
                    </Table.Row>
                  ))}
                </Table.Body>
                </Table.Content>
              </Table>
              <PaginationControls
                page={incidentPage}
                onPageChange={(next) => setIncidentPageNumber(next)}
                onPageSizeChange={(size) => {
                  setIncidentPageSize(size)
                  setIncidentPageNumber(1)
                }}
              />
            </>
          )}
          {assignTarget ? (
            <div className="flex flex-col gap-2 border-t border-line pt-3">
              <p className="text-sm">
                Assign incident <span className="font-mono">{assignTarget.id}</span> — an alert with
                no owner and no runbook is noise; assignment is part of the contract.
              </p>
              <div className="grid gap-3 md:grid-cols-2">
                <label className="flex flex-col gap-1 text-sm text-fg-muted">
                  Owner ID
                  <Input aria-label="Incident owner ID" value={ownerId} onChange={(e) => setOwnerId(e.target.value)} placeholder="owner user id" />
                </label>
                <label className="flex flex-col gap-1 text-sm text-fg-muted">
                  Note (optional)
                  <Input aria-label="Assignment note" value={assignNote} onChange={(e) => setAssignNote(e.target.value)} placeholder="note" />
                </label>
              </div>
              <div className="flex gap-2">
                <Button variant="primary" size="sm" onPress={submitAssign}>
                  Save assignment
                </Button>
                <Button variant="secondary" size="sm" onPress={() => setAssignTarget(null)}>
                  Cancel
                </Button>
              </div>
              {assignState ? <DataStateView state={assignState} /> : null}
            </div>
          ) : null}
          {assignResult ? <p className="text-sm text-fg">{assignResult}</p> : null}
        </Card.Content>
      </Card>

      <Card className="mb-4 border border-line bg-canvas-elevated">
        <Card.Header>
          <Card.Title>Create an incident from an alert (E93a)</Card.Title>
        </Card.Header>
        <Card.Content className="flex flex-col gap-3">
          <div className="grid gap-3 md:grid-cols-2">
            <label className="flex flex-col gap-1 text-sm text-fg-muted">
              Title
              <Input aria-label="Incident title" value={createTitle} onChange={(e) => setCreateTitle(e.target.value)} placeholder="e.g. Settlement st_9 failed at Rail dispatch" />
            </label>
            <label className="flex flex-col gap-1 text-sm text-fg-muted">
              Alert ID (optional)
              <Input aria-label="Alert ID" value={createAlertId} onChange={(e) => setCreateAlertId(e.target.value)} placeholder="alert id" />
            </label>
          </div>
          <div>
            <Button variant="primary" size="sm" onPress={submitCreate}>
              Create incident
            </Button>
          </div>
          {createState ? <DataStateView state={createState} /> : null}
          {createResult ? <p className="text-sm text-fg">{createResult}</p> : null}
        </Card.Content>
      </Card>
      </>
      ) : null}

      {activeTab === 'notifications' ? (
      <>
      <Card className="mb-4 border border-line bg-canvas-elevated">
        <Card.Header>
          <Card.Title>Notification send log (E95a — read-only)</Card.Title>
        </Card.Header>
        <Card.Content className="flex flex-col gap-3">
          <p className="text-sm text-fg-muted">
            Who was paged, by what channel, with what severity. Severity → channel → recipients is
            documented in backend <span className="font-mono">docs/admin-alert-delivery.md</span>.
          </p>
          {notificationState.status === 'loading' || !notificationLoaded ? (
            <DataStateView state={notificationState} onRetry={loadNotifications} />
          ) : notifications.length === 0 ? (
            <DataStateView state={notificationState} onRetry={loadNotifications} />
          ) : (
            <>
              <Table aria-label="Notification send log">
                <Table.Content>
                <Table.Header>
                  <Table.Column isRowHeader>Notification</Table.Column>
                  <Table.Column>Category</Table.Column>
                  <Table.Column>Channel</Table.Column>
                  <Table.Column>Severity</Table.Column>
                  <Table.Column>Status</Table.Column>
                  <Table.Column>Recipient</Table.Column>
                  <Table.Column>Sent</Table.Column>
                </Table.Header>
                <Table.Body>
                  {notifications.map((row) => (
                    <Table.Row key={row.id}>
                      <Table.Cell>
                        <span className="font-mono">{row.id}</span>
                      </Table.Cell>
                      <Table.Cell>{row.category ?? '—'}</Table.Cell>
                      <Table.Cell>{row.channel ?? '—'}</Table.Cell>
                      <Table.Cell>{row.severity ?? '—'}</Table.Cell>
                      <Table.Cell>{row.status ?? '—'}</Table.Cell>
                      <Table.Cell>{row.recipient ?? '—'}</Table.Cell>
                      <Table.Cell>{formatLagosTime(row.createdAt) ?? '—'}</Table.Cell>
                    </Table.Row>
                  ))}
                </Table.Body>
                </Table.Content>
              </Table>
              <PaginationControls
                page={notificationPage}
                onPageChange={(next) => setNotificationPageNumber(next)}
                onPageSizeChange={(size) => {
                  setNotificationPageSize(size)
                  setNotificationPageNumber(1)
                }}
              />
            </>
          )}
        </Card.Content>
      </Card>
      <Alert>
        <Alert.Indicator />
        <Alert.Content>
          <Alert.Title>On-call escalation</Alert.Title>
          <Alert.Description>
            Per-institution on-call contacts and acknowledgement timers (P1 5m/10m, P2 15m/30m,
            P3 4h/next business day) are managed on the{' '}
            <Link className="text-accent underline" to="/oncall">
              On-call escalation
            </Link>{' '}
            page. Page delivery is recorded but not yet sent — see the banner there. The log above
            shows what was actually sent, never a presumed recipient.
          </Alert.Description>
        </Alert.Content>
      </Alert>
      </>
      ) : null}
    </>
  )
}
