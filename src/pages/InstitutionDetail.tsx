import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Button, Input, ListBox, Select } from '@heroui/react'
import {
  DataStateView,
  LedgerDl,
  LedgerSection,
  LedgerTable,
  Money,
  PageHeader,
  SectionTabs,
  SkeletonTable,
  StatusBadge,
  stateForError,
  type DataState,
} from '../components/ui'
import RefreshBar from '../components/RefreshBar'
import {
  fetchInstitutionDetail,
  fetchLedgerAccounts,
  fetchSettlements,
  fetchTreasury,
  newIdempotencyKey,
  updateInstitutionStatus,
  type InstitutionDetail as InstitutionDetailData,
  type LedgerAccount,
  type SettlementSummary,
  type TreasuryData,
} from '../api'
import { formatLagosTime } from '../lib/money'
import { shortId } from './wave5-plain'

/**
 * Institution detail page (`/institutions/:id`) — Wave B.
 * Dedicated page, never a drawer: information, actions,
 * settlements, transactions and reserves for one institution.
 * Each section loads independently; a failed section shows its
 * own error with Retry and never blanks the page.
 *
 * The update save goes through the Admin BFF session route
 * (PATCH /api/v1/admin/institutions/{id}/status), which files
 * the dual-control approval. It never calls the raw proxy
 * mount — that 401d the session-only console.
 */
type Tab = 'overview' | 'settlements' | 'transactions' | 'reserves'

export default function InstitutionDetail() {
  const { id = '' } = useParams()
  const [tab, setTab] = useState<Tab>('overview')
  const [detail, setDetail] = useState<InstitutionDetailData | null>(null)
  const [detailState, setDetailState] = useState<DataState>({ status: 'loading' })
  const [settlements, setSettlements] = useState<SettlementSummary[]>([])
  const [settlementsState, setSettlementsState] = useState<DataState>({ status: 'loading' })
  const [accounts, setAccounts] = useState<LedgerAccount[]>([])
  const [treasury, setTreasury] = useState<TreasuryData | null>(null)
  const [moneyState, setMoneyState] = useState<DataState>({ status: 'loading' })
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [loading, setLoading] = useState(true)
  const [query, setQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState('')

  const [statusTarget, setStatusTarget] = useState('')
  const [statusReason, setStatusReason] = useState('')
  const [saveState, setSaveState] = useState<DataState | null>(null)
  const [saveResult, setSaveResult] = useState<string | null>(null)

  const load = useCallback(() => {
    setLoading(true)
    setDetailState({ status: 'loading' })
    setSettlementsState({ status: 'loading' })
    setMoneyState({ status: 'loading' })
    fetchInstitutionDetail(id)
      .then((result) => {
        setDetail(result)
        setDetailState({ status: 'empty', title: '', description: '' })
      })
      .catch((error: unknown) => setDetailState(stateForError(error)))
    fetchSettlements({ institutionId: id }, { page: 1, pageSize: 50 })
      .then((result) => {
        setSettlements(result.items)
        setSettlementsState({ status: 'empty', title: '', description: '' })
      })
      .catch((error: unknown) => setSettlementsState(stateForError(error)))
    Promise.allSettled([
      fetchLedgerAccounts({ institutionId: id }, { page: 1, pageSize: 50 }),
      fetchTreasury(id),
    ]).then(([accountsResult, treasuryResult]) => {
      if (accountsResult.status === 'fulfilled') setAccounts(accountsResult.value.items)
      if (treasuryResult.status === 'fulfilled') setTreasury(treasuryResult.value)
      if (accountsResult.status === 'rejected' && treasuryResult.status === 'rejected') {
        setMoneyState(stateForError(accountsResult.reason))
      } else {
        setMoneyState({ status: 'empty', title: '', description: '' })
      }
      setLoading(false)
      setLastUpdated(new Date())
    })
  }, [id])

  useEffect(() => {
    load()
  }, [load])

  const save = () => {
    if (!statusTarget) return
    if (!statusReason.trim()) {
      setSaveState({ status: 'error', message: 'A reason is required.' })
      return
    }
    setSaveState({ status: 'loading' })
    setSaveResult(null)
    updateInstitutionStatus(
      id,
      { status: statusTarget, reason: statusReason.trim() },
      { idempotencyKey: newIdempotencyKey() },
    )
      .then((approval) => {
        setSaveState(null)
        setStatusReason('')
        setSaveResult(
          `Filed for approval (${shortId(approval.approvalId)}). A second admin decides in Approvals — nothing has changed yet.`,
        )
      })
      .catch((error: unknown) => setSaveState(stateForError(error)))
  }

  const visibleSettlements = useMemo(
    () =>
      settlements.filter((row) => {
        const q = query.trim().toLowerCase()
        if (q && !`${row.corridor} ${row.rail} ${row.currency} ${row.id}`.toLowerCase().includes(q))
          return false
        if (statusFilter && row.status.toLowerCase() !== statusFilter) return false
        return true
      }),
    [settlements, query, statusFilter],
  )
  const settlementStatuses = useMemo(
    () => [...new Set(settlements.map((r) => r.status.toLowerCase()).filter(Boolean))],
    [settlements],
  )
  const movements = treasury?.movements ?? []
  const positions = treasury?.positions ?? []

  return (
    <>
      <PageHeader
        title={detail?.name ?? 'Institution'}
        breadcrumbs={[
          { label: 'Institutions', href: '/institutions' },
          { label: detail?.name ?? shortId(id) },
        ]}
        actions={
          detail?.status ? <StatusBadge status={detail.status} /> : undefined
        }
      />
      <RefreshBar lastUpdated={lastUpdated} fetchMs={null} loading={loading} onRefresh={load} />
      <SectionTabs
        tabs={[
          { id: 'overview', label: 'Overview' },
          { id: 'settlements', label: 'Settlements', count: settlements.length },
          { id: 'transactions', label: 'Transactions', count: movements.length },
          { id: 'reserves', label: 'Reserves', count: positions.length },
        ]}
        activeId={tab}
        onChange={(next) => setTab(next as Tab)}
      />

      {tab === 'overview' ? (
        <>
          {detailState.status === 'loading' && !detail ? <SkeletonTable cols={2} /> : null}
          {detailState.status !== 'loading' && detailState.status !== 'empty' ? (
            <DataStateView state={detailState} onRetry={load} />
          ) : null}
          {detail ? (
            <>
              <LedgerDl
                rows={[
                  { term: 'Name', value: detail.name ?? '—' },
                  { term: 'Legal name', value: detail.legalName ?? '—' },
                  { term: 'Jurisdiction', value: detail.jurisdiction ?? '—' },
                  {
                    term: 'Status',
                    value: detail.status ? <StatusBadge status={detail.status} /> : '—',
                  },
                  {
                    term: 'KYB',
                    value: (
                      <>
                        {detail.kybStatus ?? '—'}
                        {detail.kybExpired ? ' (expired)' : ''}
                        {detail.kybExpiresAt
                          ? ` · expires ${formatLagosTime(detail.kybExpiresAt) ?? detail.kybExpiresAt}`
                          : ''}
                      </>
                    ),
                  },
                  { term: 'Contact', value: detail.contact ?? '—' },
                  {
                    term: 'Rails',
                    value: detail.rails && detail.rails.length > 0 ? detail.rails.join(', ') : '—',
                  },
                  {
                    term: 'Corridors',
                    value:
                      detail.corridors && detail.corridors.length > 0
                        ? detail.corridors.join(', ')
                        : '—',
                  },
                  { term: 'Created', value: formatLagosTime(detail.createdAt) ?? '—' },
                  { term: 'Reference', value: <span className="font-mono text-xs">{id}</span> },
                ]}
              />
              <p className="mt-3 text-sm">
                <Link className="font-semibold text-accent-text underline" to={`/kyb/${id}`}>
                  KYB / KYC submission
                </Link>
              </p>
              <LedgerSection title="Actions">
                <div className="grid max-w-2xl gap-3 sm:grid-cols-2">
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
                          <ListBox.Item key="suspended" id="suspended">
                            Suspended
                          </ListBox.Item>
                          <ListBox.Item key="active" id="active">
                            Active (reinstate)
                          </ListBox.Item>
                        </ListBox>
                      </Select.Popover>
                    </Select>
                  </label>
                  <label className="flex flex-col gap-1 text-sm text-fg-muted">
                    Reason
                    <Input
                      aria-label="Status change reason"
                      value={statusReason}
                      onChange={(e) => setStatusReason(e.target.value)}
                      placeholder="Why is this changing?"
                    />
                  </label>
                </div>
                <div className="mt-3">
                  <Button
                    variant="primary"
                    size="sm"
                    isDisabled={!statusTarget || saveState?.status === 'loading'}
                    onPress={save}
                  >
                    {saveState?.status === 'loading' ? 'Saving…' : 'Save'}
                  </Button>
                </div>
                {saveState && saveState.status !== 'loading' ? (
                  <DataStateView state={saveState} />
                ) : null}
                {saveResult ? (
                  <p className="mt-3 text-sm text-fg" role="status">
                    {saveResult}{' '}
                    <Link className="font-semibold text-accent-text underline" to="/approvals">
                      Open Approvals
                    </Link>
                  </p>
                ) : null}
              </LedgerSection>
            </>
          ) : null}
        </>
      ) : null}

      {tab === 'settlements' ? (
        <>
          <div className="mb-3 flex flex-wrap gap-3">
            <Input
              aria-label="Search settlements"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Corridor, rail or currency…"
            />
            <Select
              aria-label="Settlement status filter"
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
                  {settlementStatuses.map((s) => (
                    <ListBox.Item key={s} id={s}>
                      {s}
                    </ListBox.Item>
                  ))}
                </ListBox>
              </Select.Popover>
            </Select>
          </div>
          {settlementsState.status === 'loading' ? <SkeletonTable cols={5} /> : null}
          {settlementsState.status !== 'loading' && settlementsState.status !== 'empty' ? (
            <DataStateView state={settlementsState} onRetry={load} />
          ) : null}
          {settlementsState.status === 'empty' ? (
            visibleSettlements.length === 0 ? (
              <p className="text-sm text-fg-muted">No settlements.</p>
            ) : (
              <LedgerTable label="Institution settlements">
                <thead>
                  <tr>
                    <th scope="col">Corridor</th>
                    <th scope="col">Amount</th>
                    <th scope="col">Status</th>
                    <th scope="col">Created</th>
                    <th scope="col">Reference</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleSettlements.map((row) => (
                    <tr key={row.id}>
                      <td>
                        <Link
                          className="font-semibold text-accent-text underline"
                          to={`/settlements/${row.id}`}
                        >
                          {row.corridor || row.rail || 'Settlement'}
                        </Link>
                      </td>
                      <td>
                        <Money amountMinor={row.amountMinor} currency={row.currency} />
                      </td>
                      <td>
                        <StatusBadge status={row.status} />
                      </td>
                      <td>{formatLagosTime(row.createdAt) ?? '—'}</td>
                      <td className="font-mono text-xs">{shortId(row.id)}</td>
                    </tr>
                  ))}
                </tbody>
              </LedgerTable>
            )
          ) : null}
        </>
      ) : null}

      {tab === 'transactions' ? (
        <>
          {moneyState.status === 'loading' ? <SkeletonTable cols={4} /> : null}
          {moneyState.status !== 'loading' && moneyState.status !== 'empty' ? (
            <DataStateView state={moneyState} onRetry={load} />
          ) : null}
          {moneyState.status === 'empty' ? (
            <>
              <LedgerSection title="Balances" className="mt-0 border-t-0">
                {accounts.length === 0 ? (
                  <p className="text-sm text-fg-muted">No accounts.</p>
                ) : (
                  <LedgerTable label="Institution balances">
                    <thead>
                      <tr>
                        <th scope="col">Account</th>
                        <th scope="col">Currency</th>
                        <th scope="col">Balance</th>
                        <th scope="col">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {accounts.map((row) => (
                        <tr key={row.accountId}>
                          <td>
                            {row.type || 'Account'}
                            <span className="block font-mono text-[11.5px] text-fg-muted">
                              {shortId(row.accountId)}
                            </span>
                          </td>
                          <td>{row.currency}</td>
                          <td>
                            <Money amountMinor={row.availableMinor} currency={row.currency} />
                          </td>
                          <td>{row.status ? <StatusBadge status={row.status} /> : '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </LedgerTable>
                )}
              </LedgerSection>
              <LedgerSection title="Movements">
                {movements.length === 0 ? (
                  <p className="text-sm text-fg-muted">No movements.</p>
                ) : (
                  <LedgerTable label="Institution transactions">
                    <thead>
                      <tr>
                        <th scope="col">Type</th>
                        <th scope="col">Amount</th>
                        <th scope="col">Status</th>
                        <th scope="col">Created</th>
                      </tr>
                    </thead>
                    <tbody>
                      {movements.map((row) => (
                        <tr key={row.movementId}>
                          <td>{row.type ?? row.description ?? 'Movement'}</td>
                          <td>
                            <Money amountMinor={row.amountMinor} currency={row.currency} />
                          </td>
                          <td>{row.status ? <StatusBadge status={row.status} /> : '—'}</td>
                          <td>{formatLagosTime(row.createdAt) ?? '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </LedgerTable>
                )}
              </LedgerSection>
            </>
          ) : null}
        </>
      ) : null}

      {tab === 'reserves' ? (
        <>
          {moneyState.status === 'loading' ? <SkeletonTable cols={4} /> : null}
          {moneyState.status !== 'loading' && moneyState.status !== 'empty' ? (
            <DataStateView state={moneyState} onRetry={load} />
          ) : null}
          {moneyState.status === 'empty' ? (
            positions.length === 0 && (treasury?.creditLines ?? []).length === 0 ? (
              <p className="text-sm text-fg-muted">No reserves.</p>
            ) : (
              <LedgerTable label="Institution reserves">
                <thead>
                  <tr>
                    <th scope="col">Currency</th>
                    <th scope="col">Available</th>
                    <th scope="col">Reserved</th>
                    <th scope="col">Credit line</th>
                  </tr>
                </thead>
                <tbody>
                  {positions.map((row, index) => (
                    <tr key={row.accountId ?? `${row.currency}-${index}`}>
                      <td className="font-semibold text-fg">{row.currency}</td>
                      <td>
                        <Money amountMinor={row.availableMinor} currency={row.currency} />
                      </td>
                      <td>
                        <Money amountMinor={row.reservedMinor} currency={row.currency} />
                      </td>
                      <td>
                        <Money amountMinor={row.creditLineMinor} currency={row.currency} />
                      </td>
                    </tr>
                  ))}
                  {(treasury?.creditLines ?? []).map((row) => (
                    <tr key={`credit-${row.currency}`}>
                      <td className="font-semibold text-fg">{row.currency}</td>
                      <td>—</td>
                      <td>
                        <Money amountMinor={row.usedMinor} currency={row.currency} />
                      </td>
                      <td>
                        <Money amountMinor={row.limitMinor} currency={row.currency} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </LedgerTable>
            )
          ) : null}
        </>
      ) : null}
    </>
  )
}
