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
import { cleanText, shortId } from './wave5-plain'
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
const ALGORITHM_LABELS: Record<string, string> = {
  rs256: 'RS256', rs384: 'RS384', rs512: 'RS512',
  es256: 'ES256', es384: 'ES384', es512: 'ES512',
  hs256: 'HS256', hs384: 'HS384', hs512: 'HS512',
  ps256: 'PS256', ed25519: 'Ed25519', x25519: 'X25519',
  sha256: 'SHA-256', sha384: 'SHA-384', sha512: 'SHA-512',
  rsa: 'RSA', ecdsa: 'ECDSA', hmac: 'HMAC',
}

/** Plain words for a backend slug; a real name passes through. */
function plainSlug(value: string | null | undefined, fallback: string): string {
  const text = cleanText(value)
  if (!text) return fallback
  const algorithm = ALGORITHM_LABELS[text.toLowerCase().replace(/[^a-z0-9]/g, '')]
  if (algorithm) return algorithm
  // Only machine spellings (kebab/snake/shouting) are rewritten;
  // a name the backend sent as words stays exactly as sent.
  return /^[a-z0-9]+(?:[-_][a-z0-9]+)+$/.test(text) || /^[A-Z0-9_]+$/.test(text)
    ? canonicalLabel(text.toLowerCase(), fallback)
    : text
}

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
        kind: kindFilter.trim().toLowerCase().replace(/\s+/g, '-') || undefined,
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
          `Rotation requested for ${plainSlug(rotateTarget.name, 'this key')} (approval ${shortId(created.approvalId)}). It is waiting for approval — a different person must approve it in the approvals queue. This records a rotation request only; the key itself is changed by the platform team after approval.`,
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
      <MetricsRow>
        <MetricCard label="Keys matching" value={page.totalItems} hint={unavailable.length ? 'Partial' : 'All pages'} />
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
                hint={attention.scope === 'full' ? 'All pages' : 'On this page'}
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
              <Select.Value>
                {statusFilter ? plainSlug(statusFilter, 'All statuses') : 'All statuses'}
              </Select.Value>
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
              <Select.Value>
                {severityFilter ? plainSlug(severityFilter, 'All severities') : 'All severities'}
              </Select.Value>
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
        <FilterField label="Kind">
          <Input aria-label="Kind filter" value={kindFilter} onChange={(e) => setKindFilter(e.target.value)} placeholder="e.g. Trust anchor" />
        </FilterField>
        <FilterField label="Search keys">
          <Input aria-label="Search keys" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Name, kind or status" />
        </FilterField>
      </FilterBar>

      {rotateTarget ? (
        <Modal open title={`Request rotation for ${plainSlug(rotateTarget.name, 'this key')}`} eyebrow="Dual-control filing" onClose={() => setRotateTarget(null)}>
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
        <SkeletonTable cols={6} />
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
              {/* Six columns, related facts stacked in one cell
                  (owner under the name/kind/ref, rotation state
                  under status/severity): at a 1024px viewport the
                  240px sidebar plus main's 64px padding leave a
                  ~720px content column, and the previous eight
                  columns' minimums summed to 60rem (960px), so the
                  table overflowed and the pinned Rotate column sat
                  on top of Rotation state at 1024-1200px. Column
                  minimums now sum to 41.5rem (664px) — inside
                  720px even after the scroll region's border and
                  vertical scrollbar, with spare room for
                  min-content (ref + Copy, longest badge/header
                  words) — so every column, rotation included, is
                  fully visible without sideways scrolling and the
                  sticky Rotate column overlaps nothing. The Rotate
                  button wraps to two lines instead of forcing a
                  10.5rem nowrap column. */}
              <th scope="col">Key / certificate</th>
              <th scope="col">Fingerprint / algorithm</th>
              <th scope="col">Valid from · Created</th>
              <th scope="col">Status · Severity · Rotation</th>
              <th scope="col">Expires</th>
              <th scope="col" className="sticky right-0 z-30 min-w-[6.5rem] bg-canvas-subtle shadow-[-8px_0_8px_-8px_rgba(0,0,0,0.25)]">Rotate</th>
            </tr>
</thead>
            <tbody>
              {visibleItems.map((row) => (
                <tr key={row.id}>
                  <td className="min-w-[8.25rem]">
                    {plainSlug(row.name, 'Name not reported')}
                    <span className="block text-xs text-fg-muted">{plainSlug(row.kind, 'Kind not reported')}</span>
                    <span className="block text-xs text-fg-muted">Ref <CopyableRef id={row.id} label="key reference" /></span>
                    <span className="block text-xs text-fg-muted">Owner: <span className="text-fg">{plainSlug(row.owner, '') || plainSlug(row.ownerName, '') || (
                      cleanText(row.ownerId) ? (
                        <CopyableRef id={row.ownerId!} label="owner reference" />
                      ) : (
                        plainSlug(row.source, 'Owner not reported')
                      )
                    )}</span></span>
                  </td>
                  <td className="min-w-[6.75rem]">{cleanText(row.fingerprint) ? <span className="font-mono text-xs break-all" title={row.fingerprint}>{row.fingerprint!.slice(0, 24)}…</span> : 'Fingerprint not reported'}{cleanText(row.algorithm) ? <span className="block text-xs text-fg-muted">{plainSlug(row.algorithm, 'Algorithm not reported')}</span> : <span className="block text-xs text-fg-muted">Algorithm not reported</span>}</td>
                  <td className="min-w-[6.5rem]">
                    <span className="block">{formatLagosTime(row.notBefore) ?? 'Valid-from not reported'}</span>
                    <span className="block text-xs text-fg-muted">Created {formatLagosTime(row.createdAt) ?? 'not reported'}</span>
                  </td>
                  <td className="min-w-[7rem]">
                    <span className="flex flex-col items-start gap-1">
                      {row.status ? <StatusBadge status={row.status} /> : '—'}
                      {row.severity ? <StatusBadge status={row.severity} /> : null}
                      {row.rotated === true || row.lastRotatedAt ? <StatusBadge status="rotated">Rotated</StatusBadge> : row.rotationDue ? <StatusBadge status="rotation_due">Rotation due</StatusBadge> : cleanText(row.rotationStateLabel) || cleanText(row.rotationState) ? <StatusBadge status={row.rotationState ?? 'current'}>{plainSlug(row.rotationStateLabel, '') || (/rotation[-_ ]due/i.test(row.rotationState!) ? 'Due' : plainSlug(row.rotationState, 'Current'))}</StatusBadge> : 'Not reported'}
                      <span className="text-xs text-fg-muted">{row.lastRotatedAt ? `Last rotated ${formatLagosTime(row.lastRotatedAt) ?? 'not reported'}` : row.lastRotatedAt === null ? 'Never rotated' : 'Last rotated not reported'}</span>
                    </span>
                  </td>
                  <td className="min-w-[6.5rem]">
                    {formatLagosTime(row.expiresAt) ?? 'Expiry not reported'}
                    {daysLeft(row.expiresAt) !== null ? (
                      <span className="block text-xs text-fg-muted">
                        {daysLeft(row.expiresAt)! < 0
                          ? `expired ${Math.abs(daysLeft(row.expiresAt)!)} days ago`
                          : `${daysLeft(row.expiresAt)} days left`}
                      </span>
                    ) : null}
                  </td>
                  <td className="sticky right-0 z-10 min-w-[6.5rem] bg-canvas-elevated shadow-[-8px_0_8px_-8px_rgba(0,0,0,0.25)]">
                    <RoleGate action="mutate">
                      <Button variant="secondary" size="sm" className="h-auto whitespace-normal px-2 py-1.5 text-center leading-tight" onPress={() => setRotateTarget(row)}>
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
