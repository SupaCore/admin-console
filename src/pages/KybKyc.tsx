import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Button, Input } from '@heroui/react'
import { ListBox, Select } from '../components/ui/Select'
import {
  DataStateView,
  FilterBar,
  FilterField,
  LedgerTable,
  Modal,
  PageHeader,
  SkeletonTable,
  StatusBadge,
  drawerButtonClass,
  stateForError,
  type DataState,
} from '../components/ui'
import { PendingToast, usePendingToast } from '../components/forms'
import { RoleGate } from '../auth/session-context'
import RefreshBar from '../components/RefreshBar'
import {
  fetchInstitutionsPage,
  fetchOnboardingPage,
  humanErrorMessage,
  newIdempotencyKey,
  runInstitutionKybBackfill,
  type KybBackfillResult,
  type ListSummary,
} from '../api'
import { groupCount, scopedCount, summaryCount, isPendingKyb } from '../lib/summaryCounts'
import { formatLagosTime } from '../lib/money'
import { jurisdictionLabel } from './institutionShared'
import { isApprovedKyb, kybAction, kybExpiryState, lifecycleLabel, mergeSubmissions, pendingKybGroupCount, resolveKybDisplay, type KybSubmission } from './kybShared'

/**
 * KYB / KYC (`/kyb`) — Wave B. Its own page: every submission
 * by institution name with its real KYB state (derived from
 * institution status until the backend enriches the row),
 * expiry, onboarding state and decision record. The action
 * follows the submission: View when active and approved,
 * Approve when onboarded, Onboard when not. No drawer, no
 * descriptive cards. Admins also get "Create missing KYB
 * records": the idempotent backfill for institutions with no
 * KYB record yet — it creates waiting records only and
 * approves nobody.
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
  const { toast, showPending, showSuccess, showError, dismiss } = usePendingToast()
  const [backfillOpen, setBackfillOpen] = useState(false)
  const [backfillBusy, setBackfillBusy] = useState(false)
  const [backfillError, setBackfillError] = useState<string | null>(null)
  const [backfillResult, setBackfillResult] = useState<KybBackfillResult | null>(null)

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

  const openBackfill = () => {
    setBackfillError(null)
    setBackfillResult(null)
    setBackfillOpen(true)
  }

  // One user action, one idempotency key. The backend backfill is
  // itself idempotent — existing records are never overwritten and
  // no approval is invented — so a retry after a timeout is safe.
  const runBackfill = async () => {
    if (backfillBusy) return
    setBackfillBusy(true)
    setBackfillError(null)
    showPending('Creating missing KYB records…')
    try {
      const result = await runInstitutionKybBackfill({
        idempotencyKey: newIdempotencyKey(),
      })
      setBackfillResult(result)
      const counts =
        `${result.waitingCreated ?? 'not reported'} waiting records created · ` +
        `${result.engineDraftsCreated ?? 'not reported'} drafts created · ` +
        `${result.existingDecisionRecords ?? 'not reported'} already had a record` +
        (result.institutions !== undefined
          ? ` · ${result.institutions} institutions checked`
          : '')
      if (result.failed.length > 0) {
        showError(
          `Some KYB records could not be created (${result.failed.length} failed). ${counts}.`,
        )
      } else {
        showSuccess(`Missing KYB records created. ${counts}.`)
        setBackfillOpen(false)
      }
      load()
    } catch (error: unknown) {
      const message = humanErrorMessage(
        error,
        'Creating the missing KYB records failed. Nothing was approved — try again.',
      )
      setBackfillError(message)
      showError(message)
    } finally {
      setBackfillBusy(false)
    }
  }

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
    const rowApproved = items.filter((r) => isApprovedKyb(r.kybStatus)).length
    const rowPending = items.filter((r) => isPendingKyb(r.kybStatus)).length
    // Same pending definition as Institutions (directory count
    // first, then the full undecided-spelling group), so the two
    // headers can never disagree about the same institutions.
    const approved = kybUnavailable
      ? null
      : scopedCount(
          groupCount(summary?.kybByStatus, 'approved', 'kyb_approved'),
          rowApproved,
        )
    const pending = kybUnavailable
      ? null
      : scopedCount(
          summary?.directoryKybPending ??
            summary?.directoryPending ??
            pendingKybGroupCount(summary?.kybByStatus) ??
            summaryCount(summary, 'kybPending'),
          rowPending,
        )
    // Returned page is the whole set: rows win over summary
    // groupings, so the header always matches the table.
    const fullSetReturned = total.scope === 'full' && total.value <= items.length
    return {
      total: total.value,
      approved:
        approved === null || !fullSetReturned
          ? approved
          : { value: rowApproved, scope: 'full' as const },
      pending:
        pending === null || !fullSetReturned
          ? pending
          : { value: rowPending, scope: 'full' as const },
      onboardingTotal: summaryCount(onboardingSummary, 'total'),
      expiryAttention: items.filter(
        (r) => kybExpiryState(r.kybExpiresAt, r.kybExpired, now) !== null,
      ).length,
      pageScoped: !fullSetReturned && (total.scope === 'page' || approved?.scope === 'page'),
    }
  }, [items, now, summary, onboardingSummary])

  return (
    <>
      <PageHeader
        title="KYB / KYC"
        breadcrumbs={[{ label: 'Institutions', href: '/institutions' }, { label: 'KYB / KYC' }]}
        actions={
          <RoleGate action="mutate" label="Create missing KYB records">
            <Button
              variant="primary"
              size="sm"
              isDisabled={loading || backfillBusy}
              onPress={openBackfill}
            >
              Create missing KYB records
            </Button>
          </RoleGate>
        }
      />
      <RefreshBar lastUpdated={lastUpdated} fetchMs={null} loading={loading} onRefresh={load} />
      <PendingToast toast={toast} onDismiss={dismiss} />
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
                        {(() => { const kyb = resolveKybDisplay({ status: row.institutionStatus, kybStatus: row.kybStatus, kybExpiresAt: row.kybExpiresAt, kybExpired: row.kybExpired }, now); return (<><StatusBadge status={kyb.status ?? 'unknown'}>{kyb.label}</StatusBadge>{kyb.contradiction ? <span className="block text-xs text-fg-muted">{kyb.contradiction}</span> : null}</>) })()}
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

      <RoleGate action="mutate">
        <Modal
          open={backfillOpen}
          title="Create missing KYB records"
          eyebrow="KYB / KYC"
          onClose={() => {
            if (!backfillBusy) setBackfillOpen(false)
          }}
          footer={
            <>
              <button
                type="button"
                className={drawerButtonClass()}
                disabled={backfillBusy}
                onClick={() => setBackfillOpen(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className={drawerButtonClass('primary')}
                disabled={backfillBusy}
                onClick={() => void runBackfill()}
              >
                {backfillBusy ? 'Creating…' : 'Create missing KYB records'}
              </button>
            </>
          }
        >
          <div className="flex flex-col gap-4">
            <p className="text-sm text-fg-muted">
              Every institution that has no KYB record yet gets a waiting
              record, so it can submit evidence and be decided in the
              Compliance Console. Institutions that already have a record
              are left exactly as they are.
            </p>
            <p className="text-sm text-fg-muted">
              This approves nobody. No KYB is marked approved and no
              institution becomes active. It is safe to run again — a
              second run creates nothing that already exists.
            </p>
            {backfillResult ? (
              <div className="text-sm text-fg" role="status">
                <p>
                  {backfillResult.waitingCreated ?? 'Not reported'} waiting
                  records created ·{' '}
                  {backfillResult.engineDraftsCreated ?? 'not reported'}{' '}
                  drafts created ·{' '}
                  {backfillResult.existingDecisionRecords ?? 'not reported'}{' '}
                  already had a record
                  {backfillResult.institutions !== undefined
                    ? ` · ${backfillResult.institutions} institutions checked`
                    : ''}
                  .
                </p>
                {backfillResult.failed.length > 0 ? (
                  <p className="mt-2 font-medium text-danger-text">
                    {backfillResult.failed.length} could not be finished.
                    Running this again is safe — records already created
                    are left as they are.
                  </p>
                ) : null}
              </div>
            ) : null}
            {backfillError ? (
              <p className="text-sm font-medium text-danger-text" role="alert">
                {backfillError}
              </p>
            ) : null}
          </div>
        </Modal>
      </RoleGate>
    </>
  )
}
