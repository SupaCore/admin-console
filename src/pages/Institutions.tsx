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
import { fetchInstitutionsPage, type InstitutionSummary, type ListSummary } from '../api'
import { groupCount, scopedCount, summaryCount } from '../lib/summaryCounts'
import { formatLagosTime } from '../lib/money'
import { InstitutionOperations } from './institutions/InstitutionOperations'
import { institutionTypeLabel, jurisdictionLabel } from './institutionShared'
import { cleanDisplayName, institutionDisplayName, kybExpiryState, pendingKybGroupCount, resolveInstitutionDisplay } from './kybShared'

/**
 * Institutions (`/institutions`) — Wave B directory.
 * Name-first reactive search, status/KYB/jurisdiction filters,
 * row opens the institution detail page. KYB falls back to a
 * status-derived value when the backend has not enriched the
 * row, so the column and filter are never blank. No drawer, no
 * descriptive cards.
 */
export default function Institutions() {
  const [searchParams] = useSearchParams()
  const [items, setItems] = useState<InstitutionSummary[]>([])
  const [summary, setSummary] = useState<ListSummary | undefined>(undefined)
  const [state, setState] = useState<DataState>({ status: 'loading' })
  const [loaded, setLoaded] = useState(false)
  const [loading, setLoading] = useState(true)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [query, setQuery] = useState(() => searchParams.get('q') ?? '')
  const [statusFilter, setStatusFilter] = useState('')
  const [kybFilter, setKybFilter] = useState('')
  const [jurisdictionFilter, setJurisdictionFilter] = useState('')
  const [now] = useState(() => Date.now())

  const load = useCallback(() => {
    setLoading(true)
    setState({ status: 'loading' })
    setLoaded(false)
    fetchInstitutionsPage()
      .then((result) => {
        setItems(result.items)
        setSummary(result.meta?.summary)
        setLoaded(true)
        setLoading(false)
        setLastUpdated(new Date())
        if (result.items.length === 0) {
          setState({ status: 'empty', title: 'No institutions yet', description: '' })
        }
      })
      .catch((error: unknown) => {
        setLoading(false)
        setState(stateForError(error))
      })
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
          !`${institutionDisplayName(row)} ${cleanDisplayName(row.legalName, [row.id, row.institutionId]) ?? ''} ${row.jurisdiction ?? ''} ${row.institutionType ?? ''} ${row.contactName ?? ''} ${row.contactEmail ?? ''} ${row.registrationNumber ?? ''}`
            .toLowerCase()
            .includes(q)
        )
          return false
        const display = resolveInstitutionDisplay(row, now)
        if (statusFilter && (display.lifecycleStatus ?? '').toLowerCase() !== statusFilter) return false
        if (kybFilter && (display.kyb.status ?? '').toLowerCase() !== kybFilter) return false
        if (
          jurisdictionFilter &&
          (row.jurisdiction ?? '').toLowerCase() !== jurisdictionFilter
        )
          return false
        return true
      }),
    [items, query, statusFilter, kybFilter, jurisdictionFilter, now],
  )
  // Filter options come from the same shared derivation as the
  // row badges, so a filter can never offer "Pending KYB" for a
  // row whose KYB badge says approved (or the reverse).
  const statuses = useMemo(() => {
    const byValue = new Map<string, string>()
    for (const row of items) {
      const display = resolveInstitutionDisplay(row, now)
      const value = (display.lifecycleStatus ?? '').toLowerCase()
      if (value && !byValue.has(value)) byValue.set(value, display.lifecycleLabel)
    }
    return [...byValue].map(([value, label]) => ({ value, label }))
  }, [items, now])
  const kybStatuses = useMemo(() => {
    const byValue = new Map<string, string>()
    for (const row of items) {
      const display = resolveInstitutionDisplay(row, now)
      const value = (display.kyb.status ?? '').toLowerCase()
      if (value && !byValue.has(value)) byValue.set(value, display.kyb.label)
    }
    return [...byValue].map(([value, label]) => ({ value, label }))
  }, [items, now])
  const jurisdictions = useMemo(
    () =>
      [...new Set(items.map((r) => r.jurisdiction ?? '').filter(Boolean))].map((value) => ({
        value: value.toLowerCase(),
        label: jurisdictionLabel(value),
      })),
    [items],
  )
  // Full-set counts from meta.summary (the returned page is capped
  // at 100 rows); page counts only as a labelled fallback when the
  // backend sent no summary. KYB pending is null in the summary
  // when the set is over the backend's 200-row enrichment bound —
  // then it is unavailable, not the page count dressed as total.
  const counts = useMemo(() => {
    const total = scopedCount(summaryCount(summary, 'total'), items.length)
    const active = scopedCount(
      groupCount(summary?.byStatus, 'active'),
      items.filter((r) => (r.status ?? '').toUpperCase() === 'ACTIVE').length,
    )
    const suspended = scopedCount(
      groupCount(summary?.byStatus, 'suspended'),
      items.filter((r) => (r.status ?? '').toUpperCase() === 'SUSPENDED').length,
    )
    const kybUnavailable = summary?.kybScope === 'unavailable-over-200'
    const pendingKyb = kybUnavailable
      ? null
      : scopedCount(
          summary?.directoryKybPending ??
            summary?.directoryPending ??
            pendingKybGroupCount(summary?.kybByStatus) ??
            summaryCount(summary, 'kybPending'),
          items.filter((r) => resolveInstitutionDisplay(r, now).isPendingKyb).length,
        )
    // When the returned page IS the whole set, the rows are the
    // evidence: header counts must equal what the table shows,
    // even if the summary groupings use other spellings or
    // definitions (rewalk23 defects 4/10). A partial page still
    // reads the full-set summary.
    const fullSetReturned = total.scope === 'full' && total.value <= items.length
    const rowPending = items.filter((r) => resolveInstitutionDisplay(r, now).isPendingKyb).length
    const pageScoped =
      !fullSetReturned &&
      (total.scope === 'page' || active.scope === 'page' || pendingKyb?.scope === 'page')
    return {
      total: total.value,
      active: fullSetReturned
        ? items.filter((r) => (r.status ?? '').toUpperCase() === 'ACTIVE').length
        : active.value,
      suspended: fullSetReturned
        ? items.filter((r) => (r.status ?? '').toUpperCase() === 'SUSPENDED').length
        : suspended.value,
      pendingKyb:
        pendingKyb === null
          ? null
          : fullSetReturned
            ? { value: rowPending, scope: 'full' as const }
            : pendingKyb,
      pageScoped,
    }
  }, [items, summary, now])
  const hasData = loaded && items.length > 0

  const filterSelect = (
    label: string,
    value: string,
    onChange: (value: string) => void,
    options: { value: string; label: string }[],
    allLabel: string,
  ) => (
    <FilterField label={label}>
      <Select
        aria-label={`${label} filter`}
        selectedKey={value}
        onSelectionChange={(key) => onChange(key == null ? '' : String(key))}
      >
        <Select.Trigger>
          <Select.Value />
          <Select.Indicator />
        </Select.Trigger>
        <Select.Popover>
          <ListBox>
            <ListBox.Item key="" id="">
              {allLabel}
            </ListBox.Item>
            {options.map((option) => (
              <ListBox.Item key={option.value} id={option.value}>
                {option.label}
              </ListBox.Item>
            ))}
          </ListBox>
        </Select.Popover>
      </Select>
    </FilterField>
  )

  return (
    <>
      <PageHeader
        title="Institutions"
        breadcrumbs={[{ label: 'Institutions' }, { label: 'Directory' }]}
      />
      <RefreshBar lastUpdated={lastUpdated} fetchMs={null} loading={loading} onRefresh={load} />
      {loaded ? <div className="mb-4 flex justify-end"><InstitutionOperations onChanged={load} /></div> : null}
      {state.status !== 'loading' && state.status !== 'empty' ? (
        <DataStateView state={state} onRetry={load} />
      ) : !loaded ? (
        <SkeletonTable cols={7} />
      ) : !hasData ? (
        <DataStateView state={state} onRetry={load} />
      ) : (
        <>
          <p className="break-words py-2 text-sm leading-relaxed text-fg" aria-live="polite">
            {counts.total} institutions · {counts.active} active ·{' '}
            {counts.pendingKyb === null
              ? 'KYB decision count unavailable (over 200 institutions)'
              : `${counts.pendingKyb.value} of ${counts.total} waiting for a KYB decision`}{' '}
            · {counts.suspended} suspended
            {counts.pageScoped ? ' (counts cover the returned page only)' : ''}
            {summary && counts.total > items.length
              ? ` · showing first ${items.length} in the list below`
              : ''}
          </p>
          <FilterBar>
            <FilterField label="Search institutions">
              <Input
                aria-label="Search institutions by name"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Name, legal name or contact…"
              />
            </FilterField>
            {filterSelect('Status', statusFilter, setStatusFilter, statuses, 'All statuses')}
            {filterSelect('KYB status', kybFilter, setKybFilter, kybStatuses, 'All KYB statuses')}
            {jurisdictions.length > 0
              ? filterSelect(
                  'Jurisdiction',
                  jurisdictionFilter,
                  setJurisdictionFilter,
                  jurisdictions,
                  'All jurisdictions',
                )
              : null}
          </FilterBar>
          {filtered.length === 0 ? (
            <p className="text-sm text-fg-muted">No institutions match.</p>
          ) : (
            <LedgerTable label="Institutions">
              <thead>
                <tr>
                  <th scope="col" className="whitespace-nowrap! [overflow-wrap:normal]!">Institution</th>
                  <th scope="col" className="whitespace-nowrap! [overflow-wrap:normal]!">Type</th>
                  <th scope="col" className="whitespace-nowrap! [overflow-wrap:normal]!">Status</th>
                  <th scope="col" className="whitespace-nowrap! [overflow-wrap:normal]!">KYB status</th>
                  <th scope="col" className="whitespace-nowrap! [overflow-wrap:normal]!">KYB expires</th>
                  <th scope="col" className="whitespace-nowrap! [overflow-wrap:normal]!">Jurisdiction</th>
                  <th scope="col" className="whitespace-nowrap! [overflow-wrap:normal]!">Created</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((row) => {
                  const id = row.institutionId ?? row.id
                  const display = resolveInstitutionDisplay(row, now)
                  const kyb = display.kyb
                  const expiry = kybExpiryState(row.kybExpiresAt, row.kybExpired, now)
                  return (
                    <tr key={id}>
                      <td>
                        <Link
                          className="break-words font-semibold text-accent-text underline"
                          to={`/institutions/${id}`}
                        >
                          {institutionDisplayName(row)}
                        </Link>
                        {cleanDisplayName(row.legalName, [row.id, row.institutionId]) &&
                        cleanDisplayName(row.legalName, [row.id, row.institutionId]) !==
                          institutionDisplayName(row) ? (
                          <span className="block text-xs text-fg-muted">
                            {cleanDisplayName(row.legalName, [row.id, row.institutionId])}
                          </span>
                        ) : null}
                      </td>
                      {/* Type words ("Bank") never break mid-word;
                          longer labels wrap at their spaces. */}
                      <td className="min-w-[7rem] [overflow-wrap:normal]! [word-break:normal]!">{institutionTypeLabel(row.institutionType)}</td>
                      <td>{row.status ? <StatusBadge status={display.lifecycleStatus ?? row.status}>{display.lifecycleLabel}</StatusBadge> : '—'}</td>
                      <td>
                        {/* One KYB wording source: the same derived
                            state the filter and header count use.
                            A backend display string shown verbatim
                            could be a raw code or contradict the
                            derived state beside it. */}
                        <span title={kyb.contradiction ?? kyb.label}><StatusBadge status={kyb.status ?? 'unknown'} className="max-w-[14rem]">{kyb.label}</StatusBadge></span>
                        {kyb.contradiction ? <span className="block text-xs text-fg-muted">{kyb.contradiction}</span> : null}
                      </td>
                      <td>
                        {formatLagosTime(row.kybExpiresAt) ?? '—'}
                        {expiry === 'expiring' ? ' (expires soon)' : ''}
                      </td>
                      <td>{jurisdictionLabel(row.jurisdiction)}</td>
                      <td>{formatLagosTime(row.createdAt) ?? '—'}</td>
                    </tr>
                  )
                })}
              </tbody>
            </LedgerTable>
          )}
          <p className="py-2 text-xs text-fg-muted" aria-live="polite">
            {filtered.length} of {items.length} institutions
          </p>
        </>
      )}
    </>
  )
}
