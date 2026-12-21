import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Input } from '@heroui/react'
import { ListBox, Select } from '../components/ui/Select'
import {
  DataStateView,
  FilterBar,
  FilterField,
  LedgerTable,
  PageHeader,
  SkeletonTable,
  StatusBadge,
  stateForError,
  type DataState,
} from '../components/ui'
import RefreshBar from '../components/RefreshBar'
import { fetchInstitutionsPage, fetchOnboardingPage, type ListSummary } from '../api'
import { groupCount, scopedCount, summaryCount, isPendingKyb, pendingKybCount } from '../lib/summaryCounts'
import { formatLagosTime } from '../lib/money'
import { jurisdictionLabel } from './institutionShared'
import { kybAction, kybExpiryState, lifecycleLabel, mergeSubmissions, type KybSubmission } from './kybShared'

/**
 * KYB / KYC (`/kyb`) — Wave B. Its own page: every submission
 * by institution name with its real KYB state (derived from
 * institution status until the backend enriches the row),
 * expiry, onboarding state and decision record. The action
 * follows the submission: View when active and approved,
 * Approve when onboarded, Onboard when not. No drawer, no
 * descriptive cards.
 */
export default function KybKyc() {
  const [searchParams] = useSearchParams()
  const [items, setItems] = useState<KybSubmission[]>([])
  const [summary, setSummary] = useState<ListSummary | undefined>(undefined)
  const [onboardingSummary, setOnboardingSummary] = useState<ListSummary | undefined>(undefined)
  const [state, setState] = useState<DataState>({ status: 'loading' })
  const [loaded, setLoaded] = useState(false)
  const [loading, setLoading] = useState(true)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [query, setQuery] = useState(() => searchParams.get('q') ?? '')
  const [kybFilter, setKybFilter] = useState('')
  const [onboardedFilter, setOnboardedFilter] = useState('')
  const [now] = useState(() => Date.now())

  const load = useCallback(() => {
    setLoading(true)
    setState({ status: 'loading' })
    setLoaded(false)
    Promise.allSettled([fetchInstitutionsPage(), fetchOnboardingPage()]).then(
      ([institutionsResult, onboardingResult]) => {
        if (institutionsResult.status === 'rejected') {
          setState(stateForError(institutionsResult.reason))
          setLoading(false)
          return
        }
        const onboarding =
          onboardingResult.status === 'fulfilled' ? onboardingResult.value.items : []
        setSummary(institutionsResult.value.meta?.summary)
        setOnboardingSummary(
          onboardingResult.status === 'fulfilled'
            ? onboardingResult.value.meta?.summary
            : undefined,
        )
        setItems(mergeSubmissions(institutionsResult.value.items, onboarding))
        setLoaded(true)
        setLoading(false)
        setLastUpdated(new Date())
        if (institutionsResult.value.items.length === 0) {
          setState({ status: 'empty', title: 'No submissions', description: '' })
        }
      },
    )
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const filtered = useMemo(
    () =>
      items.filter((row) => {
        const q = query.trim().toLowerCase()
        if (
          q &&
          !`${row.name} ${row.legalName ?? ''} ${row.jurisdiction ?? ''} ${row.contactName ?? ''} ${row.contactEmail ?? ''}`
            .toLowerCase()
            .includes(q)
        )
          return false
        if (kybFilter && (row.kybStatus ?? '').toLowerCase() !== kybFilter) return false
        if (onboardedFilter === 'onboarded' && !row.onboarded) return false
        if (onboardedFilter === 'not-onboarded' && row.onboarded) return false
        return true
      }),
    [items, query, kybFilter, onboardedFilter],
  )
  const kybStatuses = useMemo(
    () =>
      [...new Set(items.map((r) => (r.kybStatus ?? '').toLowerCase()).filter(Boolean))].map(
        (value) => ({ value, label: lifecycleLabel(value) }),
      ),
    [items],
  )
  // Full-set counts from meta.summary; expiry attention has no
  // backend summary, so it stays a returned-page count, labelled.
  const counts = useMemo(() => {
    const total = scopedCount(summaryCount(summary, 'total'), items.length)
    const kybUnavailable = summary?.kybScope === 'unavailable-over-200'
    const approved = kybUnavailable
      ? null
      : scopedCount(
          groupCount(summary?.kybByStatus, 'approved', 'kyb_approved'),
          items.filter((r) => r.kybStatus === 'APPROVED' || r.kybStatus === 'KYB_APPROVED').length,
        )
    const pending = kybUnavailable
      ? null
      : scopedCount(
          pendingKybCount(summary?.kybByStatus) ??
            summaryCount(summary, 'kybPending'),
          items.filter((r) => isPendingKyb(r.kybStatus)).length,
        )
    return {
      total: total.value,
      approved,
      pending,
      onboardingTotal: summaryCount(onboardingSummary, 'total'),
      expiryAttention: items.filter(
        (r) => kybExpiryState(r.kybExpiresAt, r.kybExpired, now) !== null,
      ).length,
      pageScoped: total.scope === 'page' || approved?.scope === 'page',
    }
  }, [items, now, summary, onboardingSummary])

  return (
    <>
      <PageHeader
        title="KYB / KYC"
        breadcrumbs={[{ label: 'Institutions', href: '/institutions' }, { label: 'KYB / KYC' }]}
      />
      <RefreshBar lastUpdated={lastUpdated} fetchMs={null} loading={loading} onRefresh={load} />
      <p className="mb-3 text-sm text-fg-muted">
        KYB checks the business itself. An institution is not active until KYB is approved
        and a second admin activates it.
      </p>
      {state.status !== 'loading' && state.status !== 'empty' ? (
        <DataStateView state={state} onRetry={load} />
      ) : !loaded ? (
        <SkeletonTable cols={7} />
      ) : items.length === 0 ? (
        <DataStateView state={state} onRetry={load} />
      ) : (
        <>
          <p className="py-2 text-sm text-fg" aria-live="polite">
            {counts.total} submissions ·{' '}
            {counts.approved === null ? 'approved count unavailable' : `${counts.approved.value} approved`} ·{' '}
            {counts.pending === null ? 'pending KYB count unavailable' : `${counts.pending.value} pending KYB`}
            {counts.onboardingTotal !== undefined
              ? ` · ${counts.onboardingTotal} onboarding records`
              : ''}{' '}
            · {counts.expiryAttention} expired or expiring soon (returned page)
            {counts.pageScoped ? ' · counts cover the returned page only' : ''}
          </p>
          <FilterBar>
            <FilterField label="Search submissions">
              <Input
                aria-label="Search submissions by name"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Name, legal name or contact…"
              />
            </FilterField>
            <FilterField label="KYB status">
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
                      All KYB statuses
                    </ListBox.Item>
                    {kybStatuses.map((s) => (
                      <ListBox.Item key={s.value} id={s.value}>
                        {s.label}
                      </ListBox.Item>
                    ))}
                  </ListBox>
                </Select.Popover>
              </Select>
            </FilterField>
            <FilterField label="Onboarding">
              <Select
                aria-label="Onboarding filter"
                selectedKey={onboardedFilter}
                onSelectionChange={(key) =>
                  setOnboardedFilter(key == null ? '' : String(key))
                }
              >
                <Select.Trigger>
                  <Select.Value />
                  <Select.Indicator />
                </Select.Trigger>
                <Select.Popover>
                  <ListBox>
                    <ListBox.Item key="" id="">
                      All
                    </ListBox.Item>
                    <ListBox.Item key="onboarded" id="onboarded">
                      Onboarded
                    </ListBox.Item>
                    <ListBox.Item key="not-onboarded" id="not-onboarded">
                      Not onboarded
                    </ListBox.Item>
                  </ListBox>
                </Select.Popover>
              </Select>
            </FilterField>
          </FilterBar>
          {filtered.length === 0 ? (
            <p className="text-sm text-fg-muted">No submissions match.</p>
          ) : (
            <LedgerTable label="KYB / KYC submissions">
              <thead>
                <tr>
                  <th scope="col">Institution</th>
                  <th scope="col">Type</th>
                  <th scope="col">KYB status</th>
                  <th scope="col">KYB expires</th>
                  <th scope="col">Onboarding status</th>
                  <th scope="col">Submitted</th>
                  <th scope="col">Decided by</th>
                  <th scope="col">Action</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((row) => {
                  const expiry = kybExpiryState(row.kybExpiresAt, row.kybExpired, now)
                  const action = kybAction(row)
                  return (
                    <tr key={row.institutionId}>
                      <td>
                        <Link
                          className="font-semibold text-accent-text underline"
                          to={`/kyb/${row.institutionId}`}
                        >
                          {row.name}
                        </Link>
                        {row.jurisdiction ? (
                          <span className="block text-xs text-fg-muted">
                            {jurisdictionLabel(row.jurisdiction)}
                          </span>
                        ) : null}
                      </td>
                      <td>
                        {row.institutionType ? row.institutionType.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()) : <span className="text-fg-muted">Type not recorded</span>}
                      </td>
                      <td>
                        {row.kybStatus ? <StatusBadge status={row.kybStatus}>{lifecycleLabel(row.kybStatus, row.institutionStatus)}</StatusBadge> : <span className="text-fg-muted">KYB status not reported</span>}
                      </td>
                      <td>
                        {formatLagosTime(row.kybExpiresAt) ?? 'No expiry recorded'}
                        {expiry === 'expired' ? (
                          <span className="block text-xs font-semibold text-danger-text">
                            Expired
                          </span>
                        ) : expiry === 'expiring' ? (
                          <span className="block text-xs font-semibold text-danger-text">
                            Expires within 30 days
                          </span>
                        ) : null}
                      </td>
                      <td>
                        {row.onboardingStatus ? (
                          <StatusBadge status={row.onboardingStatus} />
                        ) : (
                          'Not onboarded'
                        )}
                      </td>
                      <td>{formatLagosTime(row.submittedAt) ?? (row.onboarded ? 'Submitted date not recorded' : 'Not submitted yet')}</td>
                      <td>
                        {row.decidedBy ?? (row.decidedAt ? `Decided ${formatLagosTime(row.decidedAt) ?? ''} — decider not recorded` : ['APPROVED', 'KYB_APPROVED', 'REJECTED'].includes((row.kybStatus ?? '').toUpperCase()) ? 'Decider not recorded' : 'Not decided yet')}
                        {row.decisionReason ? (
                          <span className="block text-xs text-fg-muted">
                            {row.decisionReason}
                          </span>
                        ) : null}
                      </td>
                      <td>
                        <Link
                          className="font-semibold text-accent-text underline"
                          title={action === 'activate' ? 'KYB approved — activate on the institution page' : undefined}
                          to={action === 'activate' ? `/institutions/${row.institutionId}` : `/kyb/${row.institutionId}`}
                        >
                          {action === 'view'
                            ? 'View'
                            : action === 'activate'
                              ? 'Activate'
                              : 'Onboard'}
                        </Link>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </LedgerTable>
          )}
          <p className="py-2 text-xs text-fg-muted" aria-live="polite">
            {filtered.length} of {items.length} submissions
          </p>
        </>
      )}
    </>
  )
}
