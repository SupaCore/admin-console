import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Button, Input } from '@heroui/react'
import { ListBox, Select } from '../components/ui/Select'
import {
  DataStateView,
  PaginationControls,
  SkeletonTable,
  StatusBadge,
  stateForError,
  type DataState,
  LedgerSection, LedgerTable,
} from '../components/ui'
import {
  fetchChangeRequests,
  type ChangeRequest,
  type ChangeRequestKind,
  type InstitutionSummary,
  type PageInfo,
} from '../api'
import { formatLagosTime, formatMinor, percentTextFromBps } from '../lib/money'

/**
 * One independent page section. Each section loads on its own: a slow
 * or failing section shows its own skeleton (max ~10s), then a plain
 * error with Retry — it can never hang the whole page. This replaces
 * the old page-wide Promise.all that left Pricing/Policy stuck on a
 * skeleton when any one call failed or never answered.
 */
export type Section<T> = {
  data: T | null
  state: DataState | null
  loading: boolean
  reload: () => void
}

export function useSection<T>(
  load: (() => Promise<T>) | null,
  deps: unknown[],
): Section<T> {
  const [data, setData] = useState<T | null>(null)
  const [state, setState] = useState<DataState | null>(null)
  const [loading, setLoading] = useState(load !== null)
  const [nonce, setNonce] = useState(0)
  const loadRef = useRef(load)
  useEffect(() => { loadRef.current = load })

  const reload = useCallback(() => setNonce((n) => n + 1), [])

  useEffect(() => {
    const fn = loadRef.current
    if (!fn) {
      setLoading(false)
      setState(null)
      return
    }
    let live = true
    setLoading(true)
    setState({ status: 'loading' })
    // Watchdog: even if the promise never settles, the skeleton ends.
    const watchdog = window.setTimeout(() => {
      if (!live) return
      setLoading(false)
      setState({
        status: 'unavailable',
        detail:
          'This section took too long to load, so we stopped waiting. The data is unknown — it is not zero. Try again.',
      })
    }, 10_000)
    fn()
      .then((result) => {
        if (!live) return
        window.clearTimeout(watchdog)
        setData(result)
        setState(null)
        setLoading(false)
      })
      .catch((error: unknown) => {
        if (!live) return
        window.clearTimeout(watchdog)
        setState(stateForError(error))
        setLoading(false)
      })
    return () => {
      live = false
      window.clearTimeout(watchdog)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, nonce])

  return { data, state, loading, reload }
}

export function SectionCard({
  title,
  section,
  emptyText,
  isEmpty,
  children,
}: {
  title: string
  description?: string
  section: Section<unknown>
  emptyText?: string
  isEmpty?: boolean
  children: ReactNode
}) {
  return (
    <LedgerSection className="mb-4" title={<>{title}</>}>
<div>
        {section.loading ? (
          <SkeletonTable rows={3} cols={4} />
        ) : section.state ? (
          <DataStateView state={section.state} onRetry={section.reload} />
        ) : isEmpty ? (
          <p className="text-sm text-fg-muted">{emptyText}</p>
        ) : (
          children
        )}
      </div>
    </LedgerSection>
  )
}

/** Pick an institution by name. The ID is a small secondary reference. */
export function InstitutionPicker({
  institutions,
  value,
  onChange,
  label = 'Institution',
  hint,
}: {
  institutions: InstitutionSummary[]
  value: string
  onChange: (id: string) => void
  label?: string
  /** Why this institution is already chosen, when it was preselected. */
  hint?: string
}) {
  if (institutions.length === 0) {
    return (
      <label className="flex flex-col gap-1 text-sm text-fg-muted">
        {label}
        <Input
          aria-label={label}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Institution name or reference"
        />
        <span className="text-xs">No institution list was returned, so type the reference.</span>
        {hint ? <span className="text-xs">{hint}</span> : null}
      </label>
    )
  }
  return (
    <label className="flex flex-col gap-1 text-sm text-fg-muted">
      {label}
      <Select
        aria-label={label}
        selectedKey={value || null}
        onSelectionChange={(key) => {
          if (key != null) onChange(String(key))
        }}
      >
        <Select.Trigger>
          <Select.Value />
          <Select.Indicator />
        </Select.Trigger>
        <Select.Popover>
          <ListBox>
            {value && !institutions.some((inst) => (inst.institutionId ?? inst.id) === value) ? (
              <ListBox.Item key={value} id={value} textValue="Selected institution">
                Selected institution (ref {value.slice(0, 8)}…)
              </ListBox.Item>
            ) : null}
            {institutions.map((inst) => {
              const id = inst.institutionId ?? inst.id
              return (
                <ListBox.Item key={id} id={id} textValue={inst.name ?? 'Unnamed institution'}>
                  {inst.name ?? `Unnamed institution (ref ${id.slice(0, 8)}…)`}
                </ListBox.Item>
              )
            })}
          </ListBox>
        </Select.Popover>
      </Select>
      {hint ? <span className="text-xs">{hint}</span> : null}
    </label>
  )
}

const KIND_LABELS: Record<string, string> = {
  fee: 'Fee',
  routing: 'Routing',
  policy: 'Policy',
  limit: 'Risk limit',
  fx: 'Exchange rate',
}

const FIELD_LABELS: Record<string, string> = {
  rateBps: 'Fee rate',
  tierRateBps: 'Tier fee rate',
  minFee: 'Lowest fee',
  capFee: 'Highest fee',
  tierThreshold: 'Tier starts above',
  maxExposure: 'Highest exposure',
  maxAmountMinor: 'Highest amount',
  minAmountMinor: 'Lowest amount',
  currency: 'Currency',
  feeType: 'Fee type',
  corridor: 'Corridor',
  asset: 'Asset',
  rail: 'Rail / provider',
  provider: 'Rail / provider',
  priority: 'Priority',
  condition: 'When it applies',
  action: 'What happens',
  name: 'Name',
  status: 'Status',
  region: 'Region',
  institutionId: 'Institution',
}

function plainValue(key: string, value: unknown, currency: string): string {
  if (value === null || value === undefined || value === '') return 'Not set'
  if (key === 'rateBps' || key === 'tierRateBps') return `${percentTextFromBps(Number(value))}%`
  if (
    ['minFee', 'capFee', 'tierThreshold', 'maxExposure', 'maxAmountMinor', 'minAmountMinor'].includes(key)
  ) {
    return formatMinor(Number(value), currency) ?? String(value)
  }
  if (key === 'limits' && Array.isArray(value)) {
    return value
      .map((limit) => {
        const l = limit as Record<string, unknown>
        const cur = String(l.currency ?? currency)
        const max = l.maxAmountMinor != null ? formatMinor(Number(l.maxAmountMinor), cur) : null
        const min = l.minAmountMinor != null ? formatMinor(Number(l.minAmountMinor), cur) : null
        return [l.scope, min ? `from ${min}` : null, max ? `up to ${max}` : null]
          .filter(Boolean)
          .join(' · ')
      })
      .join('; ')
  }
  if (typeof value === 'object') return 'See checker review'
  return String(value)
}

/** Plain "Now → Proposed" summary for a filed request. No raw JSON. */
export function plainChangeSummary(request: ChangeRequest): string[] {
  const proposed = request.proposedChange ?? {}
  const current = (request.currentValue ?? {}) as Record<string, unknown>
  const currency = String(proposed.currency ?? current.currency ?? 'USD')
  return Object.keys(proposed)
    .filter((key) => !['proofOnly', 'durableStore'].includes(key))
    .filter((key) => JSON.stringify(current[key] ?? null) !== JSON.stringify(proposed[key] ?? null))
    .map((key) => {
      const label = FIELD_LABELS[key] ?? key
      const before = plainValue(key, current[key], currency)
      const after = plainValue(key, proposed[key], currency)
      return current[key] === undefined ? `${label}: ${after}` : `${label}: ${before} → ${after}`
    })
}

export function ChangeRequestsCard({
  title,
  kinds,
  refreshKey,
}: {
  title: string
  kinds: ChangeRequestKind[]
  refreshKey: number
}) {
  const [pageNumber, setPageNumber] = useState(1)
  const section = useSection(
    () => fetchChangeRequests({}, { page: pageNumber, pageSize: 25 }),
    [pageNumber, refreshKey],
  )
  const requests = (section.data?.items ?? []).filter((r) => kinds.includes(r.kind))
  const waiting = requests.filter((r) => ['pending', 'waiting', 'submitted'].includes(r.status.toLowerCase()))
  const history = requests.filter((r) => !waiting.includes(r))
  const page: PageInfo = section.data?.page ?? { page: 1, pageSize: 25, totalItems: 0, totalPages: 0 }

  return (
    <SectionCard
      title={title}
      section={section as Section<unknown>}
      isEmpty={requests.length === 0}
      emptyText="No changes have been filed here yet. Nothing is waiting for a checker."
    >
      {waiting.length > 0 ? <p className="mb-2 text-sm font-medium">Waiting for a checker</p> : null}
      {waiting.length === 0 ? <p className="mb-3 text-sm text-fg-muted">Nothing is waiting for a checker.</p> : null}
      {history.length > 0 ? <p className="mb-2 text-sm font-medium">History — decided or expired</p> : null}
      <LedgerTable label={title}>
          <thead>
<tr>
            <th scope="col">Change</th>
            <th scope="col">What will change</th>
            <th scope="col">Reason</th>
            <th scope="col">Status</th>
            <th scope="col">Filed</th>
          </tr>
</thead>
          <tbody>
            {[...waiting, ...history].map((row) => (
              <tr key={row.id}>
                <td>
                  {KIND_LABELS[row.kind] ?? row.kind}
                  <span className="block text-xs text-fg-muted">{row.targetId ?? ''}</span>
                </td>
                <td>
                  {plainChangeSummary(row).map((line) => (
                    <span key={line} className="block text-sm">
                      {line}
                    </span>
                  ))}
                </td>
                <td>{row.reason}</td>
                <td>
                  <StatusBadge status={row.status} />
                </td>
                <td>{formatLagosTime(row.createdAt) ?? '—'}</td>
              </tr>
            ))}
          </tbody>
      </LedgerTable>
      <PaginationControls
        page={page}
        onPageChange={(next) => setPageNumber(next)}
        onPageSizeChange={() => setPageNumber(1)}
      />
      <div className="mt-2">
        <Button variant="secondary" size="sm" onPress={section.reload}>
          Refresh list
        </Button>
      </div>
    </SectionCard>
  )
}
