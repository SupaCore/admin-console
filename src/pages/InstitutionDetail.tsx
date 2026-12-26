import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Button, Input, ListBox, Select } from '@heroui/react'
import {
  DataStateView,
  LedgerDl,
  LedgerSection,
  LedgerTable,
  Modal,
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
import { institutionTypeLabel, jurisdictionLabel } from './institutionShared'
import { activationReason, canActivateInstitution, deriveKybStatus, kybExpiryState, resolveInstitutionDisplay } from './kybShared'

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

/** Plain label for a raw token; names/phrases pass through. */
export function plainInstitutionText(value?: string | null, fallback = '—'): string {
  const text = value?.trim()
  if (!text) return fallback
  if (/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(text)) return `Name not reported (ref ${shortId(text)})`
  if (/^[A-Z]{2,3}-[A-Z]{2,3}$/.test(text)) return text
  if (/^[A-Za-z0-9]+(?:[._-][A-Za-z0-9]+)+$/.test(text) || /^[A-Z0-9_]+$/.test(text)) {
    const words = text.toLowerCase().replace(/[._-]+/g, ' ').trim()
    return words ? words.charAt(0).toUpperCase() + words.slice(1) : fallback
  }
  if (/^[a-z][a-z ]*$/.test(text)) return text.charAt(0).toUpperCase() + text.slice(1)
  return text
}
export function currencyDisplayLabel(code?: string | null): string {
  const clean = code?.trim().toUpperCase()
  if (!clean || clean === 'XXX') return 'Currency not reported'
  const names: Record<string, string> = { NGN: 'Nigerian naira', USD: 'US dollar', EUR: 'Euro', GBP: 'British pound', GHS: 'Ghanaian cedi', KES: 'Kenyan shilling', ZAR: 'South African rand', AED: 'UAE dirham', TESTUSD: 'Test US dollar', TESTNGN: 'Test Nigerian naira', TESTEUR: 'Test euro', TESTZERO: 'Test zero-decimal asset' }
  return names[clean] ? `${names[clean]} (${clean})` : clean
}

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
  const [activateOpen, setActivateOpen] = useState(false)
  const [activateReason, setActivateReason] = useState('')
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
  // Rails/corridors: the detail arrays when present, otherwise the
  // unique values the institution's own settlements actually used.
  const detailRails = detail?.rails?.filter(Boolean) ?? []
  const detailCorridors = detail?.corridors?.filter(Boolean) ?? []
  const rails =
    detailRails.length > 0
      ? detailRails
      : [...new Set(settlements.map((row) => row.rail).filter(Boolean))]
  const corridors =
    detailCorridors.length > 0
      ? detailCorridors
      : [...new Set(settlements.map((row) => row.corridor).filter(Boolean))]
  const balanceTotals = useMemo(() => {
    const totals = new Map<string, number>()
    for (const row of accounts) {
      if (typeof row.availableMinor !== 'number') continue
      totals.set(row.currency, (totals.get(row.currency) ?? 0) + row.availableMinor)
    }
    return [...totals.entries()].sort(([a], [b]) => a.localeCompare(b))
  }, [accounts])
  const kybStatus = detail ? deriveKybStatus(detail) : undefined
  // One shared derivation (kybShared) for lifecycle + KYB +
  // onboarding, so this page can never show "Pending KYB" beside
  // "KYB approved" for the same institution.
  const display = detail ? resolveInstitutionDisplay(detail) : null
  const kybExpiry = detail ? kybExpiryState(detail.kybExpiresAt, detail.kybExpired) : null
  // Activation is gated on KYB_APPROVED only (backend enforces it too).
  // Reinstatement from Suspended stays in the status dropdown below.
  const canActivate = detail
    ? canActivateInstitution({ status: detail.status, kybStatus: detail.kybStatus ?? kybStatus })
    : false
  const activateBlocked = detail
    ? activationReason({ status: detail.status, kybStatus: detail.kybStatus ?? kybStatus })
    : ''
  const activate = () => {
    if (!canActivate) return
    if (!activateReason.trim()) {
      setSaveState({ status: 'error', message: 'A reason is required.' })
      return
    }
    setSaveState({ status: 'loading' })
    setSaveResult(null)
    updateInstitutionStatus(
      id,
      { status: 'active', reason: activateReason.trim() },
      { idempotencyKey: newIdempotencyKey() },
    )
      .then((approval) => {
        setSaveState(null)
        setActivateOpen(false)
        setActivateReason('')
        setSaveResult(
          `Activation filed for approval (${shortId(approval.approvalId)}). A second admin decides in Approvals — the institution is not active yet.`,
        )
      })
      .catch((error: unknown) => setSaveState(stateForError(error)))
  }

  const displayName = detail
    ? plainInstitutionText(detail.name ?? detail.legalName, 'Unnamed institution')
    : 'Institution'
  return (
    <>
      <PageHeader
        title={displayName}
        breadcrumbs={[
          { label: 'Institutions', href: '/institutions' },
          { label: displayName },
        ]}
        actions={
          detail?.status && display ? <StatusBadge status={display.lifecycleStatus ?? detail.status}>{display.lifecycleLabel}</StatusBadge> : undefined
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
              <LedgerSection title="Actions" className="mb-6 mt-0">
                <div className="mb-4 flex flex-wrap items-center gap-3">
                  <Button
                    variant="primary"
                    size="sm"
                    aria-label={canActivate ? 'Activate institution — KYB approved, file activation for second approval' : `Activate institution — ${activateBlocked}`}
                    aria-describedby={canActivate ? undefined : 'activation-gate-reason'}
                    className={canActivate ? undefined : 'cursor-not-allowed'}
                    isDisabled={!canActivate}
                    onPress={() => setActivateOpen(true)}
                  >
                    Activate institution
                  </Button>
                  {!canActivate && activateBlocked ? (
                    <span id="activation-gate-reason" className="text-sm text-fg-muted">{activateBlocked}</span>
                  ) : null}
                </div>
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
                          {(detail.status ?? '').toUpperCase() === 'SUSPENDED' ? (
                            <ListBox.Item key="active" id="active">
                              Active (reinstate)
                            </ListBox.Item>
                          ) : null}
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
                    className={
                      !statusTarget || saveState?.status === 'loading'
                        ? 'cursor-not-allowed'
                        : undefined
                    }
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
              <LedgerDl
                rows={[
                  { term: 'Name', value: plainInstitutionText(detail.name, 'Unnamed institution') },
                  { term: 'Legal name', value: plainInstitutionText(detail.legalName) },
                  { term: 'Institution type', value: institutionTypeLabel(detail.institutionType) },
                  { term: 'Jurisdiction', value: jurisdictionLabel(detail.jurisdiction) },
                  { term: 'Registration number', value: detail.registrationNumber ?? '—' },
                  {
                    term: 'Status',
                    value: detail.status && display ? <StatusBadge status={display.lifecycleStatus ?? detail.status}>{display.lifecycleLabel}</StatusBadge> : '—',
                  },
                  {
                    term: 'KYB',
                    value: display ? (<><StatusBadge status={display.kyb.status ?? 'unknown'}>{display.kyb.label}</StatusBadge>{display.kyb.contradiction ? <span className="block text-xs text-fg-muted">{display.kyb.contradiction}</span> : null}</>) : '—',
                  },
                  {
                    term: 'KYB expiry',
                    value: (
                      <>
                        {formatLagosTime(detail.kybExpiresAt) ?? '—'}
                        {kybExpiry === 'expired'
                          ? ' (expired)'
                          : kybExpiry === 'expiring'
                            ? ' (expires within 30 days)'
                            : ''}
                      </>
                    ),
                  },
                  {
                    term: 'Onboarding',
                    value: detail.onboardingStatus && display ? (
                      <StatusBadge status={display.onboardingStatus ?? detail.onboardingStatus}>{display.onboardingLabel}</StatusBadge>
                    ) : (
                      '—'
                    ),
                  },
                  { term: 'Contact name', value: plainInstitutionText(detail.contactName ?? detail.contact) },
                  { term: 'Contact email', value: detail.contactEmail ?? '—' },
                  {
                    term: 'Rails',
                    value:
                      rails.length > 0
                        ? `${rails.map((r) => plainInstitutionText(r)).join(', ')}${detailRails.length === 0 ? ' (from settlements)' : ''}`
                        : '—',
                  },
                  {
                    term: 'Corridors',
                    value:
                      corridors.length > 0
                        ? `${corridors.map((c) => plainInstitutionText(c)).join(', ')}${detailCorridors.length === 0 ? ' (from settlements)' : ''}`
                        : '—',
                  },
                  { term: 'Created', value: formatLagosTime(detail.createdAt) ?? '—' },
                  { term: 'Reference', value: <span className="font-mono text-xs">Ref {shortId(id)}</span> },
                ]}
              />
              <p className="mt-3 text-sm">
                <Link className="font-semibold text-accent-text underline" to={`/kyb/${id}`}>
                  KYB / KYC submission
                </Link>
              </p>
              <Modal
                open={activateOpen}
                title="Activate institution"
                eyebrow={displayName}
                onClose={() => setActivateOpen(false)}
                footer={
                  <>
                    <Button size="sm" onPress={() => setActivateOpen(false)}>Cancel</Button>
                    <Button
                      variant="primary"
                      size="sm"
                      isDisabled={saveState?.status === 'loading'}
                      onPress={activate}
                    >
                      {saveState?.status === 'loading' ? 'Saving…' : 'Activate institution'}
                    </Button>
                  </>
                }
              >
                <div className="flex flex-col gap-4">
                  <p className="text-sm text-fg">
                    KYB is approved. Activation files a dual-control approval — a second
                    admin decides in Approvals, and the institution is not active until then.
                  </p>
                  <label className="flex flex-col gap-1 text-sm text-fg-muted">
                    Reason
                    <Input
                      aria-label="Activation reason"
                      value={activateReason}
                      onChange={(e) => setActivateReason(e.target.value)}
                      placeholder="Why is this activating now?"
                    />
                  </label>
                  {saveState && saveState.status !== 'loading' ? (
                    <DataStateView state={saveState} />
                  ) : null}
                </div>
              </Modal>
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
                      {plainInstitutionText(s)}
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
              <div className="flex flex-col items-start gap-2" role="status">
                <p className="text-sm text-fg">
                  {settlements.length === 0
                    ? 'No settlements for this institution.'
                    : 'No settlements match the current search or status filter.'}
                </p>
                {settlements.length > 0 ? (
                  <Button variant="primary" size="sm" onPress={() => { setQuery(''); setStatusFilter('') }}>
                    Clear search and filter
                  </Button>
                ) : null}
              </div>
            ) : (
              <LedgerTable label="Institution settlements">
                <thead>
                  <tr>
                    <th scope="col">Corridor</th>
                    <th scope="col">Rail</th>
                    <th scope="col">Amount</th>
                    <th scope="col">Status</th>
                    <th scope="col">Created</th>
                    <th scope="col">Reference</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleSettlements.map((row) => (
                    <tr key={row.id}>
                      <td>{plainInstitutionText(row.corridor)}</td>
                      <td>{plainInstitutionText(row.rail)}</td>
                      <td>
                        <Money amountMinor={row.amountMinor} currency={row.currency} />
                      </td>
                      <td>
                        <StatusBadge status={row.status} />
                      </td>
                      <td>{formatLagosTime(row.createdAt) ?? '—'}</td>
                      <td>
                        <Link
                          className="font-mono text-xs font-semibold text-accent-text underline"
                          to={`/settlements/${row.id}`}
                        >
                          {shortId(row.id)}
                        </Link>
                      </td>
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
                {balanceTotals.length > 0 ? (
                  <p className="mb-3 text-sm text-fg" aria-live="polite">
                    Totals:{' '}
                    {balanceTotals.map(([currency, total], index) => (
                      <span key={currency}>
                        {index > 0 ? ' · ' : ''}
                        {currencyDisplayLabel(currency)} <Money amountMinor={total} currency={currency} />
                      </span>
                    ))}
                  </p>
                ) : null}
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
                            {`${plainInstitutionText(row.type, 'Account')} · ${currencyDisplayLabel(row.currency)}`}
                            <span className="block font-mono text-[11.5px] text-fg-muted">
                              {shortId(row.accountId)}
                            </span>
                          </td>
                          <td>{currencyDisplayLabel(row.currency)}</td>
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
                  <p className="text-sm text-fg-muted">
                    {accounts.length > 0
                      ? 'No movements yet — balances above.'
                      : 'No movements yet.'}
                  </p>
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
                          <td>{plainInstitutionText(row.type ?? row.description, 'Movement')}</td>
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
                      <td className="font-semibold text-fg">{currencyDisplayLabel(row.currency)}</td>
                      <td>
                        {row.availableMinor == null ? 'Not reported' : <Money amountMinor={row.availableMinor} currency={row.currency} />}
                      </td>
                      <td>
                        {row.reservedMinor == null ? 'Not reported' : <Money amountMinor={row.reservedMinor} currency={row.currency} />}
                      </td>
                      <td>
                        {row.creditLineMinor == null ? 'Not reported' : <Money amountMinor={row.creditLineMinor} currency={row.currency} />}
                      </td>
                    </tr>
                  ))}
                  {(treasury?.creditLines ?? []).map((row) => (
                    <tr key={`credit-${row.currency}`}>
                      <td className="font-semibold text-fg">{currencyDisplayLabel(row.currency)} credit line</td>
                      <td>—</td>
                      <td>
                        {row.usedMinor == null ? 'Used amount not reported' : <><Money amountMinor={row.usedMinor} currency={row.currency} /> <span className="text-xs text-fg-muted">used</span></>}
                      </td>
                      <td>
                        {row.limitMinor == null ? 'Limit not reported' : <><Money amountMinor={row.limitMinor} currency={row.currency} /> <span className="text-xs text-fg-muted">limit</span></>}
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
