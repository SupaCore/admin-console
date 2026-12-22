import { useCallback, useEffect, useState } from 'react'
import { Button, Input } from '@heroui/react'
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
  LedgerTable,
  MetricCard,
  MetricsRow,
  Modal,
  CopyableRef,
} from '../components/ui'
import { RoleGate } from '../auth/session-context'
import RefreshBar from '../components/RefreshBar'
import {
  fetchSecurityKeys,
  newIdempotencyKey,
  requestKeyRotation,
  type ListSummary,
  type PageInfo,
  type SecurityKeyItem,
} from '../api'
import { formatLagosTime } from '../lib/money'
import { groupCount, scopedCount, summaryCount } from '../lib/summaryCounts'
import { cleanText, shortId, unavailableItems } from './wave5-plain'
import { canonicalLabel } from '../lib/labels'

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
  const [listSummary, setListSummary] = useState<ListSummary | undefined>(undefined)
  const [page, setPage] = useState<PageInfo>({ page: 1, pageSize: 25, totalItems: 0, totalPages: 0 })
  const [pageNumber, setPageNumber] = useState(1)
  const [pageSize, setPageSize] = useState(25)
  const [loaded, setLoaded] = useState(false)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [fetchMs, setFetchMs] = useState<number | null>(null)
  const [statusFilter, setStatusFilter] = useState('')
  const [severityFilter, setSeverityFilter] = useState('')
  const [kindFilter, setKindFilter] = useState('')
  const [unavailable, setUnavailable] = useState<string[]>([])

  const load = useCallback(() => {
    const started = Date.now()
    setLoading(true)
    if (!loaded) setState({ status: 'loading' })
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
        setListSummary(result.meta?.summary)
        setUnavailable(result.meta?.unavailable ?? [])
        setLoaded(true)
        setLoading(false)
        setLastUpdated(new Date())
        setFetchMs(Date.now() - started)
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
  }, [statusFilter, severityFilter, kindFilter, pageNumber, pageSize, loaded])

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
          `Rotation requested for ${rotateTarget.name ?? `key ${shortId(rotateTarget.id)}`} (approval ${shortId(created.approvalId)}). Status: ${created.status} — a different person must approve it in the approvals queue. This records a rotation request only; the key itself is changed by the platform team after approval.`,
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
      `${row.name ?? ''} ${row.id} ${row.kind ?? ''} ${row.status ?? ''} ${row.owner ?? ''} ${row.ownerId ?? ''}`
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
      />
      <RefreshBar lastUpdated={lastUpdated} fetchMs={fetchMs} loading={loading} onRefresh={load} />
      {unavailable.length > 0 ? (
        <div className="mb-3 rounded-[var(--radius-panel)] border border-line bg-canvas-elevated px-4 py-3" role="note">
          <p className="text-sm font-medium text-fg">Some key sources could not be read:</p>
          <ul className="mt-1.5 list-disc space-y-1 pl-5 text-sm text-fg-muted">
            {unavailableItems(unavailable).map((item, index) => (
              <li key={`${item}-${index}`}>{item}</li>
            ))}
          </ul>
          <p className="mt-1.5 text-sm text-fg-muted">
            Counts below cover only the sources that answered — a missing source is not zero keys.
          </p>
        </div>
      ) : null}
      <MetricsRow>
        <MetricCard label="Keys matching" value={page.totalItems} hint={unavailable.length ? 'Sources that answered only · all pages' : 'All pages'} />
        {(() => {
          // Backend summary.expiring30d counts every key carrying a
          // severity (warning/critical/expired/revoked/unhealthy),
          // so the card is labelled for exactly that, full-set.
          // Without a summary it falls back to the page's
          // expiring-in-30-days count, labelled as page-only.
          const attention = scopedCount(
            summaryCount(listSummary, 'expiring30d'),
            items.filter((k) => { const d = daysLeft(k.expiresAt); return d !== null && d >= 0 && d <= 30 }).length,
          )
          const active = scopedCount(
            groupCount(listSummary?.byStatus, 'active', 'healthy'),
            items.filter((k) => ['active', 'healthy'].includes((k.status ?? '').toLowerCase())).length,
          )
          const revoked = scopedCount(
            groupCount(listSummary?.byStatus, 'revoked'),
            items.filter((k) => (k.status ?? '').toLowerCase() === 'revoked').length,
          )
          return (
            <>
              <MetricCard
                label={attention.scope === 'full' ? 'Needs attention' : 'Expiring within 30 days'}
                value={attention.value}
                hint={attention.scope === 'full' ? 'All pages · warning, critical, expired, revoked or unhealthy' : 'On this page'}
              />
              <MetricCard label="Active" value={active.value} hint={active.scope === 'full' ? 'All pages' : 'On this page'} />
              <MetricCard label="Revoked" value={revoked.value} hint={revoked.scope === 'full' ? 'All pages' : 'On this page'} />
            </>
          )
        })()}
      </MetricsRow>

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
                    {s === '' ? 'All statuses' : s.charAt(0) + s.slice(1).toLowerCase()}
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
                    {s === '' ? 'All severities' : s.charAt(0).toUpperCase() + s.slice(1)}
                  </ListBox.Item>
                ))}
              </ListBox>
            </Select.Popover>
          </Select>
        </FilterField>
        <FilterField label="Kind code">
          <Input aria-label="Kind filter" value={kindFilter} onChange={(e) => setKindFilter(e.target.value)} placeholder="e.g. trust-anchor" />
        </FilterField>
        <FilterField label="Search keys">
          <Input aria-label="Search keys" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Name, kind or status" />
        </FilterField>
      </FilterBar>

      {rotateTarget ? (
        <Modal open title={`Request rotation for ${rotateTarget.name ?? 'this key'} (${rotateTarget.id})`} eyebrow="Dual-control filing" onClose={() => setRotateTarget(null)}>
<div className="flex flex-col gap-3">
            <p className="text-sm text-fg-muted">
              Dual control: this files a request waiting for a second admin. A different
              person must approve it. The rotation itself happens outside this console — this
              form never rotates a key by itself.
            </p>
            <label className="flex flex-col gap-1 text-sm text-fg-muted">
              Reason (required)
              <Input aria-label="Rotation reason" value={rotateReason} onChange={(e) => setRotateReason(e.target.value)} placeholder="Why rotate this key?" />
            </label>
            <div className="flex gap-2">
              <Button variant="primary" size="sm" onPress={submitRotate} isDisabled={rotateState?.status === 'loading' || !rotateReason.trim()}>
                {rotateState?.status === 'loading' ? 'Filing…' : 'Request rotation'}
              </Button>
              <Button variant="secondary" size="sm" onPress={() => setRotateTarget(null)}>
                Cancel
              </Button>
            </div>
            {rotateState ? <DataStateView state={rotateState} /> : null}
          </div>
        </Modal>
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
          {visibleItems.length === 0 ? (
            <p className="mb-4 text-sm text-fg-muted">No keys match that search.</p>
          ) : null}
          <div >
          <LedgerTable label="Keys and certificates">
            <thead>
<tr>
              <th scope="col">Key / certificate</th>
              <th scope="col">Kind</th>
              <th scope="col">Owner</th>
              <th scope="col">Fingerprint / algorithm</th>
              <th scope="col">Valid from</th>
              <th scope="col">Created</th>
              <th scope="col">Status</th>
              <th scope="col">Severity</th>
              <th scope="col">Expires</th>
              <th scope="col">Last rotated</th>
              <th scope="col">Rotation state</th>
              <th scope="col">Rotate</th>
            </tr>
</thead>
            <tbody>
              {visibleItems.map((row) => (
                <tr key={row.id}>
                  <td>
                    {cleanText(row.name) ?? 'Name not reported'}
                    <span className="block text-xs text-fg-muted">Ref <CopyableRef id={row.id} label="key reference" /></span>
                  </td>
                  <td>{row.kind ? canonicalLabel(row.kind, 'Kind not reported') : 'Kind not reported'}</td>
                  <td>
                    {cleanText(row.owner) ?? cleanText(row.ownerName) ?? (
                      cleanText(row.ownerId) ? (
                        <CopyableRef id={row.ownerId!} label="owner reference" />
                      ) : (
                        cleanText(row.source) ?? 'Owner not reported'
                      )
                    )}
                  </td>
                  <td>{cleanText(row.fingerprint) ? <span className="font-mono text-xs" title={row.fingerprint}>{row.fingerprint!.slice(0, 24)}…</span> : 'Fingerprint not reported'}{cleanText(row.algorithm) ? <span className="block text-xs text-fg-muted">{row.algorithm}</span> : <span className="block text-xs text-fg-muted">Algorithm not reported</span>}</td>
                  <td>{formatLagosTime(row.notBefore) ?? 'Not reported'}</td>
                  <td>{formatLagosTime(row.createdAt) ?? 'Not reported'}</td>
                  <td>
                    {row.status ? <StatusBadge status={row.status} /> : '—'}
                  </td>
                  <td>
                    {row.severity ? <><StatusBadge status={row.severity} />{(row.status ?? '').toLowerCase() === 'unhealthy' ? <span className="block text-xs text-fg-muted">Secret health check failing</span> : null}</> : '—'}
                  </td>
                  <td>
                    {formatLagosTime(row.expiresAt) ?? 'Expiry not reported'}
                    {daysLeft(row.expiresAt) !== null ? (
                      <span className="block text-xs text-fg-muted">
                        {daysLeft(row.expiresAt)! < 0
                          ? `expired ${Math.abs(daysLeft(row.expiresAt)!)} days ago`
                          : `${daysLeft(row.expiresAt)} days left`}
                      </span>
                    ) : null}
                  </td>
                  <td>{formatLagosTime(row.lastRotatedAt) ?? (row.lastRotatedAt === null ? 'Never rotated' : 'Not reported')}</td>
                  <td>{row.rotated === true || row.lastRotatedAt ? <StatusBadge status="rotated">Rotated</StatusBadge> : row.rotationDue ? <StatusBadge status="rotation_due">Rotation due</StatusBadge> : cleanText(row.rotationStateLabel) || cleanText(row.rotationState) ? <StatusBadge status={row.rotationState ?? 'current'}>{row.rotationStateLabel?.trim() || (/rotation[-_ ]due/i.test(row.rotationState!) ? 'Due' : canonicalLabel(row.rotationState!))}</StatusBadge> : 'Not reported'}</td>
                  <td>
                    <RoleGate action="mutate">
                      <Button variant="secondary" size="sm" onPress={() => setRotateTarget(row)}>
                        Request rotation
                      </Button>
                    </RoleGate>
                  </td>
                </tr>
              ))}
            </tbody>
          </LedgerTable>
          </div>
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
  )
}
