import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Alert, Button, Card, Input, Table } from '@heroui/react'
import { ListBox, Select } from '../components/ui/Select'
import {
  DataStateView,
  FilterBar,
  FilterField,
  PageHeader,
  PaginationControls,
  SkeletonTable,
  StatusBadge,
  stateForError,
  type DataState,
} from '../components/ui'
import RefreshBar from '../components/RefreshBar'
import {
  fetchSecurityKeys,
  newIdempotencyKey,
  requestKeyRotation,
  type PageInfo,
  type SecurityKeyItem,
} from '../api'
import { formatLagosTime } from '../lib/money'

/**
 * A23 Keys & certificates (`/security/keys`) — Phase A4.
 *
 * mTLS certs, MLE keys, OAuth credentials, webhook secrets — status, expiry,
 * rotation state. Secrets themselves are NEVER shown: the certificate PEM is
 * stripped from trust-anchor records before responding; no secret is ever
 * returned by E107, and this page renders no secret value.
 *
 * Sources (real, named): federation trust anchors (NotAfter + ACTIVE/REVOKED)
 * and webhook subscription secret health. mTLS, MLE and OAuth legs are null +
 * `meta.unavailable` — no backend source exists for them, and the page says
 * so instead of inventing a status.
 *
 * Severity (N-04): 30 days warning, 14 days escalation, 7 days critical;
 * expired → `expired`; revoked → `revoked`.
 *
 * E108 rotate-request is dual control: it creates a PENDING approval (E22,
 * action `key.rotate-request`, 202); on approval the rotation request is
 * recorded. A rotation *request* — the rotation itself is a backend/Vault
 * operation; this endpoint never rotates a key.
 */
export default function SecurityKeys() {
  const [state, setState] = useState<DataState>({ status: 'loading' })
  const [loading, setLoading] = useState(true)
  const [items, setItems] = useState<SecurityKeyItem[]>([])
  const [page, setPage] = useState<PageInfo>({ page: 1, pageSize: 25, totalItems: 0, totalPages: 0 })
  const [pageNumber, setPageNumber] = useState(1)
  const [pageSize, setPageSize] = useState(25)
  const [loaded, setLoaded] = useState(false)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [fetchMs, setFetchMs] = useState<number | null>(null)
  const [unavailableNote, setUnavailableNote] = useState<string | null>(null)
  const [statusFilter, setStatusFilter] = useState('')
  const [severityFilter, setSeverityFilter] = useState('')
  const [kindFilter, setKindFilter] = useState('')

  const load = useCallback(() => {
    const started = Date.now()
    setLoading(true)
    setState({ status: 'loading' })
    setLoaded(false)
    fetchSecurityKeys(
      {
        status: statusFilter || undefined,
        severity: severityFilter || undefined,
        kind: kindFilter || undefined,
      },
      { page: pageNumber, pageSize },
    )
      .then((result) => {
        setItems(result.items)
        setPage(result.page)
        setLoaded(true)
        setLoading(false)
        setLastUpdated(new Date())
        setFetchMs(Date.now() - started)
        setUnavailableNote(result.meta?.unavailable?.join('; ') ?? null)
        if (result.items.length === 0) {
          setState({
            status: 'empty',
            title: 'No keys or certificates',
            description: 'No keys or certificates match these filters.',
          })
        }
      })
      .catch((error: unknown) => {
        setLoading(false)
        setState(stateForError(error))
      })
  }, [statusFilter, severityFilter, kindFilter, pageNumber, pageSize])

  useEffect(() => {
    load()
  }, [load])

  // Rotate-request (E108) — dual control.
  const [rotateTarget, setRotateTarget] = useState<SecurityKeyItem | null>(null)
  const [rotateReason, setRotateReason] = useState('')
  const [rotateState, setRotateState] = useState<DataState | null>(null)
  const [rotateResult, setRotateResult] = useState<string | null>(null)

  const submitRotate = () => {
    if (!rotateTarget || !rotateReason.trim()) {
      setRotateState({ status: 'error', message: 'A reason is required.' })
      return
    }
    setRotateState({ status: 'loading' })
    requestKeyRotation(
      rotateTarget.id,
      { reason: rotateReason.trim() },
      { idempotencyKey: newIdempotencyKey() },
    )
      .then((created) => {
        setRotateResult(
          `Rotation requested for ${rotateTarget.id} (approval ${created.approvalId}). Status: ${created.status} — a different person must approve it in the approvals queue. This records a rotation request only; the rotation itself is a backend/Vault operation.`,
        )
        setRotateState(null)
        setRotateTarget(null)
        setRotateReason('')
      })
      .catch((error: unknown) => {
        setRotateState(stateForError(error))
      })
  }

  const [search, setSearch] = useState('')
  const visibleItems = items.filter(
    (row) =>
      !search.trim() ||
      `${row.name ?? ''} ${row.id} ${row.kind ?? ''} ${row.status ?? ''}`
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
  )
  const daysLeft = (iso?: string | null) => {
    if (!iso) return null
    const ms = new Date(iso).getTime() - Date.now()
    return Number.isNaN(ms) ? null : Math.ceil(ms / 86_400_000)
  }
  const hasData = loaded && items.length > 0

  return (
    <>
      <PageHeader
        title="Keys & certificates"
        description="Certificates and keys, when they expire, and rotation requests. Secret values are never shown. Warnings start 30 days before expiry, then 14, then 7."
      />
      <RefreshBar lastUpdated={lastUpdated} fetchMs={fetchMs} loading={loading} onRefresh={load} />
      {unavailableNote ? (
        <Alert className="mb-4">
          <Alert.Indicator />
          <Alert.Content>
            <Alert.Title>Backend note — no source for some legs</Alert.Title>
            <Alert.Description>{unavailableNote}</Alert.Description>
          </Alert.Content>
        </Alert>
      ) : null}
      <Alert className="mb-4">
        <Alert.Indicator />
        <Alert.Content>
          <Alert.Title>Sources are named, not invented</Alert.Title>
          <Alert.Description>
            Trust anchors and webhook secret health are real backend sources. mTLS, MLE and OAuth
            legs have no backend source and are shown as unavailable — never as a presumed status.
            No secret value is ever returned or rendered.
          </Alert.Description>
        </Alert.Content>
      </Alert>

      <FilterBar>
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
                {['', 'ACTIVE', 'REVOKED', 'EXPIRED'].map((s) => (
                  <ListBox.Item key={s} id={s}>
                    {s === '' ? 'All statuses' : s}
                  </ListBox.Item>
                ))}
              </ListBox>
            </Select.Popover>
          </Select>
        </FilterField>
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
                {['', 'warning', 'escalation', 'critical', 'expired', 'revoked'].map((s) => (
                  <ListBox.Item key={s} id={s}>
                    {s === '' ? 'All severities' : s}
                  </ListBox.Item>
                ))}
              </ListBox>
            </Select.Popover>
          </Select>
        </FilterField>
        <FilterField label="Kind">
          <Input aria-label="Kind filter" value={kindFilter} onChange={(e) => setKindFilter(e.target.value)} placeholder="e.g. trust-anchor" />
        </FilterField>
      </FilterBar>

      {rotateTarget ? (
        <Card className="mb-4 border border-line bg-canvas-elevated">
          <Card.Header>
            <Card.Title>Request rotation for {rotateTarget.name ?? rotateTarget.id}</Card.Title>
          </Card.Header>
          <Card.Content className="flex flex-col gap-3">
            <p className="text-sm text-fg-muted">
              Dual control: this creates a pending approval (E22, action{' '}
              <span className="font-mono">key.rotate-request</span>). A different person must
              approve it. The rotation itself is a backend/Vault operation — this endpoint never
              rotates a key.
            </p>
            <label className="flex flex-col gap-1 text-sm text-fg-muted">
              Reason (required)
              <Input aria-label="Rotation reason" value={rotateReason} onChange={(e) => setRotateReason(e.target.value)} placeholder="Why rotate this key?" />
            </label>
            <div className="flex gap-2">
              <Button variant="primary" size="sm" onPress={submitRotate} isDisabled={rotateState?.status === 'loading'}>
                {rotateState?.status === 'loading' ? 'Filing…' : 'Request rotation'}
              </Button>
              <Button variant="secondary" size="sm" onPress={() => setRotateTarget(null)}>
                Cancel
              </Button>
            </div>
            {rotateState ? <DataStateView state={rotateState} /> : null}
          </Card.Content>
        </Card>
      ) : null}
      {rotateResult ? <p className="mb-4 text-sm text-fg">{rotateResult}</p> : null}

      {state.status === 'error' ||
      state.status === 'forbidden' ||
      state.status === 'not-found' ||
      state.status === 'unavailable' ||
      state.status === 'not-configured' ? (
        <DataStateView state={state} onRetry={load} />
      ) : loading && !loaded ? (
        <SkeletonTable cols={8} />
      ) : !hasData ? (
        <DataStateView state={state} onRetry={load} />
      ) : null}

      {hasData ? (
        <>
          <div className="mb-3 max-w-sm">
            <label className="flex flex-col gap-1 text-sm text-fg-muted">
              Search keys
              <Input aria-label="Search keys" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Name, kind or status" />
            </label>
          </div>
          {visibleItems.length === 0 ? (
            <p className="mb-4 text-sm text-fg-muted">No keys match that search.</p>
          ) : null}
          <div className="overflow-hidden rounded-[var(--radius-panel)] border border-line bg-canvas-elevated">
          <Table aria-label="Keys and certificates">
            <Table.Content>
            <Table.Header>
              <Table.Column isRowHeader>Key / certificate</Table.Column>
              <Table.Column>Kind</Table.Column>
              <Table.Column>Status</Table.Column>
              <Table.Column>Severity</Table.Column>
              <Table.Column>Expires</Table.Column>
              <Table.Column>Last rotated</Table.Column>
              <Table.Column>Rotation state</Table.Column>
              <Table.Column>Rotate</Table.Column>
            </Table.Header>
            <Table.Body>
              {visibleItems.map((row) => (
                <Table.Row key={row.id}>
                  <Table.Cell>
                    {row.name ?? row.id}
                    {row.name ? <span className="block text-xs text-fg-muted">{row.id}</span> : null}
                  </Table.Cell>
                  <Table.Cell>{row.kind ?? '—'}</Table.Cell>
                  <Table.Cell>
                    {row.status ? <StatusBadge status={row.status.toLowerCase()}>{row.status}</StatusBadge> : '—'}
                  </Table.Cell>
                  <Table.Cell>
                    {row.severity ? <StatusBadge status={row.severity} /> : 'unavailable'}
                  </Table.Cell>
                  <Table.Cell>
                    {formatLagosTime(row.expiresAt) ?? '—'}
                    {daysLeft(row.expiresAt) !== null ? (
                      <span className="block text-xs text-fg-muted">
                        {daysLeft(row.expiresAt)! < 0
                          ? `expired ${Math.abs(daysLeft(row.expiresAt)!)} days ago`
                          : `${daysLeft(row.expiresAt)} days left`}
                      </span>
                    ) : null}
                  </Table.Cell>
                  <Table.Cell>{formatLagosTime(row.lastRotatedAt) ?? '—'}</Table.Cell>
                  <Table.Cell>{row.rotationState ?? '—'}</Table.Cell>
                  <Table.Cell>
                    <Button variant="secondary" size="sm" onPress={() => setRotateTarget(row)}>
                      Request rotation
                    </Button>
                  </Table.Cell>
                </Table.Row>
              ))}
            </Table.Body>
            </Table.Content>
          </Table>
          </div>
          <PaginationControls
            page={page}
            onPageChange={(next) => setPageNumber(next)}
            onPageSizeChange={(size) => {
              setPageSize(size)
              setPageNumber(1)
            }}
          />
          <p className="mt-4 text-sm text-fg-muted">
            Creating or revoking a key is not available here yet — there is no backend key store
            to create one in, and this page will not invent one. Rotation requests are decided in the{' '}
            <Link className="text-accent underline" to="/approvals">
              approvals queue
            </Link>{' '}
            by a different person than the maker.
          </p>
        </>
      ) : null}
    </>
  )
}
