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
import { fetchInstitutions, type InstitutionSummary } from '../api'
import { formatLagosTime } from '../lib/money'
import { InstitutionOperations } from './institutions/InstitutionOperations'
import { institutionTypeLabel, jurisdictionLabel } from './institutionShared'
import { deriveKybStatus, kybExpiryState } from './kybShared'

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
    fetchInstitutions()
      .then((result) => {
        setItems(result)
        setLoaded(true)
        setLoading(false)
        setLastUpdated(new Date())
        if (result.length === 0) {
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
          !`${row.name ?? ''} ${row.legalName ?? ''} ${row.jurisdiction ?? ''} ${row.institutionType ?? ''} ${row.contactName ?? ''} ${row.contactEmail ?? ''} ${row.registrationNumber ?? ''}`
            .toLowerCase()
            .includes(q)
        )
          return false
        if (statusFilter && (row.status ?? '').toLowerCase() !== statusFilter) return false
        if (kybFilter && (deriveKybStatus(row) ?? '').toLowerCase() !== kybFilter) return false
        if (
          jurisdictionFilter &&
          (row.jurisdiction ?? '').toLowerCase() !== jurisdictionFilter
        )
          return false
        return true
      }),
    [items, query, statusFilter, kybFilter, jurisdictionFilter],
  )
  const statuses = useMemo(
    () =>
      [...new Set(items.map((r) => (r.status ?? '').toLowerCase()).filter(Boolean))].map(
        (value) => ({ value, label: statusLabel(value) }),
      ),
    [items],
  )
  const kybStatuses = useMemo(
    () =>
      [
        ...new Set(
          items.map((r) => (deriveKybStatus(r) ?? '').toLowerCase()).filter(Boolean),
        ),
      ].map((value) => ({ value, label: statusLabel(value) })),
    [items],
  )
  const jurisdictions = useMemo(
    () =>
      [...new Set(items.map((r) => r.jurisdiction ?? '').filter(Boolean))].map((value) => ({
        value: value.toLowerCase(),
        label: jurisdictionLabel(value),
      })),
    [items],
  )
  const counts = useMemo(
    () => ({
      total: items.length,
      active: items.filter((r) => (r.status ?? '').toUpperCase() === 'ACTIVE').length,
      pendingKyb: items.filter((r) => deriveKybStatus(r) === 'PENDING').length,
      suspended: items.filter((r) => (r.status ?? '').toUpperCase() === 'SUSPENDED').length,
    }),
    [items],
  )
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
      {state.status !== 'loading' && state.status !== 'empty' ? (
        <DataStateView state={state} onRetry={load} />
      ) : !loaded ? (
        <SkeletonTable cols={7} />
      ) : !hasData ? (
        <DataStateView state={state} onRetry={load} />
      ) : (
        <>
          <p className="py-2 text-sm text-fg" aria-live="polite">
            {counts.total} institutions · {counts.active} active · {counts.pendingKyb} of{' '}
            {counts.total} pending KYB · {counts.suspended} suspended
          </p>
          <FilterBar>
            <FilterField label="Search by name">
              <Input
                aria-label="Search institutions by name"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Institution name…"
              />
            </FilterField>
            {filterSelect('Status', statusFilter, setStatusFilter, statuses, 'All statuses')}
            {filterSelect('KYB', kybFilter, setKybFilter, kybStatuses, 'All KYB states')}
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
                  <th scope="col">Institution</th>
                  <th scope="col">Type</th>
                  <th scope="col">Status</th>
                  <th scope="col">KYB</th>
                  <th scope="col">KYB expiry</th>
                  <th scope="col">Jurisdiction</th>
                  <th scope="col">Created</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((row) => {
                  const id = row.institutionId ?? row.id
                  const kyb = deriveKybStatus(row)
                  const expiry = kybExpiryState(row.kybExpiresAt, row.kybExpired, now)
                  return (
                    <tr key={id}>
                      <td>
                        <Link
                          className="font-semibold text-accent-text underline"
                          to={`/institutions/${id}`}
                        >
                          {row.name ?? '—'}
                        </Link>
                        {row.legalName && row.legalName !== row.name ? (
                          <span className="block text-xs text-fg-muted">{row.legalName}</span>
                        ) : null}
                      </td>
                      <td>{institutionTypeLabel(row.institutionType)}</td>
                      <td>{row.status ? <StatusBadge status={row.status} /> : '—'}</td>
                      <td>
                        {kyb ? <StatusBadge status={kyb} /> : '—'}
                        {expiry === 'expired' ? ' (expired)' : ''}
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
      {loaded ? <InstitutionOperations onChanged={load} /> : null}
    </>
  )
}
