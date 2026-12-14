import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Button, Input, ListBox, Select } from '@heroui/react'
import {
  DataStateView,
  Drawer,
  FilterBar,
  FilterField,
  LedgerDl,
  LedgerTable,
  PageHeader,
  SkeletonTable,
  StatusBadge,
  drawerButtonClass,
  stateForError,
  type DataState,
} from '../components/ui'
import RefreshBar from '../components/RefreshBar'
import {
  fetchInstitutionDetail,
  fetchInstitutions,
  fetchOnboarding,
  newIdempotencyKey,
  updateInstitutionStatus,
  type InstitutionDetail,
  type InstitutionSummary,
  type OnboardingRecord,
} from '../api'
import { formatLagosTime } from '../lib/money'
import { InstitutionOperations } from './institutions/InstitutionOperations'

/**
 * Institutions & onboarding (`/institutions`) — settlement-ledger
 * directory: name-first search/filter, dense ledger table, detail
 * in a right properties drawer. Phase A3 data contract:
 *
 * Calls E72 list (proxy, EXISTS), E76 detail (KYB status + expiry,
 * rails/corridors enabled, onboarding + certification state) and E77
 * onboarding list (proxy, EXISTS). An institution with expired KYB shows
 * as expired with the expiry date. An E77 failure shows "onboarding
 * unavailable" in the card — it never fails the institutions list.
 *
 * Approve/suspend is a status change (E75) that writes an audit record.
 * Suspend is dual control in Phase A4 (B-23): until then the page says
 * so plainly next to the action. Full onboarding workflow (KYB document
 * upload, approval chain) is OUT of v1 — status view only.
 */
function kybLabel(detail: InstitutionDetail, now: number): { text: string; expired: boolean } {
  if (!detail.kybExpiresAt) {
    return { text: `${detail.kybStatus ?? 'unknown'} (no expiry returned)`, expired: false }
  }
  const expiry = new Date(detail.kybExpiresAt)
  const expired = !Number.isNaN(expiry.getTime()) && expiry.getTime() < now
  return {
    text: `${detail.kybStatus ?? 'unknown'} — expires ${formatLagosTime(detail.kybExpiresAt) ?? detail.kybExpiresAt}${expired ? ' (expired)' : ''}`,
    expired,
  }
}

export default function Institutions() {
  // One "now" for the whole page lifetime: KYB-expiry is judged against a
  // stable instant, not a fresh Date.now() on every render (oxlint purity).
  const [now] = useState(() => Date.now())
  const [state, setState] = useState<DataState>({ status: 'loading' })
  const [items, setItems] = useState<InstitutionSummary[]>([])
  const [loaded, setLoaded] = useState(false)
  const [onboarding, setOnboarding] = useState<OnboardingRecord[]>([])
  // E77 (onboarding list) is a proxied read that can fail independently of
  // the BFF institutions list — e.g. the certification-engine path
  // mismatch returns 500 for it while E76 succeeds. Tolerate that failure
  // (like the BFF does for the same data) instead of failing the page.
  const [onboardingUnavailable, setOnboardingUnavailable] = useState(false)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [fetchMs, setFetchMs] = useState<number | null>(null)
  const [loading, setLoading] = useState(true)

  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [detail, setDetail] = useState<InstitutionDetail | null>(null)
  const [detailState, setDetailState] = useState<DataState | null>(null)

  const [statusTarget, setStatusTarget] = useState('')
  const [statusReason, setStatusReason] = useState('')
  const [statusState, setStatusState] = useState<DataState | null>(null)
  const [statusResult, setStatusResult] = useState<string | null>(null)

  const load = useCallback(() => {
    const started = Date.now()
    setLoading(true)
    setState({ status: 'loading' })
    setLoaded(false)
    setOnboardingUnavailable(false)
    // Load the two lists independently: an onboarding (E77) failure must
    // not fail the institutions list. Promise.all would reject the whole
    // load on either failure and show an error state with no institutions.
    Promise.allSettled([fetchInstitutions(), fetchOnboarding()]).then(
      ([institutionsResult, onboardingResult]) => {
        if (institutionsResult.status === 'rejected') {
          setState(stateForError(institutionsResult.reason))
          return
        }
        const institutions = institutionsResult.value
        setItems(institutions)
        if (onboardingResult.status === 'fulfilled') {
          setOnboarding(onboardingResult.value)
        } else {
          setOnboarding([])
          setOnboardingUnavailable(true)
        }
        setLoaded(true)
        setLoading(false)
        setLastUpdated(new Date())
        setFetchMs(Date.now() - started)
        if (institutions.length === 0) {
          setState({
            status: 'empty',
            title: 'No institutions yet',
            description:
              'No institutions have been registered. An empty list means no institutions exist — it is not a claim that all institutions are active.',
          })
        }
      },
    )
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const openDetail = (id: string) => {
    setSelectedId(id)
    setDetail(null)
    setDetailState({ status: 'loading' })
    fetchInstitutionDetail(id)
      .then((result) => {
        setDetail(result)
        setDetailState(null)
      })
      .catch((error: unknown) => {
        setDetailState(stateForError(error))
      })
  }

  const submitStatus = (status: string) => {
    if (!selectedId) return
    if (!statusReason.trim()) {
      setStatusState({ status: 'error', message: 'A reason is required. The status change is written to the audit trail.' })
      return
    }
    setStatusState({ status: 'loading' })
    updateInstitutionStatus(selectedId, { status, reason: statusReason }, { idempotencyKey: newIdempotencyKey() })
      .then((updated) => {
        setStatusResult(`Institution ${updated.id} is now ${updated.status ?? status}.`)
        setStatusState(null)
        load()
        openDetail(selectedId)
      })
      .catch((error: unknown) => {
        setStatusState(stateForError(error))
      })
  }

  const [searchParams] = useSearchParams()
  const [query, setQuery] = useState(() => searchParams.get('q') ?? '')
  const [statusFilter, setStatusFilter] = useState('')
  const [kybFilter, setKybFilter] = useState('')
  const filtered = useMemo(
    () =>
      items.filter((row) => {
        const q = query.trim().toLowerCase()
        if (q && !(row.name ?? '').toLowerCase().includes(q)) return false
        if (statusFilter && (row.status ?? '').toLowerCase() !== statusFilter) return false
        if (kybFilter && (row.kybStatus ?? '').toLowerCase() !== kybFilter) return false
        return true
      }),
    [items, query, statusFilter, kybFilter],
  )
  const statuses = useMemo(
    () => [...new Set(items.map((r) => (r.status ?? '').toLowerCase()).filter(Boolean))],
    [items],
  )
  const kybStatuses = useMemo(
    () => [...new Set(items.map((r) => (r.kybStatus ?? '').toLowerCase()).filter(Boolean))],
    [items],
  )
  const selectedName =
    items.find((row) => (row.institutionId ?? row.id) === selectedId)?.name ?? selectedId ?? ''

  const hasData = loaded && items.length > 0

  return (
    <>
      <PageHeader
        title="Institutions"
        breadcrumbs={[{ label: 'Institutions' }, { label: 'Directory' }]}
        description="Who is on the platform, and whether they are verified. An institution with expired KYB shows as expired with the expiry date."
      />
      <RefreshBar lastUpdated={lastUpdated} fetchMs={fetchMs} loading={loading} onRefresh={load} />

      {state.status === 'error' ||
      state.status === 'forbidden' ||
      state.status === 'not-found' ||
      state.status === 'unavailable' ||
      state.status === 'not-configured' ? (
        <DataStateView state={state} onRetry={load} />
      ) : !loaded && state.status === 'loading' ? (
        <SkeletonTable cols={6} />
      ) : !hasData ? (
        <DataStateView state={state} onRetry={load} />
      ) : null}

      {hasData ? (
        <>
          <FilterBar>
            <FilterField label="Search by name">
              <Input
                aria-label="Search institutions by name"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Institution name…"
              />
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
                    <ListBox.Item key="" id="">
                      All statuses
                    </ListBox.Item>
                    {statuses.map((s) => (
                      <ListBox.Item key={s} id={s}>
                        {s}
                      </ListBox.Item>
                    ))}
                  </ListBox>
                </Select.Popover>
              </Select>
            </FilterField>
            <FilterField label="KYB">
              <Select
                aria-label="KYB filter"
                selectedKey={kybFilter}
                onSelectionChange={(key) => setKybFilter(key == null ? '' : String(key))}
              >
                <Select.Trigger>
                  <Select.Value />
                  <Select.Indicator />
                </Select.Trigger>
                <Select.Popover>
                  <ListBox>
                    <ListBox.Item key="" id="">
                      All KYB states
                    </ListBox.Item>
                    {kybStatuses.map((s) => (
                      <ListBox.Item key={s} id={s}>
                        {s}
                      </ListBox.Item>
                    ))}
                  </ListBox>
                </Select.Popover>
              </Select>
            </FilterField>
          </FilterBar>
          <LedgerTable label="Institutions">
            <thead>
              <tr>
                <th>Institution</th>
                <th>Status</th>
                <th>KYB status</th>
                <th>KYB expiry</th>
                <th>Detail</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((row) => {
                const id = row.institutionId ?? row.id
                const expired = row.kybExpiresAt
                  ? new Date(row.kybExpiresAt).getTime() < now
                  : false
                return (
                  <tr key={id} onClick={() => openDetail(id)} className="cursor-pointer">
                    <td>
                      <span className="font-semibold text-fg">{row.name ?? '—'}</span>
                      <span className="block font-mono text-[11.5px] text-fg-muted">{id}</span>
                    </td>
                    <td>{row.status ? <StatusBadge status={row.status} /> : '—'}</td>
                    <td>
                      {row.kybStatus ?? '—'}
                      {expired ? ' (expired)' : ''}
                    </td>
                    <td>{formatLagosTime(row.kybExpiresAt) ?? '—'}</td>
                    <td>
                      <button
                        type="button"
                        className={drawerButtonClass()}
                        onClick={(event) => {
                          event.stopPropagation()
                          openDetail(id)
                        }}
                      >
                        View detail
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </LedgerTable>
          <p className="py-2 text-xs text-fg-muted" aria-live="polite">
            {filtered.length} of {items.length} institutions
          </p>
        </>
      ) : null}

      {loaded ? (
        <InstitutionOperations
          institutions={items}
          onboarding={onboarding}
          onboardingUnavailable={onboardingUnavailable}
          onChanged={load}
        />
      ) : null}

      <Drawer
        open={selectedId != null}
        title={selectedName}
        eyebrow="Institutions / Detail"
        onClose={() => setSelectedId(null)}
      >
        {detailState ? <DataStateView state={detailState} /> : null}
        {detail ? (
          <div className="flex flex-col gap-4">
            {(() => {
              const kyb = kybLabel(detail, now)
              return (
                <p className="text-sm">
                  KYB: <span className="text-fg">{kyb.text}</span>
                  {kyb.expired ? (
                    <span>
                      {' '}
                      — an expired-KYB institution must not appear as active, and suspending it
                      blocks new initiations for that institution.
                    </span>
                  ) : null}
                </p>
              )
            })()}
            <LedgerDl
              rows={[
                { term: 'Reference', value: <span className="font-mono text-xs">{selectedId}</span> },
                {
                  term: 'Status',
                  value: detail.status ? <StatusBadge status={detail.status} /> : '—',
                },
                {
                  term: 'Rails enabled',
                  value: detail.rails && detail.rails.length > 0 ? detail.rails.join(', ') : 'none returned',
                },
                {
                  term: 'Corridors enabled',
                  value:
                    detail.corridors && detail.corridors.length > 0
                      ? detail.corridors.join(', ')
                      : 'none returned',
                },
                { term: 'Contact', value: detail.contact ?? '—' },
                { term: 'Onboarding', value: detail.onboardingStatus ?? '—' },
                { term: 'Certification', value: detail.certificationStatus ?? '—' },
              ]}
            />
            <div className="flex flex-col gap-3 border-t border-line-strong pt-4">
              <h3 className="text-xs font-bold uppercase tracking-[0.13em] text-fg">
                Approve / suspend
              </h3>
              <p className="text-sm text-fg-muted">
                Suspending an institution is dual control in Phase A4 (B-23). Until then this
                status change executes via E75 and is written to the audit trail — it is not yet
                dual-controlled, and the page says so rather than implying a second approval
                happened.
              </p>
              <label className="flex flex-col gap-1 text-sm text-fg-muted">
                New status
                <Select
                  aria-label="New institution status"
                  selectedKey={statusTarget}
                  onSelectionChange={(key) => setStatusTarget(key == null ? '' : String(key))}
                >
                  <Select.Trigger>
                    <Select.Value />
                    <Select.Indicator />
                  </Select.Trigger>
                  <Select.Popover>
                    <ListBox>
                      {['approved', 'suspended', 'active', 'inactive'].map((s) => (
                        <ListBox.Item key={s} id={s}>
                          {s}
                        </ListBox.Item>
                      ))}
                    </ListBox>
                  </Select.Popover>
                </Select>
              </label>
              <label className="flex flex-col gap-1 text-sm text-fg-muted">
                Reason (written to the audit trail)
                <Input
                  aria-label="Status change reason"
                  value={statusReason}
                  onChange={(e) => setStatusReason(e.target.value)}
                  placeholder="Why is this status changing?"
                />
              </label>
              <div>
                <Button
                  variant="primary"
                  size="sm"
                  isDisabled={!statusTarget}
                  onPress={() => submitStatus(statusTarget)}
                >
                  Apply status change
                </Button>
              </div>
              {statusState ? <DataStateView state={statusState} /> : null}
              {statusResult ? <p className="text-sm text-fg">{statusResult}</p> : null}
            </div>
          </div>
        ) : null}
      </Drawer>
    </>
  )
}
