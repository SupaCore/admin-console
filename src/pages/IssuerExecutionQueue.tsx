import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Button, Input } from '@heroui/react'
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
import {
  fetchExecutionQueue,
  type ExecutionJob,
  type ExecutionJobStatusFilter,
  type ExecutionState,
} from '../api/issuerExecutionQueue'
import { formatLagosTime } from '../lib/money'
import { useInstitutionNames } from './wave5-plain'
import { canonicalLabel } from '../lib/labels'

/**
 * Issuer execution queue (`/issuer-execution-queue`) — Stage 1
 * item 7. Read-only oversight of approved issuer requests waiting
 * on, held by, or finished by the execution worker. Every row is
 * in one named state (Stage 1 item 6); held and dead-lettered
 * rows show their reason. The backend accepts no action here, so
 * none is offered — a held row is resolved by fixing its cause,
 * never by a button on this page.
 */

const STATE_LABELS: Record<ExecutionState, string> = {
  queued: 'Queued',
  claimed: 'With worker',
  screening: 'Screening',
  reserve_check: 'Reserve check',
  ledger_pending: 'Ledger check',
  executing: 'Executing',
  reconciling: 'Reconciling',
  retry_wait: 'Waiting to retry',
  held: 'Held',
  completed: 'Completed',
  failed: 'Failed',
  dead_lettered: 'Dead-lettered',
}

const STEP_LABELS: Record<string, string> = {
  screening: 'Screening',
  reserve: 'Reserve check',
  ledger: 'Ledger check',
  adapter: 'Execution',
  reconcile: 'Reconciliation',
}
const STEP_ORDER = ['screening', 'reserve', 'ledger', 'adapter', 'reconcile']

function plainKind(kind: string): string {
  if (kind === 'issuance.issue') return 'Issue'
  if (kind === 'issuance.redeem') return 'Redeem'
  return canonicalLabel(kind, 'Request')
}

/** Backend error text in plain words — no snake_case codes. */
function plainError(value: string | null | undefined): string | null {
  const text = (value ?? '').trim()
  if (!text) return null
  if (/^\S+$/.test(text) && /[_.-]/.test(text)) return canonicalLabel(text)
  return text
    .replace(/\b[a-z][a-z0-9]*(?:\.[a-z][a-z0-9_]*)+\b/g, (token) => canonicalLabel(token))
    .replace(/\b[a-z]+(?:_[a-z]+)+\b/g, (token) => token.replace(/_/g, ' '))
}

function formatAmount(job: ExecutionJob): string | null {
  const amount = job.amount
  if (!amount) return null
  const code = amount.asset_code ?? amount.currency
  if (!code) return null
  try {
    const value = BigInt(amount.amount_minor)
    const decimals = amount.decimals ?? 0
    const divisor = 10n ** BigInt(decimals)
    const major = (value / divisor).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',')
    const minor = decimals === 0 ? '' : `.${(value % divisor).toString().padStart(decimals, '0')}`
    return `${code} ${major}${minor}`
  } catch {
    return null
  }
}

export default function IssuerExecutionQueue() {
  const institutionName = useInstitutionNames()
  const [searchParams, setSearchParams] = useSearchParams()
  const status = (searchParams.get('status') as ExecutionJobStatusFilter | null) ?? 'all'
  const [query, setQuery] = useState('')
  const [items, setItems] = useState<ExecutionJob[]>([])
  const [loading, setLoading] = useState(true)
  const [loaded, setLoaded] = useState(false)
  const [state, setState] = useState<DataState>({ status: 'loading' })
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const debounce = useRef<number | undefined>(undefined)

  const load = useCallback(() => {
    setLoading(true)
    fetchExecutionQueue({ status })
      .then((result) => {
        setItems(result.items)
        setLoaded(true)
        setLastUpdated(new Date())
        setState(
          result.items.length === 0
            ? {
                status: 'empty',
                title: status === 'all' ? 'No executions yet' : 'Nothing in this state',
                description: 'Approved issuer requests appear here.',
              }
            : { status: 'loading' },
        )
      })
      .catch((error: unknown) => setState(stateForError(error)))
      .finally(() => setLoading(false))
  }, [status])

  useEffect(() => {
    window.clearTimeout(debounce.current)
    debounce.current = window.setTimeout(load, 0)
    return () => window.clearTimeout(debounce.current)
  }, [load])

  const setStatus = (next: ExecutionJobStatusFilter) => {
    setSearchParams((prev) => {
      const params = new URLSearchParams(prev)
      if (next === 'all') params.delete('status')
      else params.set('status', next)
      return params
    })
  }

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return items
    return items.filter((row) =>
      [
        institutionName(row.institution_id),
        row.subject?.label ?? '',
        row.subject?.sublabel ?? '',
        plainKind(row.kind),
        STATE_LABELS[row.state] ?? row.state,
        row.last_error_code ?? '',
        row.last_error ?? '',
      ]
        .join(' ')
        .toLowerCase()
        .includes(q),
    )
  }, [items, query, institutionName])

  return (
    <>
      <PageHeader
        title="Issuer execution queue"
        breadcrumbs={[{ label: 'Assets' }, { label: 'Issuer execution queue' }]}
      />
      <RefreshBar lastUpdated={lastUpdated} loading={loading} onRefresh={load} />
      <FilterBar>
        <FilterField label="Search">
          <Input
            aria-label="Search by institution, request or reason"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Institution, request or reason…"
          />
        </FilterField>
        <FilterField label="Status">
          <Select
            aria-label="Status filter"
            selectedKey={status}
            onSelectionChange={(key) => setStatus((key as ExecutionJobStatusFilter) ?? 'all')}
          >
            <Select.Trigger>
              <Select.Value />
              <Select.Indicator />
            </Select.Trigger>
            <Select.Popover>
              <ListBox>
                <ListBox.Item id="all">All executions</ListBox.Item>
                <ListBox.Item id="pending">Queued / waiting to retry</ListBox.Item>
                <ListBox.Item id="claimed">With worker</ListBox.Item>
                <ListBox.Item id="held">Held</ListBox.Item>
                <ListBox.Item id="succeeded">Completed</ListBox.Item>
                <ListBox.Item id="failed">Failed</ListBox.Item>
                <ListBox.Item id="dead">Dead-lettered</ListBox.Item>
              </ListBox>
            </Select.Popover>
          </Select>
        </FilterField>
        <FilterField label=" ">
          <Button
            variant="secondary"
            size="sm"
            onPress={() => {
              setQuery('')
              setStatus('all')
            }}
          >
            Clear filters
          </Button>
        </FilterField>
      </FilterBar>

      {loading && !loaded ? (
        <SkeletonTable cols={5} />
      ) : filtered.length === 0 ? (
        <DataStateView
          state={
            items.length > 0 && query
              ? {
                  status: 'empty',
                  title: 'No execution matches that search',
                  description: 'Try the institution name or held reason.',
                }
              : state
          }
          onRetry={load}
        />
      ) : (
        <LedgerTable label="Issuer execution queue">
          <thead>
            <tr>
              <th scope="col">Request</th>
              <th scope="col">Institution</th>
              <th scope="col">State</th>
              <th scope="col">Progress</th>
              <th scope="col">Updated</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((row) => {
              const landed = STEP_ORDER.filter((step) => row.steps?.[step])
              const amount = formatAmount(row)
              return (
                <tr key={row.approval_id}>
                  <td>
                    <span className="font-semibold">
                      {row.subject?.label ?? plainKind(row.kind)}
                    </span>
                    <span className="block text-xs text-fg-muted">
                      {row.subject?.sublabel ? `${plainError(row.subject.sublabel)} · ` : ''}
                      {amount ?? 'Amount not reported'}
                    </span>
                    {plainError(row.last_error) ? (
                      <span className="block text-xs text-fg-muted">{plainError(row.last_error)}</span>
                    ) : null}
                  </td>
                  <td>{institutionName(row.institution_id)}</td>
                  <td>
                    <StatusBadge status={row.state} />
                    <span className="block text-xs text-fg-muted">
                      {STATE_LABELS[row.state] ?? canonicalLabel(row.state)}
                      {row.attempts > 0 ? ` · attempt ${row.attempts}` : ''}
                    </span>
                  </td>
                  <td>
                    {landed.length === 0
                      ? 'No step landed yet'
                      : landed.map((step) => STEP_LABELS[step] ?? canonicalLabel(step)).join(' → ')}
                    {row.next_step ? (
                      <span className="block text-xs text-fg-muted">
                        Next: {STEP_LABELS[row.next_step] ?? canonicalLabel(row.next_step)}
                      </span>
                    ) : null}
                  </td>
                  <td>{formatLagosTime(row.updated_at) ?? 'Not reported'}</td>
                </tr>
              )
            })}
          </tbody>
        </LedgerTable>
      )}
    </>
  )
}
