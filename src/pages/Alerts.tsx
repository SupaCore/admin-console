import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Alert, Button, Input } from '@heroui/react'
import { ListBox, Select } from '../components/ui/Select'
import {
  DataStateView,
  FilterBar,
  FilterField,
  PageHeader,
  PaginationControls,
  SectionTabs,
  StatusBadge,
  stateForError,
  type DataState,
  LedgerSection,
  LedgerTable,
  MetricCard,
  MetricsRow,
  Modal,
  SkeletonTable,
  CopyableRef,
} from '../components/ui'
import { RoleGate } from '../auth/session-context'
import RefreshBar from '../components/RefreshBar'
import {
  acknowledgeAlert,
  assignIncident,
  createIncident,
  fetchAlerts,
  fetchIncidents,
  fetchNotifications,
  newIdempotencyKey,
  resolveAlert,
  retryNotification,
  sendManualNotification,
  type AlertItem,
  type IncidentItem,
  type NotificationLogItem,
  type ListSummary,
  type PageInfo,
} from '../api'
import { formatLagosTime } from '../lib/money'
import { groupCount, isOpenAlert, scopedCount, summaryCount } from '../lib/summaryCounts'
import { cleanText, isValidEmail, maskPii, plainActor, plainEventType, plainServiceName, shortId, useInstitutionNames, useInstitutionOptions } from './wave5-plain'
import { canonicalLabel } from '../lib/labels'
import { dedupeBy } from '../lib/dedupe'

/**
 * Alerts, incidents & notifications (`/alerts`) — Wave 5.
 *
 * Alerts can be acknowledged (someone is on it) and resolved.
 * Incidents carry an owner — an alert with no owner is noise.
 * Notifications shows who was actually sent what, lets an operator
 * send a manual operational/institutional message (recipient
 * validated, reason recorded, delivery tracked by the backend),
 * and retry a failed delivery. System categories (settlement,
 * compliance, …) can never be fabricated by hand.
 */
type AlertsTab = 'alerts' | 'incidents' | 'notifications'

const UUID_IN_TEXT = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi

/**
 * Backend free text (alert/incident title + detail, notification
 * subject) in plain language (rewalk23 defect 12): a JSON blob is
 * never dumped on screen — its human message field is used when it
 * has one, otherwise the blob is omitted rather than shown raw;
 * UUIDs become short refs; snake_case words become plain words
 * (short codes like st_9 stay, they are references, not prose).
 * Returns null when there is nothing plain to show.
 */
function plainRecordText(value: string | null | undefined): string | null {
  let text = cleanText(value)
  if (!text) return null
  if (/^[{[]/.test(text)) {
    try {
      const parsed: unknown = JSON.parse(text)
      const record =
        parsed && typeof parsed === 'object' && !Array.isArray(parsed)
          ? (parsed as Record<string, unknown>)
          : null
      const message = record
        ? [record.message, record.detail, record.reason, record.error, record.title]
            .map((v) => cleanText(v))
            .find(Boolean)
        : null
      if (!message) return null
      text = message
    } catch {
      return null
    }
  }
  return maskPii(
    text
      .replace(UUID_IN_TEXT, (id) => `(ref ${shortId(id)})`)
      .replace(/\b[a-z]+(?:_[a-z]+)+\b/g, (token) => token.replace(/_/g, ' ')),
  )
}

/** Plain label for a category/channel/status code, e.g. settlement-failure. */
function plainCodeLabel(value: string | null | undefined, fallback = 'Not reported'): string {
  const text = cleanText(value)
  if (!text) return fallback
  if (text.toLowerCase() === 'sms') return 'SMS'
  return canonicalLabel(text, fallback)
}

export default function Alerts() {
  const institutionName = useInstitutionNames()
  const institutionOptions = useInstitutionOptions()
  const [activeTab, setActiveTab] = useState<AlertsTab>('alerts')
  const [state, setState] = useState<DataState>({ status: 'loading' })
  const [loading, setLoading] = useState(true)
  const [items, setItems] = useState<AlertItem[]>([])
  const [listSummary, setListSummary] = useState<ListSummary | undefined>(undefined)
  const [page, setPage] = useState<PageInfo>({ page: 1, pageSize: 25, totalItems: 0, totalPages: 0 })
  const [pageNumber, setPageNumber] = useState(1)
  const [pageSize, setPageSize] = useState(25)
  const [loaded, setLoaded] = useState(false)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [fetchMs, setFetchMs] = useState<number | null>(null)
  const [severityFilter, setSeverityFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [search, setSearch] = useState('')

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
        setListSummary(result.meta?.summary)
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

  // Acknowledge / resolve one alert.
  const [alertBusy, setAlertBusy] = useState<{ id: string; action: 'ack' | 'resolve' } | null>(null)
  const [alertActionResult, setAlertActionResult] = useState<string | null>(null)
  const [alertActionState, setAlertActionState] = useState<DataState | null>(null)

  const actOnAlert = (row: AlertItem, action: 'ack' | 'resolve', groupedCount = 1) => {
    setAlertBusy({ id: row.id, action })
    setAlertActionResult(null)
    setAlertActionState(null)
    const call = action === 'ack' ? acknowledgeAlert : resolveAlert
    call(row.id, { idempotencyKey: newIdempotencyKey() })
      .then((updated) => {
        const moved = updated.transitionedIds?.length ?? updated.transitionedCount ?? updated.groupCount ?? row.groupCount ?? 1
        const groupNote =
          moved > 1
            ? ` (${moved} grouped alerts)`
            : groupedCount > 1
              ? ` (1 of ${groupedCount} grouped alerts — the rest may still need attention)`
              : ''
        setAlertActionResult(
          action === 'ack'
            ? `Alert acknowledged${groupNote} — ${plainRecordText(row.title) ?? `ref ${shortId(row.id)}`}. It stays open until resolved.`
            : `Alert resolved${groupNote} — ${plainRecordText(row.title) ?? `ref ${shortId(row.id)}`}.`,
        )
        load()
      })
      .catch((error: unknown) => setAlertActionState(stateForError(error)))
      .finally(() => setAlertBusy(null))
  }

  // Incidents + assign + create-from-alert.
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
      setAssignState({ status: 'error', message: 'An owner is required — enter their user ID.' })
      return
    }
    setAssignState({ status: 'loading' })
    assignIncident(
      assignTarget.id,
      { ownerId: ownerId.trim(), note: assignNote.trim() || undefined },
      { idempotencyKey: newIdempotencyKey() },
    )
      .then((updated) => {
        setAssignResult(`Incident ${shortId(updated.id)} assigned to ${plainActor(updated.owner ?? ownerId.trim())}.`)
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
  // Title of the alert this incident is linked from, so the form
  // can name it instead of prefilling a raw alert UUID into an input.
  const [createAlertTitle, setCreateAlertTitle] = useState('')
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
        setCreateResult(
          createAlertId.trim()
            ? `Incident ${shortId(created.id)} created from alert ${shortId(createAlertId.trim())}.`
            : `Incident ${shortId(created.id)} created without a linked alert.`,
        )
        setCreateState(null)
        setCreateTitle('')
        setCreateAlertId('')
        setCreateAlertTitle('')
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
  // Institution + category filters (backend pass-through on
  // GET /admin/notifications): how an operator finds the evidence
  // for one institution's lifecycle mail in the send log.
  const [notificationInstitutionId, setNotificationInstitutionId] = useState('')
  const [notificationCategory, setNotificationCategory] = useState('')

  const loadNotifications = useCallback(() => {
    setNotificationState({ status: 'loading' })
    setNotificationLoaded(false)
    fetchNotifications(
      {
        institutionId: notificationInstitutionId || undefined,
        category: notificationCategory.trim().toLowerCase().replace(/\s+/g, '-') || undefined,
      },
      { page: notificationPageNumber, pageSize: notificationPageSize },
    )
      .then((result) => {
        setNotifications(result.items)
        setNotificationPage(result.page)
        setNotificationLoaded(true)
        if (result.items.length === 0) {
          setNotificationState({
            status: 'empty',
            title: 'No notifications sent',
            description:
              notificationInstitutionId || notificationCategory.trim()
                ? 'No notifications match these filters.'
                : 'The notification send log is empty for this page.',
          })
        } else {
          setNotificationState({ status: 'empty', title: '', description: '' })
        }
      })
      .catch((error: unknown) => {
        setNotificationState(stateForError(error))
      })
  }, [notificationPageNumber, notificationPageSize, notificationInstitutionId, notificationCategory])

  useEffect(() => {
    loadNotifications()
  }, [loadNotifications])

  // Manual notification send (confirm-gated) + retry.
  const [sendForm, setSendForm] = useState({
    institutionId: '',
    category: 'operational',
    channel: 'email',
    to: '',
    subject: '',
    body: '',
    reason: '',
  })
  const [sendConfirm, setSendConfirm] = useState(false)
  const [sendState, setSendState] = useState<DataState | null>(null)
  const [sendResult, setSendResult] = useState<string | null>(null)
  const [sendBusy, setSendBusy] = useState(false)
  const [retryBusyId, setRetryBusyId] = useState<string | null>(null)

  const validateSend = (): string | null => {
    if (!sendForm.institutionId.trim()) return 'Choose the institution this message is for.'
    if (!sendForm.to.trim()) return 'A recipient is required (email, phone, or webhook URL for the channel).'
    if (sendForm.channel === 'email' && !isValidEmail(sendForm.to)) return 'Enter a valid recipient email address.'
    if (sendForm.channel === 'sms' && sendForm.to.replace(/\D/g, '').length < 9) return 'Enter a valid recipient phone number.'
    if (sendForm.channel === 'webhook' && !/^https:\/\/[^\s]+$/i.test(sendForm.to.trim())) return 'Webhook recipient must be an https URL.'
    if (!sendForm.subject.trim() || !sendForm.body.trim()) return 'Subject and message are required.'
    if (!sendForm.reason.trim()) return 'A reason is required — it is recorded with the send.'
    return null
  }

  const submitSend = () => {
    const error = validateSend()
    if (error) {
      setSendState({ status: 'error', message: error })
      return
    }
    setSendBusy(true)
    setSendState({ status: 'loading' })
    sendManualNotification(
      {
        institutionId: sendForm.institutionId.trim(),
        category: sendForm.category,
        channel: sendForm.channel,
        to: sendForm.to.trim(),
        subject: sendForm.subject.trim(),
        body: sendForm.body.trim(),
        reason: sendForm.reason.trim(),
      },
      { idempotencyKey: newIdempotencyKey() },
    )
      .then((result) => {
        setSendResult(
          result.replayed
            ? 'This exact message was already sent — nothing was sent again.'
            : `Message sent to ${maskPii(sendForm.to.trim())} by ${plainCodeLabel(sendForm.channel)}. Delivery is tracked in the log below.`,
        )
        setSendState(null)
        setSendConfirm(false)
        setSendForm({ ...sendForm, to: '', subject: '', body: '', reason: '' })
        loadNotifications()
      })
      .catch((error: unknown) => setSendState(stateForError(error)))
      .finally(() => setSendBusy(false))
  }

  const retryOne = (row: NotificationLogItem) => {
    setRetryBusyId(row.id)
    retryNotification(row.id, { idempotencyKey: newIdempotencyKey() })
      .then(() => {
        setSendResult(`Redelivery requested for ${plainRecordText(row.subject) ?? `ref ${shortId(row.id)}`}.`)
        loadNotifications()
      })
      .catch((error: unknown) => setSendState(stateForError(error)))
      .finally(() => setRetryBusyId(null))
  }

  const hasData = loaded && items.length > 0
  const normStatus = (s?: string) => { const v=(s??'open').trim().toLowerCase(); return ['firing','active','open'].includes(v)?'open':v }
  // Same record returned twice (join fan-out) is one alert, not two:
  // rows, page-fallback counts and the search all read the deduped set.
  const uniqueItems = dedupeBy(items, (row) => row.id)
  const duplicateRowsRemoved = items.length - uniqueItems.length
  const rowAlertCount = (row: AlertItem) => {
    const n = row.groupCount ?? row.count
    return typeof n === 'number' && Number.isFinite(n) && n > 0 ? Math.floor(n) : 1
  }
  const groupRows = (rows: AlertItem[]) => {
    const m = new Map<string, { row: AlertItem; count: number }>()
    for (const row of rows) {
      const k = [row.title, row.source, row.severity, normStatus(row.status)].join('|')
      const e = m.get(k)
      if (e) e.count += rowAlertCount(row)
      else m.set(k, { row, count: rowAlertCount(row) })
    }
    return [...m.values()]
  }
  const searchedItems = uniqueItems.filter(
    (r) =>
      !search.trim() ||
      [plainRecordText(r.title), plainRecordText(r.detail), r.source ? plainServiceName(r.source) : '', r.severity, normStatus(r.status)]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
  )
  const grouped = groupRows(searchedItems)
  const groupedAll = groupRows(uniqueItems)
  const representedOnPage = uniqueItems.reduce((sum, row) => sum + rowAlertCount(row), 0)
  const uniqueIncidents = dedupeBy(incidents, (row) => row.id)
  const uniqueNotifications = dedupeBy(notifications, (row) => row.id)

  const alertLink = (row: AlertItem): string | null => {
    // relatedEntity is the linked record reference the backend recorded.
    if (row.relatedEntity && /^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(row.relatedEntity)) {
      return `/settlements/${encodeURIComponent(row.relatedEntity)}`
    }
    return null
  }

  return (
    <>
      <PageHeader
        title="Alerts & notifications"
      />
      <RefreshBar lastUpdated={lastUpdated} fetchMs={fetchMs} loading={loading} onRefresh={() => { load(); loadIncidents(); loadNotifications() }} />

      <MetricsRow>
        <MetricCard label="Alerts matching" value={loaded ? page.totalItems : '—'} hint={loaded ? `All pages, current filters · ${uniqueItems.length} row${uniqueItems.length === 1 ? '' : 's'} on this page${representedOnPage !== uniqueItems.length ? ` representing ${representedOnPage} alerts` : ''}${groupedAll.length !== uniqueItems.length ? `, grouped into ${groupedAll.length} rows` : ''}${duplicateRowsRemoved > 0 ? ` · ${duplicateRowsRemoved} duplicate row${duplicateRowsRemoved === 1 ? '' : 's'} removed` : ''}` : 'Loading'} />
        {(() => {
          // Open = summary.open (not resolved, not suppressed —
          // acknowledged alerts still count); the page fallback uses
          // the same definition, not just open/firing/active.
          const open = scopedCount(
            summaryCount(listSummary, 'open'),
            uniqueItems.filter((r) => isOpenAlert(r)).length,
          )
          const critical = scopedCount(
            groupCount(listSummary?.bySeverity, 'critical'),
            uniqueItems.filter((r) => (r.severity ?? '').trim().toLowerCase() === 'critical').length,
          )
          const stale = summaryCount(listSummary, 'stale')
          return (
            <>
              <MetricCard
                label="Open alerts"
                value={open.value}
                hint={
                  open.scope === 'full'
                    ? stale !== undefined && stale > 0
                      ? `Of ${page.totalItems} matching, all pages · ${stale} open 7+ days · need acknowledgement`
                      : `Of ${page.totalItems} matching, all pages · need acknowledgement`
                    : 'On this page · need acknowledgement'
                }
              />
              <MetricCard
                label="Critical"
                value={critical.value}
                hint={critical.scope === 'full' ? 'All pages' : 'On this page'}
              />
            </>
          )
        })()}
        <MetricCard label="Incidents" value={incidentLoaded ? incidentPage.totalItems : '—'} hint={incidentStatusFilter ? `${plainCodeLabel(incidentStatusFilter)} incidents, all pages · every incident needs an owner` : 'All incidents, all pages · every incident needs an owner'} />
      </MetricsRow>
      <SectionTabs
        tabs={[
          { id: 'alerts', label: 'Alerts', count: loaded ? page.totalItems : undefined },
          { id: 'incidents', label: 'Incidents', count: incidentLoaded ? incidentPage.totalItems : undefined },
          { id: 'notifications', label: 'Notifications', count: notificationLoaded ? notificationPage.totalItems : undefined },
        ]}
        activeId={activeTab}
        onChange={(id) => setActiveTab(id as AlertsTab)}
      />

      {activeTab === 'alerts' ? (
      <>
      <div className="mb-6 grid gap-4 rounded-lg border border-line bg-canvas-elevated p-4 text-sm shadow-[var(--shadow)] sm:grid-cols-3 md:p-5">
        <p><strong className="text-fg">Acknowledge</strong><span className="mt-1 block text-fg-muted">Someone is on it. The alert stays open.</span></p>
        <p><strong className="text-fg">Resolve</strong><span className="mt-1 block text-fg-muted">The problem is fixed. The alert closes.</span></p>
        <p><strong className="text-fg">Create incident</strong><span className="mt-1 block text-fg-muted">Track bigger work with a named owner.</span></p>
      </div>
      <FilterBar>
          <FilterField label="Search alerts by name">
            <Input aria-label="Search alerts" placeholder="Title, detail or service" value={search} onChange={(e) => setSearch(e.target.value)} />
          </FilterField>
          <FilterField label="Severity">
            <Select
              aria-label="Severity filter"
              selectedKey={severityFilter}
              onSelectionChange={(key) => { setSeverityFilter(key == null ? '' : String(key)); setPageNumber(1) }}
            >
              <Select.Trigger>
                <Select.Value />
                <Select.Indicator />
              </Select.Trigger>
              <Select.Popover>
                <ListBox>
                  {['', 'critical', 'major', 'warning', 'info'].map((s) => (
                    <ListBox.Item key={s} id={s} textValue={s === '' ? 'All severities' : plainCodeLabel(s)}>
                      {s === '' ? 'All severities' : plainCodeLabel(s)}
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
              onSelectionChange={(key) => { setStatusFilter(key == null ? '' : String(key)); setPageNumber(1) }}
            >
              <Select.Trigger>
                <Select.Value />
                <Select.Indicator />
              </Select.Trigger>
              <Select.Popover>
                <ListBox>
                  {['', 'open', 'acknowledged', 'resolved'].map((s) => (
                    <ListBox.Item key={s} id={s} textValue={s === '' ? 'All statuses' : plainCodeLabel(s)}>
                      {s === '' ? 'All statuses' : plainCodeLabel(s)}
                    </ListBox.Item>
                  ))}
                </ListBox>
              </Select.Popover>
            </Select>
          </FilterField>
      </FilterBar>

      {alertActionResult ? <p className="mb-3 text-sm text-fg" role="status">{alertActionResult}</p> : null}
      {alertActionState ? <DataStateView state={alertActionState} /> : null}
      {loading ? (
        <SkeletonTable cols={6} />
      ) : !hasData ? (
        <DataStateView state={state} onRetry={load} />
      ) : null}

      {hasData ? (
        <>
          <p className="mb-2 text-sm text-fg-muted">
            {search.trim()
              ? `${searchedItems.length} of ${uniqueItems.length} rows on this page match your search (search checks this page only), shown as ${grouped.length} row${grouped.length === 1 ? '' : 's'}`
              : `${uniqueItems.length} row${uniqueItems.length === 1 ? '' : 's'} on this page${representedOnPage !== uniqueItems.length ? ` representing ${representedOnPage} alerts` : ''}${grouped.length !== uniqueItems.length ? `, grouped into ${grouped.length} rows (duplicates combined)` : ''}`}
            {' '}· {page.totalItems} matching the filters across all pages.
          </p>
          <LedgerTable label="Alerts">
            <thead>
<tr>
              <th scope="col">Alert</th>
              <th scope="col">Severity</th>
              <th scope="col">Status</th>
              <th scope="col">From</th>
              <th scope="col">Since</th>
              <th scope="col">Action</th>
            </tr>
</thead>
            <tbody>
              {grouped.length === 0 ? (
                <tr>
                  <td colSpan={6} className="text-fg-muted">
                    No alerts on this page match “{search.trim()}”. Clear the search, or check
                    another page — search only checks this page.
                  </td>
                </tr>
              ) : null}
              {grouped.map(({ row, count }) => {
                const link = alertLink(row)
                const status = normStatus(row.status)
                return (
                  <tr key={row.id}>
                    <td>
                      {plainRecordText(row.title) ?? 'Alert'}{count > 1 ? <span className="ml-2 rounded bg-canvas-elevated px-1.5 py-0.5 text-xs">×{count} duplicates grouped</span> : null}
                      {plainRecordText(row.detail) ? (
                        <span className="block text-xs text-fg-muted">{plainRecordText(row.detail)}</span>
                      ) : null}
                      <span className="block text-xs text-fg-muted">
                        Ref <span className="font-mono">{shortId(row.id)}</span>
                        {link ? (
                          <>
                            {' · '}
                            <Link className="text-accent underline" to={link}>
                              Open linked record
                            </Link>
                          </>
                        ) : null}
                      </span>
                    </td>
                    <td>
                      {row.severity ? <StatusBadge status={row.severity} /> : '—'}
                    </td>
                    <td>
                      <StatusBadge status={status} />
                      {status === 'acknowledged' ? (
                        <span className="block text-xs text-fg-muted">
                          Someone is on it — still open
                          {row.acknowledgedAt ? ` · acknowledged ${formatLagosTime(row.acknowledgedAt)}` : ''}
                        </span>
                      ) : status === 'resolved' ? (
                        <span className="block text-xs text-fg-muted">Closed</span>
                      ) : row.acknowledgedAt ? (
                        <span className="block text-xs text-fg-muted">
                          Acknowledged {formatLagosTime(row.acknowledgedAt)}
                        </span>
                      ) : null}
                    </td>
                    <td>{row.source ? plainServiceName(row.source) : '—'}</td>
                    <td>{formatLagosTime(row.createdAt) ?? '—'}</td>
                    <td>
                      <RoleGate action="operate">
                      <div className="flex flex-wrap gap-2">
                        {status === 'open' ? (
                          <Button
                            variant="secondary"
                            size="sm"
                            isDisabled={alertBusy?.id === row.id}
                            onPress={() => actOnAlert(row, 'ack', count)}
                          >
                            {alertBusy?.id === row.id && alertBusy.action === 'ack' ? 'Acknowledging…' : 'Acknowledge'}
                          </Button>
                        ) : null}
                        {status !== 'resolved' ? (
                          <Button
                            variant="primary"
                            size="sm"
                            isDisabled={alertBusy?.id === row.id}
                            onPress={() => actOnAlert(row, 'resolve', count)}
                          >
                            {alertBusy?.id === row.id && alertBusy.action === 'resolve' ? 'Resolving…' : 'Resolve'}
                          </Button>
                        ) : null}
                        <Button variant="secondary" size="sm" isDisabled={alertBusy?.id === row.id} onPress={() => { setCreateTitle(plainRecordText(row.title) ?? 'Alert incident'); setCreateAlertId(row.id); setCreateAlertTitle(plainRecordText(row.title) ?? 'Alert'); setActiveTab('incidents') }}>Create incident</Button>
                      </div>
                      </RoleGate>
                    </td>
                  </tr>
                )
              })}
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

      {activeTab === 'incidents' ? (
      <>
      <LedgerSection className="mb-4" title={<>Incidents</>}>
<div className="flex flex-col gap-3">
          <p className="text-sm text-fg-muted">
            Severity follows the worst related alert. Every incident needs a named owner.
          </p>
          <label className="flex max-w-xs flex-col gap-1 text-sm text-fg-muted">
            Status
            <Select
              aria-label="Incident status filter"
              selectedKey={incidentStatusFilter}
              onSelectionChange={(key) => { setIncidentStatusFilter(key == null ? '' : String(key)); setIncidentPageNumber(1) }}
            >
              <Select.Trigger>
                <Select.Value />
                <Select.Indicator />
              </Select.Trigger>
              <Select.Popover>
                <ListBox>
                  {['', 'open', 'acknowledged', 'resolved', 'closed'].map((s) => (
                    <ListBox.Item key={s} id={s} textValue={s === '' ? 'All statuses' : plainCodeLabel(s)}>
                      {s === '' ? 'All statuses' : plainCodeLabel(s)}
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
              <LedgerTable label="Incidents">
                <thead>
<tr>
                  <th scope="col">Incident</th>
                  <th scope="col">Status</th>
                  <th scope="col">Severity</th>
                  <th scope="col">Owner</th>
                  <th scope="col">Assigned by</th>
                  <th scope="col">Created</th>
                  <th scope="col">Assign</th>
                </tr>
</thead>
                <tbody>
                  {uniqueIncidents.map((row) => (
                    <tr key={row.id}>
                      <td>
                        {plainRecordText(row.title) ?? 'Incident'}
                        <span className="block text-xs text-fg-muted">Ref <CopyableRef id={row.id} label="incident reference" /></span>
                      </td>
                      <td>{row.status ? <StatusBadge status={row.status} /> : 'Not reported'}</td>
                      <td>{row.severity ? <StatusBadge status={row.severity} /> : 'Not reported'}</td>
                      <td>{row.owner ? plainActor(row.owner) : <span className="text-fg-muted">Unassigned — needs an owner</span>}</td>
                      <td>{row.assignedBy ? plainActor(row.assignedBy) : 'Not reported'}</td>
                      <td>{formatLagosTime(row.createdAt) ?? '—'}</td>
                      <td>
                        <RoleGate action="operate">
                          <Button variant="secondary" size="sm" onPress={() => setAssignTarget(row)}>
                            Assign
                          </Button>
                        </RoleGate>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </LedgerTable>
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
            <Modal open title="Assign incident" eyebrow={plainRecordText(assignTarget.title) ?? 'Incident'} onClose={() => setAssignTarget(null)}>
            <div className="flex flex-col gap-2">
              <p className="text-sm">
                Assign incident <CopyableRef id={assignTarget.id} label="incident reference" /> — give it a
                named owner so someone is accountable for it.
              </p>
              <div className="grid gap-3 md:grid-cols-2">
                <label className="flex flex-col gap-1 text-sm text-fg-muted">
                  Owner (user ID)
                  <Input aria-label="Incident owner ID" value={ownerId} onChange={(e) => setOwnerId(e.target.value)} placeholder="Owner user ID" />
                </label>
                <label className="flex flex-col gap-1 text-sm text-fg-muted">
                  Note (optional)
                  <Input aria-label="Assignment note" value={assignNote} onChange={(e) => setAssignNote(e.target.value)} placeholder="Anything the owner should know" />
                </label>
              </div>
              <div className="flex gap-2">
                <Button variant="primary" size="sm" isDisabled={!ownerId.trim()} onPress={submitAssign}>
                  Save assignment
                </Button>
                <Button variant="secondary" size="sm" onPress={() => setAssignTarget(null)}>
                  Cancel
                </Button>
              </div>
              {assignState ? <DataStateView state={assignState} /> : null}
            </div>
            </Modal>
          ) : null}
          {assignResult ? <p className="text-sm text-fg">{assignResult}</p> : null}
        </div>
      </LedgerSection>

      <RoleGate action="operate">
      <LedgerSection className="mb-4" title={<>Create an incident from an alert</>}>
<div className="flex flex-col gap-3">
          <div className="grid gap-3 md:grid-cols-2">
            <label className="flex flex-col gap-1 text-sm text-fg-muted">
              Title
              <Input aria-label="Incident title" value={createTitle} onChange={(e) => setCreateTitle(e.target.value)} placeholder="e.g. Settlement failed at rail dispatch" />
            </label>
            {createAlertId && createAlertTitle ? (
              <div className="flex flex-col gap-1 text-sm text-fg-muted">
                Linked alert
                <p className="text-sm text-fg">
                  {createAlertTitle}{' '}
                  <span className="text-xs text-fg-muted">(ref {shortId(createAlertId)})</span>
                </p>
                <div>
                  <Button variant="secondary" size="sm" onPress={() => { setCreateAlertId(''); setCreateAlertTitle('') }}>
                    Clear linked alert
                  </Button>
                </div>
              </div>
            ) : (
              <label className="flex flex-col gap-1 text-sm text-fg-muted">
                Alert reference (optional)
                <Input aria-label="Alert ID" value={createAlertId} onChange={(e) => setCreateAlertId(e.target.value)} placeholder="Alert reference, if you have it" />
              </label>
            )}
          </div>
          <div>
            <Button variant="primary" size="sm" isDisabled={!createTitle.trim()} onPress={submitCreate}>
              Create incident
            </Button>
          </div>
          {createState ? <DataStateView state={createState} /> : null}
          {createResult ? <p className="text-sm text-fg">{createResult}</p> : null}
        </div>
      </LedgerSection>
      </RoleGate>
      </>
      ) : null}

      {activeTab === 'notifications' ? (
      <>
      <RoleGate action="operate">
      <LedgerSection className="mb-4" title={<>Send a message manually</>}>
<div className="flex flex-col gap-3">
          <p className="text-sm text-fg-muted">
            Operational or institutional messages only — settlement, payment and compliance
            notifications are system-generated and cannot be sent by hand. The recipient is
            validated, your reason is recorded, and delivery is tracked in the log below.
          </p>
          <div className="grid gap-3 md:grid-cols-2">
            <label className="flex flex-col gap-1 text-sm text-fg-muted">
              Institution *
              {institutionOptions.length > 0 ? (
                <Select
                  aria-label="Message institution"
                  selectedKey={sendForm.institutionId || null}
                  onSelectionChange={(key) =>
                    setSendForm({ ...sendForm, institutionId: key == null ? '' : String(key) })
                  }
                >
                  <Select.Trigger>
                    <Select.Value />
                    <Select.Indicator />
                  </Select.Trigger>
                  <Select.Popover>
                    <ListBox>
                      {institutionOptions.map((option) => (
                        <ListBox.Item key={option.id} id={option.id}>
                          {option.label}
                        </ListBox.Item>
                      ))}
                    </ListBox>
                  </Select.Popover>
                </Select>
              ) : (
                <Input
                  aria-label="Message institution ID"
                  value={sendForm.institutionId}
                  onChange={(e) => setSendForm({ ...sendForm, institutionId: e.target.value })}
                  placeholder="Institution ID"
                />
              )}
            </label>
            <label className="flex flex-col gap-1 text-sm text-fg-muted">
              Category *
              <Select
                aria-label="Message category"
                selectedKey={sendForm.category}
                onSelectionChange={(key) =>
                  setSendForm({ ...sendForm, category: key == null ? 'operational' : String(key) })
                }
              >
                <Select.Trigger>
                  <Select.Value />
                  <Select.Indicator />
                </Select.Trigger>
                <Select.Popover>
                  <ListBox>
                    <ListBox.Item key="operational" id="operational">
                      Operational
                    </ListBox.Item>
                    <ListBox.Item key="institutional" id="institutional">
                      Institutional
                    </ListBox.Item>
                  </ListBox>
                </Select.Popover>
              </Select>
            </label>
            <label className="flex flex-col gap-1 text-sm text-fg-muted">
              Channel *
              <Select
                aria-label="Message channel"
                selectedKey={sendForm.channel}
                onSelectionChange={(key) =>
                  setSendForm({ ...sendForm, channel: key == null ? 'email' : String(key) })
                }
              >
                <Select.Trigger>
                  <Select.Value />
                  <Select.Indicator />
                </Select.Trigger>
                <Select.Popover>
                  <ListBox>
                    <ListBox.Item key="email" id="email">
                      Email
                    </ListBox.Item>
                    <ListBox.Item key="sms" id="sms">
                      SMS
                    </ListBox.Item>
                    <ListBox.Item key="webhook" id="webhook">
                      Webhook
                    </ListBox.Item>
                  </ListBox>
                </Select.Popover>
              </Select>
            </label>
            <label className="flex flex-col gap-1 text-sm text-fg-muted">
              Recipient *
              <Input
                aria-label="Message recipient"
                value={sendForm.to}
                onChange={(e) => setSendForm({ ...sendForm, to: e.target.value })}
                placeholder={
                  sendForm.channel === 'sms'
                    ? '+234…'
                    : sendForm.channel === 'webhook'
                      ? 'https://…'
                      : 'name@example.com'
                }
              />
            </label>
            <label className="flex flex-col gap-1 text-sm text-fg-muted">
              Subject *
              <Input
                aria-label="Message subject"
                value={sendForm.subject}
                onChange={(e) => setSendForm({ ...sendForm, subject: e.target.value })}
                placeholder="What is this about?"
              />
            </label>
            <label className="flex flex-col gap-1 text-sm text-fg-muted">
              Reason (recorded) *
              <Input
                aria-label="Message reason"
                value={sendForm.reason}
                onChange={(e) => setSendForm({ ...sendForm, reason: e.target.value })}
                placeholder="Why are you sending this?"
              />
            </label>
          </div>
          <label className="flex flex-col gap-1 text-sm text-fg-muted">
            Message *
            <textarea
              aria-label="Message body"
              className="min-h-24 rounded border border-line bg-canvas px-2 py-1 text-sm text-fg"
              value={sendForm.body}
              onChange={(e) => setSendForm({ ...sendForm, body: e.target.value })}
              placeholder="Write the message exactly as the recipient should read it."
            />
          </label>
          {sendConfirm ? (
            <div className="flex flex-col gap-2">
              <Alert>
                <Alert.Indicator />
                <Alert.Content>
                  <Alert.Title>Send this message?</Alert.Title>
                  <Alert.Description>
                    {plainCodeLabel(sendForm.category)} message by {plainCodeLabel(sendForm.channel)} to {maskPii(sendForm.to)} for{' '}
                    {institutionName(sendForm.institutionId)}: “{sendForm.subject}”. This cannot be
                    unsent.
                  </Alert.Description>
                </Alert.Content>
              </Alert>
              <div className="flex gap-2">
                <Button variant="primary" size="sm" isDisabled={sendBusy} onPress={submitSend}>
                  {sendBusy ? 'Sending…' : 'Confirm send'}
                </Button>
                <Button variant="secondary" size="sm" onPress={() => setSendConfirm(false)}>
                  Back
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              <Button
                variant="primary"
                size="sm"
                onPress={() => {
                  const error = validateSend()
                  if (error) {
                    setSendState({ status: 'error', message: error })
                    return
                  }
                  setSendState(null)
                  setSendConfirm(true)
                }}
              >
                Review &amp; send
              </Button>
              <Button variant="secondary" size="sm" onPress={() => { setSendForm({ institutionId: '', category: 'operational', channel: 'email', to: '', subject: '', body: '', reason: '' }); setSendConfirm(false); setSendState(null) }}>
                Cancel
              </Button>
                          </div>
          )}
          {sendState ? <DataStateView state={sendState} /> : null}
          {sendResult ? <p className="text-sm text-fg">{sendResult}</p> : null}
        </div>
      </LedgerSection>
      </RoleGate>

      <LedgerSection className="mb-4" title={<>Notification log</>}>
<div className="flex flex-col gap-3">
          <p className="text-sm text-fg-muted">
            Who was actually sent what, by which channel — the real delivery record, never a
            presumed recipient. Filter by institution and category to find one
            institution&apos;s lifecycle mail; the event column names, in plain
            words, the event that produced each send (exact code underneath).
          </p>
          <FilterBar>
            <FilterField label="Institution">
              {institutionOptions.length > 0 ? (
                <Select
                  aria-label="Notification institution filter"
                  selectedKey={notificationInstitutionId}
                  onSelectionChange={(key) => {
                    setNotificationInstitutionId(key == null ? '' : String(key))
                    setNotificationPageNumber(1)
                  }}
                >
                  <Select.Trigger>
                    <Select.Value />
                    <Select.Indicator />
                  </Select.Trigger>
                  <Select.Popover>
                    <ListBox>
                      <ListBox.Item key="" id="" textValue="All institutions">All institutions</ListBox.Item>
                      {institutionOptions.map((option) => (
                        <ListBox.Item key={option.id} id={option.id} textValue={option.label}>
                          {option.label}
                        </ListBox.Item>
                      ))}
                    </ListBox>
                  </Select.Popover>
                </Select>
              ) : (
                <Input
                  aria-label="Notification institution filter"
                  value={notificationInstitutionId}
                  onChange={(e) => {
                    setNotificationInstitutionId(e.target.value)
                    setNotificationPageNumber(1)
                  }}
                  placeholder="Institution reference"
                />
              )}
            </FilterField>
            <FilterField label="Category">
              <Input
                aria-label="Notification category filter"
                value={notificationCategory}
                onChange={(e) => {
                  setNotificationCategory(e.target.value)
                  setNotificationPageNumber(1)
                }}
                placeholder="e.g. Lifecycle"
              />
            </FilterField>
          </FilterBar>
          {notificationState.status === 'loading' || !notificationLoaded ? (
            <DataStateView state={notificationState} onRetry={loadNotifications} />
          ) : notifications.length === 0 ? (
            <DataStateView state={notificationState} onRetry={loadNotifications} />
          ) : (
            <>
              <LedgerTable label="Notification send log">
                <thead>
<tr>
                  <th scope="col">Message</th>
                  <th scope="col">Event</th>
                  <th scope="col">Institution</th>
                  <th scope="col">Category</th>
                  <th scope="col">Channel</th>
                  <th scope="col">Status</th>
                  <th scope="col">Recipient</th>
                  <th scope="col">Sent</th>
                  <th scope="col">Action</th>
                </tr>
</thead>
                <tbody>
                  {uniqueNotifications.map((row) => (
                    <tr key={row.id}>
                      <td>
                        {plainRecordText(row.subject) ?? (row.category ? plainCodeLabel(row.category) : 'Notification')}
                        <span className="block text-xs text-fg-muted">
                          Ref <span className="font-mono">{shortId(row.id)}</span>
                        </span>
                      </td>
                      <td>
                        {row.eventType ? (
                          <>
                            {/* Plain event name, unless the subject already
                                says exactly that — then the exact code
                                alone avoids repeating the same words. */}
                            {plainEventType(row.eventType).toLowerCase() !==
                            (plainRecordText(row.subject) ?? '').toLowerCase()
                              ? plainEventType(row.eventType)
                              : null}
                            <span className="block font-mono text-xs text-fg-muted">{row.eventType}</span>
                          </>
                        ) : '—'}
                      </td>
                      <td>{plainRecordText(row.institutionName) ?? institutionName(row.institutionId)}</td>
                      <td>
                        {row.category ? (
                          <>
                            {plainCodeLabel(row.category)}
                            {plainCodeLabel(row.category) !== row.category ? (
                              <span className="block font-mono text-xs text-fg-muted">{row.category}</span>
                            ) : null}
                          </>
                        ) : '—'}
                      </td>
                      <td>{row.channel ? plainCodeLabel(row.channel) : '—'}</td>
                      <td>
                        {row.status ? <StatusBadge status={row.status} /> : '—'}
                      </td>
                      <td>{maskPii(row.recipient ?? row.to)}</td>
                      <td>{formatLagosTime(row.createdAt ?? row.sentAt ?? row.queuedAt) ?? '—'}</td>
                      <td>
                        {(row.status ?? '').toLowerCase() === 'failed' ? (
                          <RoleGate action="operate">
                          <Button
                            variant="secondary"
                            size="sm"
                            isDisabled={retryBusyId === row.id}
                            onPress={() => retryOne(row)}
                          >
                            {retryBusyId === row.id ? 'Retrying…' : 'Retry'}
                          </Button>
                          </RoleGate>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </LedgerTable>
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
        </div>
      </LedgerSection>

      </>
      ) : null}
    </>
  )
}
