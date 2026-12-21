import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Input, ListBox, Select } from '@heroui/react'
import {
  DataStateView,
  FilterBar,
  FilterField,
  LedgerTable,
  PageHeader,
  SkeletonTable,
  StatusBadge,
  stateForError,
  statusLabel,
  type DataState,
} from '../components/ui'
import RefreshBar from '../components/RefreshBar'
import { fetchInstitutions, fetchOnboarding } from '../api'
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
    Promise.allSettled([fetchInstitutions(), fetchOnboarding()]).then(
      ([institutionsResult, onboardingResult]) => {
        if (institutionsResult.status === 'rejected') {
          setState(stateForError(institutionsResult.reason))
          setLoading(false)
          return
        }
        const onboarding =
          onboardingResult.status === 'fulfilled' ? onboardingResult.value : []
        setItems(mergeSubmissions(institutionsResult.value, onboarding))
        setLoaded(true)
        setLoading(false)
        setLastUpdated(new Date())
        if (institutionsResult.value.length === 0) {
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
        (value) => ({ value, label: statusLabel(value) }),
      ),
    [items],
  )
  const counts = useMemo(
    () => ({
      total: items.length,
      approved: items.filter((r) => r.kybStatus === 'APPROVED' || r.kybStatus === 'KYB_APPROVED').length,
      pending: items.filter((r) => ['PENDING', 'WAITING', 'ADDITIONAL_INFO_REQUIRED'].includes(r.kybStatus ?? '')).length,
      expiryAttention: items.filter(
        (r) => kybExpiryState(r.kybExpiresAt, r.kybExpired, now) !== null,
      ).length,
    }),
    [items, now],
  )

  return (
    <>
      <PageHeader
        title="KYB / KYC"
        breadcrumbs={[{ label: 'Institutions', href: '/institutions' }, { label: 'KYB / KYC' }]}
      />
      <RefreshBar lastUpdated={lastUpdated} fetchMs={null} loading={loading} onRefresh={load} />
      {state.status !== 'loading' && state.status !== 'empty' ? (
        <DataStateView state={state} onRetry={load} />
      ) : !loaded ? (
        <SkeletonTable cols={7} />
      ) : items.length === 0 ? (
        <DataStateView state={state} onRetry={load} />
      ) : (
        <>
          <p className="py-2 text-sm text-fg" aria-live="polite">
            {counts.total} submissions · {counts.approved} approved · {counts.pending} pending
            KYB · {counts.expiryAttention} expired or expiring soon
          </p>
          <FilterBar>
            <FilterField label="Search by name">
              <Input
                aria-label="Search submissions by name"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Institution name…"
              />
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
                  <th scope="col">KYB status</th>
                  <th scope="col">KYB expiry</th>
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
                        {row.kybStatus ? <StatusBadge status={row.kybStatus}>{lifecycleLabel(row.kybStatus)}</StatusBadge> : '—'}
                      </td>
                      <td>
                        {formatLagosTime(row.kybExpiresAt) ?? '—'}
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
                      <td>{formatLagosTime(row.submittedAt) ?? '—'}</td>
                      <td>
                        {row.decidedBy ?? '—'}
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
