import { useCallback, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Alert, Button, Input } from '@heroui/react'
import { ListBox, Select } from '../components/ui/Select'
import RefreshBar from '../components/RefreshBar'
import { plainAction, plainActor, shortId, useSessionInstitutionId } from './wave5-plain'
import {
  DataStateView,
  Money,
  PageHeader,
  SectionTabs,
  StatusBadge,
  stateForError,
  type DataState,
  Drawer,
  LedgerDl,
  LedgerSection,
  LedgerTable,
  MetricCard,
  MetricsRow,
  Skeleton,
  SkeletonTable,
} from '../components/ui'
import {
  fetchApprovals,
  fetchComplianceHolds,
  fetchInstitutions,
  fetchTreasury,
  fileTreasuryFund,
  fileTreasuryTransfer,
  newIdempotencyKey,
  treasuryIntentOf,
  treasuryPayloadOf,
  type ApprovalRecord,
  type ComplianceHold,
  type InstitutionSummary,
  type TreasuryData,
  type TreasuryPosition,
} from '../api'
import { formatLagosTime, formatMinor } from '../lib/money'
import { summaryCount } from '../lib/summaryCounts'
import { MoneyInput } from '../components/forms/MoneyInput'
import { minorToWireNumber, parseMajorToMinor } from '../lib/moneyInput'

function majorToMinorNumber(value: string, currency: string): number | null {
  const parsed = parseMajorToMinor(value, currency)
  return parsed.ok ? minorToWireNumber(parsed.minor) : null
}
function majorAmountError(value: string, currency: string): string | null {
  const parsed = parseMajorToMinor(value, currency)
  return parsed.ok ? null : parsed.error
}
import { RoleGate } from '../auth/session-context'
import { BreakdownDonut, ExportShareBar } from './waveC'

/**
 * A11 Treasury & liquidity (`/treasury`) — D-57 PR-B treasury UI.
 *
 * Reads E45 `GET /api/v1/admin/treasury?institutionId=…` (prefunded
 * balances, funding movements each linked to a ledger journal) and files
 * fund / transfer movements through E43/E44 dual control: the maker
 * previews the exact intent that will be persisted, files it (202
 * PENDING, nothing moves), and a second, different admin approves in the
 * approvals queue before anything executes. Maker and checker stay the
 * existing admin roles — treasury/operator role intent is still a
 * founder decision, so this page invents no extra role gating.
 *
 * Honest-display rules:
 * - No threshold value is hard-coded here. The threshold/escalation
 *   display comes only from the intent/policy snapshot the backend
 *   persisted at filing (D-57 PR-A); `policyConfigured: false` is shown
 *   as "no threshold policy configured", never as a pass.
 * - A movement with no journal link shows "unlinked — investigate",
 *   never as funded.
 * - Funding/transfer are treasury movements, distinct from ledger
 *   corrections/adjustments (`/ledger/corrections`).
 * - Institution scope: the page is scoped by `?institutionId=`; rows the
 *   backend returns for another institution are hidden and counted, not
 *   silently shown.
 */

type FundForm = {
  institutionId: string
  amount: string
  currency: string
  account: string
  sourceAccount: string
  jurisdiction: string
  reason: string
}

type TransferForm = {
  institutionId: string
  fromAccount: string
  toAccount: string
  amount: string
  currency: string
  ledgerJournalReference: string
  jurisdiction: string
  reason: string
}

function Field({
  label,
  value,
  onChange,
  placeholder,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  placeholder?: string
}) {
  return (
    <label className="flex flex-col gap-1 text-sm text-fg-muted">
      {label}
      <Input
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
      />
    </label>
  )
}

function plainWords(value?: string | null): string {
  if (!value) return 'Account'
  return value.toLowerCase().replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
}
/** Plain status text — never a raw PENDING_APPROVAL-style token. */
export function plainTreasuryStatus(value?: string | null): string {
  if (!value?.trim()) return 'Status not reported'
  const words = value.trim().toLowerCase().replace(/[-_]+/g, ' ')
  return words.charAt(0).toUpperCase() + words.slice(1)
}
export function currencyDisplayLabel(code?: string | null): string {
  const clean = code?.trim().toUpperCase()
  if (!clean || clean === 'XXX') return 'Currency not reported'
  const names: Record<string, string> = { NGN: 'Nigerian naira', USD: 'US dollar', EUR: 'Euro', GBP: 'British pound', GHS: 'Ghanaian cedi', KES: 'Kenyan shilling', ZAR: 'South African rand', AED: 'UAE dirham', TESTUSD: 'Test US dollar', TESTNGN: 'Test Nigerian naira' }
  return names[clean] ? `${names[clean]} (${clean})` : clean
}
function accountLabel(row: TreasuryPosition): string {
  const base = `${row.currency ? row.currency.trim().toUpperCase() : 'Currency not reported'} ${plainWords(row.accountType)} account`
  const available =
    row.availableMinor != null && row.currency
      ? formatMinor(row.availableMinor, row.currency)
      : null
  return available ? `${base} · ${available} available` : base
}
const isUuidLike = (value?: string | null): boolean =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test((value ?? '').trim())
function Picker({ label, value, onChange, options, optional }: {
  label: string; value: string; onChange: (v: string) => void
  options: Array<{ id: string; label: string }>; optional?: boolean
}) {
  return (
    <label className="flex flex-col gap-1 text-sm text-fg-muted">
      {label}
      <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}
        className="min-h-10 rounded-[var(--radius-panel)] border border-border bg-canvas-elevated px-3 text-fg">
        {optional ? <option value="">Not supplied</option> : null}
        {!optional && !options.some((o) => o.id === value) ? <option value={value}>{value ? 'Selected' : 'Select'}</option> : null}
        {options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
      </select>
    </label>
  )
}

/** Balance check against the E45 positions actually returned — display
 * only; the backend/engine remains the authority at execution. */
function balanceCheck(
  positions: TreasuryPosition[],
  institutionId: string,
  currency: string,
  account: string,
  amountMinor: number,
): { text: string; exceeds: boolean } {
  const match = positions.find(
    (p) =>
      p.institutionId === institutionId &&
      p.currency.toUpperCase() === currency.toUpperCase() &&
      (account === '' || p.accountId === account),
  )
  if (!match || match.availableMinor === null || match.availableMinor === undefined) {
    return {
      text: 'Balance unavailable for this institution/asset/account in the treasury data returned — this filing is not balance-validated here; it is checked again at execution.',
      exceeds: false,
    }
  }
  const available = formatMinor(match.availableMinor, match.currency) ?? 'unavailable'
  if (amountMinor > match.availableMinor) {
    return {
      text: `Amount exceeds the available balance ${available} on the ${accountLabel(match)}. Reduce the amount or fund the account first.`,
      exceeds: true,
    }
  }
  return {
    text: `Within the available balance ${available} on the ${accountLabel(match)} (balance as returned; rechecked before anything moves).`,
    exceeds: false,
  }
}

/* Amounts are entered in major units (10.50); conversion to minor
 * units for the wire happens in majorToMinorNumber, currency-aware. */

type TreasuryTab = 'balances' | 'actions' | 'limits' | 'filings'

export default function Treasury() {
  const [searchParams, setSearchParams] = useSearchParams()
  const sessionInstitutionId = useSessionInstitutionId()
  const scopeInstitutionId = searchParams.get('institutionId') ?? sessionInstitutionId ?? ''
  const [activeTab, setActiveTab] = useState<TreasuryTab>('balances')

  const [state, setState] = useState<DataState>({ status: 'loading' })
  const [data, setData] = useState<TreasuryData | null>(null)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [fetchMs, setFetchMs] = useState<number | null>(null)
  const [loading, setLoading] = useState(true)
  // Institution directory tracked to settlement: the selector shows
  // the institution's name, never "Loading choice…" or a raw
  // reference while the directory is still on its way.
  const [institutions, setInstitutions] = useState<InstitutionSummary[]>([])
  const [directorySettled, setDirectorySettled] = useState(false)
  useEffect(() => {
    let cancelled = false
    fetchInstitutions()
      .then((rows) => { if (!cancelled) setInstitutions(rows) })
      .catch(() => { if (!cancelled) setInstitutions([]) })
      .finally(() => { if (!cancelled) setDirectorySettled(true) })
    return () => { cancelled = true }
  }, [])
  const institutionOptions = institutions
    .map((row) => {
      const id = row.institutionId ?? row.id
      return id && row.name?.trim() ? { id, label: row.name.trim() } : null
    })
    .filter((row): row is { id: string; label: string } => row !== null)
    .sort((a, b) => a.label.localeCompare(b.label))
  const institutionName = (id?: string | null): string => {
    if (!id) return 'Institution not reported'
    const found = institutionOptions.find((option) => option.id === id)
    if (found) return found.label
    return directorySettled ? 'Institution not reported' : 'Institution'
  }

  const load = useCallback(() => {
    const started = Date.now()
    setLoading(true)
    setState({ status: 'loading' })
    fetchTreasury(scopeInstitutionId || undefined)
      .then((result) => {
        setData(result)
        setLastUpdated(new Date())
        setFetchMs(Date.now() - started)
        setLoading(false)
      })
      .catch((error: unknown) => {
        setLoading(false)
        setState(stateForError(error))
      })
  }, [scopeInstitutionId])

  useEffect(() => {
    load()
  }, [load])

  // Maker-checker visibility: treasury fund/transfer approvals (E22 list,
  // filtered by action). A failure here is shown as unavailable, it does
  // not blank the balances above.
  const [approvals, setApprovals] = useState<ApprovalRecord[]>([])
  const [approvalsPendingTotal, setApprovalsPendingTotal] = useState<number | undefined>(undefined)
  const [approvalsState, setApprovalsState] = useState<DataState>({ status: 'loading' })
  const [selected, setSelected] = useState<ApprovalRecord | null>(null)

  const loadApprovals = useCallback(() => {
    setApprovalsState({ status: 'loading' })
    Promise.all([
      fetchApprovals({ action: 'treasury.fund' }, { page: 1, pageSize: 25 }),
      fetchApprovals({ action: 'treasury.transfer' }, { page: 1, pageSize: 25 }),
    ])
      .then(([funds, transfers]) => {
        const merged = [...funds.items, ...transfers.items].sort((a, b) =>
          b.createdAt.localeCompare(a.createdAt),
        )
        setApprovals(merged)
        // Full-set pending filings from each action list's
        // meta.summary (all pages, platform scope).
        const fundPending = summaryCount(funds.meta?.summary, 'pending')
        const transferPending = summaryCount(transfers.meta?.summary, 'pending')
        setApprovalsPendingTotal(
          fundPending !== undefined && transferPending !== undefined
            ? fundPending + transferPending
            : undefined,
        )
        setApprovalsState(
          merged.length === 0
            ? {
                status: 'empty',
                title: 'No treasury filings',
                description:
                  'No treasury fund or transfer requests were returned. File one above — it appears here as pending until a second admin decides.',
              }
            : { status: 'loading' },
        )
      })
      .catch((error: unknown) => {
        setApprovalsState(stateForError(error))
      })
  }, [])

  useEffect(() => {
    loadApprovals()
  }, [loadApprovals])

  // Holds (read-only here: placing/releasing a hold is not a console
  // action — the backend deliberately does not expose it to Admin).
  const [holds, setHolds] = useState<ComplianceHold[]>([])
  const [holdsState, setHoldsState] = useState<DataState>({ status: 'loading' })
  const [holdStatus, setHoldStatus] = useState('ACTIVE')
  const loadHolds = useCallback(() => {
    setHoldsState({ status: 'loading' })
    fetchComplianceHolds(
      { page: 1, pageSize: 25 },
      { institutionId: scopeInstitutionId || undefined, status: holdStatus || undefined },
    )
      .then((result) => {
        setHolds(result.items)
        setHoldsState(
          result.items.length === 0
            ? { status: 'empty', title: 'No holds', description: 'No holds match this view.' }
            : { status: 'loading' },
        )
      })
      .catch((error: unknown) => setHoldsState(stateForError(error)))
  }, [scopeInstitutionId, holdStatus])
  useEffect(() => {
    loadHolds()
  }, [loadHolds])
  const [balanceSearch, setBalanceSearch] = useState('')

  const allPositions = data?.positions ?? []
  const allMovements = data?.movements ?? []
  // Institution scope enforced in display: hide (and count) rows for any
  // other institution than the scoped one.
  const inScope = (institutionId?: string) =>
    scopeInstitutionId === '' || institutionId === scopeInstitutionId
  const positions = allPositions.filter((p) => inScope(p.institutionId))
  const movements = allMovements.filter((m) => inScope(m.institutionId))
  const visibleApprovals = approvals.filter((record) => {
    if (scopeInstitutionId === '') return true
    return treasuryIntentOf(record)?.institutionId === scopeInstitutionId
  })
  const linkedMovements = movements.filter((m) => m.journalId).length
  const hasData = data !== null
  const currencies = [...new Set(positions.map((row) => row.currency).filter(Boolean))]
    .sort((a, b) => positions.filter((r) => r.currency === b).reduce((n, r) => n + (r.availableMinor ?? 0), 0)
      - positions.filter((r) => r.currency === a).reduce((n, r) => n + (r.availableMinor ?? 0), 0))
  const defaultCurrency = currencies[0] ?? ''
  const totalsByCurrency = currencies.map((currency) => {
    const rows = positions.filter((r) => r.currency === currency)
    const sumKnown = (pick: (r: TreasuryPosition) => number | null | undefined) => {
      const known = rows.map(pick).filter((v): v is number => v != null)
      return { total: known.reduce((n, v) => n + v, 0), knownCount: known.length, rowCount: rows.length }
    }
    return {
      currency,
      available: sumKnown((r) => r.availableMinor),
      reserved: sumKnown((r) => r.reservedMinor),
      credit: sumKnown((r) => r.creditLineMinor),
    }
  })
  const totalText = (
    pick: (t: (typeof totalsByCurrency)[number]) => { total: number; knownCount: number; rowCount: number },
  ) =>
    totalsByCurrency
      .map((t) => {
        const part = pick(t)
        if (part.knownCount === 0) return `${t.currency} not reported`
        const amount = formatMinor(part.total, t.currency)
        return part.knownCount < part.rowCount
          ? `${amount} reported (${part.rowCount - part.knownCount} account${part.rowCount - part.knownCount === 1 ? '' : 's'} not reported)`
          : amount
      })
      .filter(Boolean)
      .join(' · ') || 'Not reported'
  // Credit lines reported as lines (limit/used) win over per-account
  // credit figures, which may repeat the same line on several accounts.
  const creditLines = (data?.creditLines ?? []).filter((row) => row.currency)
  const creditText = creditLines.length
    ? creditLines
        .map((row) => {
          const limit = row.limitMinor != null ? formatMinor(row.limitMinor, row.currency) : null
          const used = row.usedMinor != null ? formatMinor(row.usedMinor, row.currency) : null
          return [limit ? `${limit} limit` : `${row.currency} limit not reported`, used ? `${used} used` : null]
            .filter(Boolean)
            .join(' · ')
        })
        .join(' · ')
    : positions.some((r) => r.creditLineMinor != null)
      ? `${totalText((t) => t.credit)} (per-account figures)`
      : 'Not reported'
  const accountOptions = (currency: string) => positions
    .filter((row) => row.accountId && row.currency === currency)
    .map((row) => ({ id: row.accountId as string, label: accountLabel(row) }))
  /** Name-first account display: the account's label when it is in
   * the returned positions, a short reference only when it is not. */
  const accountDisplay = (accountId?: string | null): string => {
    if (!accountId?.trim()) return 'not supplied'
    const found = allPositions.find((row) => row.accountId === accountId)
    if (found) return accountLabel(found)
    return isUuidLike(accountId) ? `Account not reported (ref ${shortId(accountId)})` : accountId
  }

  /* ------------------------------------------------------------ fund -- */
  const [fund, setFund] = useState<FundForm>({
    institutionId: scopeInstitutionId,
    amount: '',
    currency: '',
    account: '',
    sourceAccount: '',
    jurisdiction: '',
    reason: '',
  })
  const [fundPreview, setFundPreview] = useState(false)
  const [fundState, setFundState] = useState<DataState | null>(null)
  const [fundFiled, setFundFiled] = useState<ApprovalRecord | null>(null)

  const validateFund = (): string | null => {
    if (!fund.institutionId.trim()) return 'Institution is required.'
    if (!fund.currency.trim()) return 'Currency / asset is required.'
    if (majorToMinorNumber(fund.amount, fund.currency) === null)
      return majorAmountError(fund.amount, fund.currency) ?? 'Enter a valid amount.'
    if (!fund.reason.trim()) return 'Purpose (reason) is required — it is persisted on the intent.'
    return null
  }

  const fundAmount = majorToMinorNumber(fund.amount, fund.currency)
  const fundBalance =
    fundAmount === null
      ? null
      : balanceCheck(
          positions,
          fund.institutionId.trim(),
          fund.currency.trim(),
          fund.sourceAccount.trim(),
          fundAmount,
        )

  const previewFund = () => {
    const error = validateFund()
    if (error) {
      setFundState({ status: 'error', message: error })
      setFundPreview(false)
      return
    }
    setFundState(null)
    setFundFiled(null)
    setFundPreview(true)
  }

  const submitFund = () => {
    const error = validateFund()
    const amount = majorToMinorNumber(fund.amount, fund.currency)
    if (error || amount === null) {
      setFundState({ status: 'error', message: error ?? 'Invalid amount.' })
      return
    }
    setFundState({ status: 'loading' })
    fileTreasuryFund(
      {
        institutionId: fund.institutionId.trim(),
        amount,
        currency: fund.currency.trim(),
        account: fund.account.trim() || undefined,
        sourceAccount: fund.sourceAccount.trim() || undefined,
        jurisdiction: fund.jurisdiction.trim() || undefined,
        reason: fund.reason.trim(),
      },
      // Fresh key per filing, generated at filing time and never reused
      // for a distinct movement.
      { idempotencyKey: newIdempotencyKey() },
    )
      .then((record) => {
        setFundFiled(record)
        setFundState(null)
        setFundPreview(false)
        loadApprovals()
        load()
      })
      .catch((err: unknown) => setFundState(stateForError(err)))
  }

  /* -------------------------------------------------------- transfer -- */
  const [transfer, setTransfer] = useState<TransferForm>({
    institutionId: scopeInstitutionId,
    fromAccount: '',
    toAccount: '',
    amount: '',
    currency: '',
    ledgerJournalReference: '',
    jurisdiction: '',
    reason: '',
  })
  const [transferPreview, setTransferPreview] = useState(false)
  const [transferState, setTransferState] = useState<DataState | null>(null)
  const [transferFiled, setTransferFiled] = useState<ApprovalRecord | null>(null)

  const validateTransfer = (): string | null => {
    if (!transfer.institutionId.trim()) return 'Institution is required.'
    if (!transfer.fromAccount.trim() || !transfer.toAccount.trim())
      return 'From account and to account are required.'
    if (transfer.fromAccount.trim() === transfer.toAccount.trim())
      return 'From account and to account must differ — a transfer to itself moves nothing.'
    if (!transfer.currency.trim()) return 'Currency / asset is required.'
    if (majorToMinorNumber(transfer.amount, transfer.currency) === null)
      return majorAmountError(transfer.amount, transfer.currency) ?? 'Enter a valid amount.'
    if (!transfer.reason.trim())
      return 'Purpose (reason) is required — it is persisted on the intent.'
    return null
  }

  const transferAmount = majorToMinorNumber(transfer.amount, transfer.currency)
  const transferBalance =
    transferAmount === null
      ? null
      : balanceCheck(
          positions,
          transfer.institutionId.trim(),
          transfer.currency.trim(),
          transfer.fromAccount.trim(),
          transferAmount,
        )

  const previewTransfer = () => {
    const error = validateTransfer()
    if (error) {
      setTransferState({ status: 'error', message: error })
      setTransferPreview(false)
      return
    }
    if (transferBalance?.exceeds) {
      setTransferState({ status: 'error', message: transferBalance.text })
      setTransferPreview(false)
      return
    }
    setTransferState(null)
    setTransferFiled(null)
    setTransferPreview(true)
  }

  const submitTransfer = () => {
    const error = validateTransfer()
    const amount = majorToMinorNumber(transfer.amount, transfer.currency)
    if (error || amount === null) {
      setTransferState({ status: 'error', message: error ?? 'Invalid amount.' })
      return
    }
    setTransferState({ status: 'loading' })
    fileTreasuryTransfer(
      {
        institutionId: transfer.institutionId.trim(),
        fromAccount: transfer.fromAccount.trim(),
        toAccount: transfer.toAccount.trim(),
        amount,
        currency: transfer.currency.trim(),
        ledgerJournalReference: transfer.ledgerJournalReference.trim() || undefined,
        jurisdiction: transfer.jurisdiction.trim() || undefined,
        reason: transfer.reason.trim(),
      },
      { idempotencyKey: newIdempotencyKey() },
    )
      .then((record) => {
        setTransferFiled(record)
        setTransferState(null)
        setTransferPreview(false)
        loadApprovals()
        load()
      })
      .catch((err: unknown) => setTransferState(stateForError(err)))
  }

  useEffect(() => {
    const usable = (currency: string) => positions.some((r) => r.currency === currency && (r.availableMinor ?? 0) > 0)
    setFund((f) => ({ ...f, institutionId: scopeInstitutionId, currency: usable(f.currency) ? f.currency : defaultCurrency }))
    setTransfer((t) => ({ ...t, institutionId: scopeInstitutionId, currency: usable(t.currency) ? t.currency : defaultCurrency }))
    // Scope/default currency only; do not reset amounts or reasons.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scopeInstitutionId, defaultCurrency])

  const previewNotes = (
    <>
      <p className="text-sm">
        Approvals required: maker-checker — a second, different admin must approve in the{' '}
        <Link className="text-accent underline" to="/approvals">
          approvals queue
        </Link>{' '}
        before anything moves. Filing alone moves nothing.
      </p>
      <p className="text-sm">
        Limits: this institution&apos;s limits are checked when you file and records
        exactly what applied. If no limits are set up, the filing says so plainly — a second
        person must still approve.
      </p>
      <p className="text-sm">
        Each filing is sent once and never duplicated, so two distinct movements are
        always recorded separately.
      </p>
    </>
  )

  const filedSummary = (record: ApprovalRecord) => {
    const intent = treasuryIntentOf(record)
    return (
      <Alert>
        <Alert.Indicator />
        <Alert.Content>
          <Alert.Title>
            Filed — request ref {shortId(record.approvalId)} is {plainTreasuryStatus(record.status).toLowerCase()}
          </Alert.Title>
          <Alert.Description>
            Nothing has moved yet. Filed by {plainActor(record.makerId)}; a second, different admin decides in the{' '}
            <Link className="text-accent underline" to="/approvals">
              approvals queue
            </Link>
            .{' '}
            {intent
              ? intent.policyConfigured
                ? `This institution's limits were checked${intent.escalated ? ' and this amount needs two approvers, not one' : ''} — see the filing detail.`
                : 'No limits were set up for this institution when this was filed, so no limit check ran — a second person must still approve. Set limits in the gateway configuration before filing more.'
              : 'No persisted intent was returned on this record — investigate before approval.'}
          </Alert.Description>
        </Alert.Content>
      </Alert>
    )
  }

  return (
    <>
      <PageHeader
        title="Treasury & liquidity"
      />
      <RefreshBar
        lastUpdated={lastUpdated}
        fetchMs={fetchMs}
        loading={loading}
        onRefresh={() => {
          load()
          loadApprovals()
          loadHolds()
        }}
      />

      <LedgerSection>
        <div className="grid gap-3 grid-12 md:grid-12-2">
          <label className="flex flex-col gap-1 text-sm text-fg-muted">
            Institution
            {!directorySettled ? (
              <span role="status" aria-label="Institution" className="flex min-h-10 items-center">
                <Skeleton className="h-4 w-40" />
              </span>
            ) : (
              <Select
                aria-label="Institution"
                selectedKey={scopeInstitutionId || ''}
                onSelectionChange={(key) => {
                  const value = key == null ? '' : String(key)
                  const next = new URLSearchParams(searchParams)
                  if (value) next.set('institutionId', value)
                  else next.delete('institutionId')
                  setSearchParams(next, { replace: true })
                }}
              >
                <Select.Trigger>
                  <Select.Value>
                    {scopeInstitutionId
                      ? !searchParams.get('institutionId') && scopeInstitutionId === sessionInstitutionId
                        ? `${institutionName(scopeInstitutionId)} (your institution)`
                        : institutionName(scopeInstitutionId)
                      : sessionInstitutionId
                        ? `${institutionName(sessionInstitutionId)} (your institution)`
                        : 'Pick an institution'}
                  </Select.Value>
                  <Select.Indicator />
                </Select.Trigger>
                <Select.Popover>
                  <ListBox>
                    <ListBox.Item key="" id="">{sessionInstitutionId ? `Your institution (${institutionName(sessionInstitutionId)})` : 'Pick an institution'}</ListBox.Item>
                    {scopeInstitutionId && !institutionOptions.some((o) => o.id === scopeInstitutionId) ? (
                      <ListBox.Item key={scopeInstitutionId} id={scopeInstitutionId}>{institutionName(scopeInstitutionId)}</ListBox.Item>
                    ) : null}
                    {institutionOptions.map((option) => (
                      <ListBox.Item key={option.id} id={option.id}>{option.label}</ListBox.Item>
                    ))}
                  </ListBox>
                </Select.Popover>
              </Select>
            )}
          </label>
          <p className="self-end text-sm text-fg-muted">
            {scopeInstitutionId ? institutionName(scopeInstitutionId) : 'Pick an institution to see its balances.'}
          </p>
        </div>
      </LedgerSection>

      {state.status === 'loading' && !hasData ? <SkeletonTable cols={6} /> : null}
      {hasData ? (
        <MetricsRow className="items-start">
          <MetricCard compact label={scopeInstitutionId ? `Total available — ${institutionName(scopeInstitutionId)}` : 'Total available — all institutions returned'} value={positions.length ? totalText((t) => t.available) : 'No balances reported'} />
          <MetricCard compact label="Reserved" value={positions.length ? totalText((t) => t.reserved) : 'Not reported'} />
          <MetricCard compact label="Credit line" value={creditText} />
          <MetricCard
            compact
            label="Filings waiting"
            value={
              !scopeInstitutionId && approvalsPendingTotal !== undefined
                ? approvalsPendingTotal
                : visibleApprovals.filter((r) => (r.status ?? '').toUpperCase() === 'PENDING').length
            }
          />
        </MetricsRow>
      ) : null}
      {hasData && (positions.length > 0 || visibleApprovals.length > 0 || movements.length > 0) ? (
        <div className="mb-6 mt-6 grid min-w-0 items-start gap-6 grid-12 lg:grid-12-3 [&>*]:min-w-0 [&_ul]:max-h-40 [&_ul]:overflow-y-auto">
          {positions.length > 0 ? (
            <BreakdownDonut title="Balance accounts by currency" rows={positions} labelOf={(r) => currencyDisplayLabel(r.currency)} centreLabel="accounts" />
          ) : null}
          {visibleApprovals.length > 0 ? (
            <BreakdownDonut title="Filings by status" rows={visibleApprovals} labelOf={(r) => plainTreasuryStatus(r.status)} centreLabel="filings" />
          ) : null}
          {movements.length > 0 ? (
            <BreakdownDonut title="Movements by journal link" rows={movements} labelOf={(m) => m.journalId ? 'Linked to a journal' : 'Unlinked — investigate'} centreLabel="movements" />
          ) : null}
        </div>
      ) : null}
      {state.status !== 'loading' && !hasData ? (
        <DataStateView state={state} onRetry={load} />
      ) : null}

      {hasData ? (
        <>
          <SectionTabs
            tabs={[
              { id: 'balances', label: 'Balances' },
              { id: 'actions', label: 'Actions' },
              { id: 'limits', label: 'Limits & holds' },
              {
                id: 'filings',
                label: 'Filings',
                count: visibleApprovals.length,
              },
            ]}
            activeId={activeTab}
            onChange={(id) => setActiveTab(id as TreasuryTab)}
          />

          {activeTab === 'balances' ? (
          <LedgerSection title={<>Prefunded balances</>}>
<div>
              <div className="mb-3 max-w-sm">
                <Field label="Search balances" value={balanceSearch} onChange={setBalanceSearch} placeholder="Account, institution or currency" />
              </div>
              <ExportShareBar filename="treasury-balances.csv" headers={['account','institution','currency','available (minor)','reserved (minor)']} rows={positions.filter((row) => !balanceSearch.trim() || `${accountLabel(row)} ${institutionName(row.institutionId)} ${row.currency}`.toLowerCase().includes(balanceSearch.trim().toLowerCase())).map((r) => [accountLabel(r), institutionName(r.institutionId), r.currency, r.availableMinor ?? '', r.reservedMinor ?? ''])} />
              {positions.filter((row) => !balanceSearch.trim() || `${accountLabel(row)} ${institutionName(row.institutionId)} ${row.currency}`.toLowerCase().includes(balanceSearch.trim().toLowerCase())).length === 0 ? (
                <div className="flex flex-col items-start gap-2" role="status">
                  <p className="text-sm text-fg">No balances match “{balanceSearch.trim()}”.</p>
                  <Button variant="primary" size="sm" onPress={() => setBalanceSearch('')}>Clear search</Button>
                </div>
              ) : (
                <LedgerTable label="Prefunded balances">
                    <thead>
                      <tr>
                        <th scope="col">Account</th>
                      <th scope="col">Institution</th>
                      <th scope="col">Currency</th>
                      <th scope="col">Available</th>
                      <th scope="col">Reserved</th>
                      <th scope="col">Credit line</th>
                      </tr>
                    </thead>
                    <tbody>
                      {positions.filter((row) => !balanceSearch.trim() || `${accountLabel(row)} ${institutionName(row.institutionId)} ${row.currency}`.toLowerCase().includes(balanceSearch.trim().toLowerCase())).map((row, index) => (
                        <tr key={row.accountId ?? `${row.currency}-${index}`}>
                          <td>{accountLabel(row)}</td>
                          <td>{institutionName(row.institutionId)}</td>
                          <td>{currencyDisplayLabel(row.currency)}</td>
                          <td>
                            {row.availableMinor === null || row.availableMinor === undefined ? (
                              <span className="text-fg-muted">unavailable</span>
                            ) : (
                              <Money amountMinor={row.availableMinor} currency={row.currency} />
                            )}
                          </td>
                          <td>
                            {row.reservedMinor === null || row.reservedMinor === undefined ? (
                              <span className="text-fg-muted">Not reported</span>
                            ) : (
                              <Money amountMinor={row.reservedMinor} currency={row.currency} />
                            )}
                          </td>
                          <td>
                            {row.creditLineMinor === null || row.creditLineMinor === undefined ? (
                              <span className="text-fg-muted">Not reported</span>
                            ) : (
                              <Money amountMinor={row.creditLineMinor} currency={row.currency} />
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                </LedgerTable>
              )}
            </div>
          </LedgerSection>
          ) : null}

          {activeTab === 'actions' ? (
          <>
          <RoleGate action="mutate">
          <LedgerSection title={<>Add money to a treasury account</>}>
<div className="flex flex-col gap-3">
              <div className="grid gap-3 grid-12 md:grid-12-2">
                <Picker label="Fund institution" value={fund.institutionId} onChange={(v) => setFund({ ...fund, institutionId: v })} options={institutionOptions.length ? institutionOptions : [{ id: scopeInstitutionId, label: institutionName(scopeInstitutionId) }]} />
                <MoneyInput label="Fund amount" value={fund.amount} currency={fund.currency} onChange={(v) => setFund({ ...fund, amount: v })} />
                <Picker label="Fund currency / asset" value={fund.currency} onChange={(v) => setFund({ ...fund, currency: v, account: '', sourceAccount: '' })} options={(currencies.length ? currencies : ['NGN', 'USD']).map((c) => ({ id: c, label: c }))} />
                <Picker optional label="Fund destination account (optional)" value={fund.account} onChange={(v) => setFund({ ...fund, account: v })} options={accountOptions(fund.currency)} />
                <Picker optional label="Fund source account (optional)" value={fund.sourceAccount} onChange={(v) => setFund({ ...fund, sourceAccount: v })} options={accountOptions(fund.currency)} />
                <Picker optional label="Fund jurisdiction (optional)" value={fund.jurisdiction} onChange={(v) => setFund({ ...fund, jurisdiction: v })} options={['NG','US','GB','GH','KE','ZA','AE'].map((c) => ({ id: c, label: c }))} />
                <Field label="Fund purpose (reason)" value={fund.reason} onChange={(v) => setFund({ ...fund, reason: v })} placeholder="Why is this funding needed?" />
              </div>
              {fundPreview && fundAmount !== null ? (
                <div className="flex flex-col gap-2">
                  <p className="text-sm">
                    Preview — exactly what will be filed: fund a treasury account{' '}
                    for {institutionName(fund.institutionId.trim())},{' '}
                    <Money amountMinor={fundAmount} currency={fund.currency.trim()} />, source{' '}
                    {accountDisplay(fund.sourceAccount.trim() || null)}{' '}
                    → destination{' '}
                    {accountDisplay(fund.account.trim() || null)},
                    jurisdiction {fund.jurisdiction.trim() || 'not supplied'}, purpose “
                    {fund.reason.trim()}”, operator recorded as the maker, status{' '}
                    pending approval.
                  </p>
                  {fundBalance ? <p className="text-sm">{fundBalance.text}</p> : null}
                  {previewNotes}
                  <div className="flex gap-2">
                    <Button variant="primary" size="sm" onPress={submitFund} isDisabled={fundState?.status === 'loading'}>
                      File fund for approval
                    </Button>
                    <Button variant="secondary" size="sm" onPress={() => setFundPreview(false)}>
                      Back
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap gap-2">
                  <Button variant="primary" size="sm" onPress={previewFund}>
                    Preview fund filing
                  </Button>
                  <Button variant="secondary" size="sm" onPress={() => { setFund({ institutionId: scopeInstitutionId, amount: '', currency: '', account: '', sourceAccount: '', jurisdiction: '', reason: '' }); setFundState(null) }}>Cancel</Button>
                                  </div>
              )}
              {fundState ? <DataStateView state={fundState} /> : null}
              {fundFiled ? filedSummary(fundFiled) : null}
            </div>
          </LedgerSection>
          </RoleGate>

          <RoleGate action="mutate">
          <LedgerSection title={<>Move money between treasury accounts</>}>
<div className="flex flex-col gap-3">
              <div className="grid gap-3 grid-12 md:grid-12-2">
                <Picker label="Transfer institution" value={transfer.institutionId} onChange={(v) => setTransfer({ ...transfer, institutionId: v })} options={institutionOptions.length ? institutionOptions : [{ id: scopeInstitutionId, label: institutionName(scopeInstitutionId) }]} />
                <MoneyInput label="Transfer amount" value={transfer.amount} currency={transfer.currency} onChange={(v) => setTransfer({ ...transfer, amount: v })} />
                <Picker label="Transfer currency / asset" value={transfer.currency} onChange={(v) => setTransfer({ ...transfer, currency: v, fromAccount: '', toAccount: '' })} options={(currencies.length ? currencies : ['NGN', 'USD']).map((c) => ({ id: c, label: c }))} />
                <Picker label="Transfer from account" value={transfer.fromAccount} onChange={(v) => setTransfer({ ...transfer, fromAccount: v })} options={accountOptions(transfer.currency)} />
                <Picker label="Transfer to account" value={transfer.toAccount} onChange={(v) => setTransfer({ ...transfer, toAccount: v })} options={accountOptions(transfer.currency)} />
                <Picker optional label="Transfer jurisdiction (optional)" value={transfer.jurisdiction} onChange={(v) => setTransfer({ ...transfer, jurisdiction: v })} options={['NG','US','GB','GH','KE','ZA','AE'].map((c) => ({ id: c, label: c }))} />
                <Field label="Transfer ledger journal reference (optional)" value={transfer.ledgerJournalReference} onChange={(v) => setTransfer({ ...transfer, ledgerJournalReference: v })} placeholder="journal reference" />
                <Field label="Transfer purpose (reason)" value={transfer.reason} onChange={(v) => setTransfer({ ...transfer, reason: v })} placeholder="Why is this transfer needed?" />
              </div>
              {transferPreview && transferAmount !== null ? (
                <div className="flex flex-col gap-2">
                  <p className="text-sm">
                    Preview — exactly what will be filed:{' '}
                    transfer treasury funds for {institutionName(transfer.institutionId.trim())},{' '}
                    <Money amountMinor={transferAmount} currency={transfer.currency.trim()} />, source{' '}
                    {accountDisplay(transfer.fromAccount.trim())} → destination{' '}
                    {accountDisplay(transfer.toAccount.trim())}, jurisdiction{' '}
                    {transfer.jurisdiction.trim() || 'not supplied'}, purpose “
                    {transfer.reason.trim()}”, operator recorded as the maker, status{' '}
                    pending approval.
                  </p>
                  {transferBalance ? <p className="text-sm">{transferBalance.text}</p> : null}
                  {previewNotes}
                  <div className="flex gap-2">
                    <Button variant="primary" size="sm" onPress={submitTransfer} isDisabled={transferState?.status === 'loading'}>
                      File transfer for approval
                    </Button>
                    <Button variant="secondary" size="sm" onPress={() => setTransferPreview(false)}>
                      Back
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap gap-2">
                  <Button variant="primary" size="sm" onPress={previewTransfer}>
                    Preview transfer filing
                  </Button>
                  <Button variant="secondary" size="sm" onPress={() => { setTransfer({ institutionId: scopeInstitutionId, fromAccount: '', toAccount: '', amount: '', currency: '', ledgerJournalReference: '', jurisdiction: '', reason: '' }); setTransferState(null) }}>Cancel</Button>
                                  </div>
              )}
              {transferState ? <DataStateView state={transferState} /> : null}
              {transferFiled ? filedSummary(transferFiled) : null}
            </div>
          </LedgerSection>
          </RoleGate>
          </>
          ) : null}

          {activeTab === 'limits' ? (
          <>
          <LedgerSection title={<>Money limits</>}>
            <p className="text-sm text-fg-muted">Limits applied to each request are recorded on it — open a request and choose “View details”.</p>
          </LedgerSection>
          <LedgerSection title={<>Holds on money</>}>
<div className="flex flex-col gap-3">
              <div className="flex flex-wrap gap-2">
                {['ACTIVE', 'RELEASED', 'CAPTURED', 'EXPIRED', ''].map((status) => (
                  <Button key={status || 'all'} variant={holdStatus === status ? 'primary' : 'secondary'} size="sm" onPress={() => setHoldStatus(status)}>
                    {status === '' ? 'All' : status.charAt(0) + status.slice(1).toLowerCase()}
                  </Button>
                ))}
              </div>
              {holds.length === 0 ? (
                <DataStateView state={holdsState} onRetry={loadHolds} />
              ) : (
                <LedgerTable label="Holds">
                    <thead>
                      <tr>
                        <th scope="col">Reason</th>
                      <th scope="col">Amount</th>
                      <th scope="col">Account</th>
                      <th scope="col">Status</th>
                      <th scope="col">Placed by</th>
                      <th scope="col">Placed</th>
                      <th scope="col">Expires</th>
                      </tr>
                    </thead>
                    <tbody>
                      {holds.map((row) => (
                        <tr key={row.id ?? row.holdId}>
                          <td>{row.reason ?? 'Hold'}</td>
                          <td><Money amountMinor={row.amountMinor} currency={row.currency} /></td>
                          <td>{accountDisplay(row.accountId)}</td>
                          <td>{row.status ? <StatusBadge status={row.status} /> : '—'}</td>
                          <td>{plainActor(row.placedBy)}</td>
                          <td>{formatLagosTime(row.createdAt) ?? '—'}</td>
                          <td>{formatLagosTime(row.expiresAt) ?? '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                </LedgerTable>
              )}
            </div>
          </LedgerSection>
          </>
          ) : null}

          {activeTab === 'filings' ? (
          <LedgerSection className="mt-4 p-3 md:p-4" title={<>Treasury requests — second-person approval</>}>
<div>
              {approvalsState.status !== 'loading' && visibleApprovals.length === 0 ? (
                <DataStateView state={approvalsState} onRetry={loadApprovals} />
              ) : visibleApprovals.length === 0 ? (
                <p className="text-sm text-fg-muted">Loading treasury filings…</p>
              ) : (
                <LedgerTable label="Treasury filings">
                    <thead>
                      <tr>
                        <th scope="col">Request</th>
                        <th scope="col">Institution</th>
                        <th scope="col">Amount</th>
                        <th scope="col">Filed by</th>
                        <th scope="col">Status</th>
                        <th scope="col">Details</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visibleApprovals.map((row) => {
                        const intent = treasuryIntentOf(row)
                        return (
                          <tr key={row.approvalId}>
                            <td>
                              {plainAction(row.action)}
                              <span className="block text-xs text-fg-muted">Ref {shortId(row.approvalId)}</span>
                            </td>
                            <td>{intent ? institutionName(intent.institutionId) : 'unavailable'}</td>
                            <td>
                              {intent ? (
                                <Money amountMinor={intent.amountMinor} currency={intent.asset} />
                              ) : (
                                <span className="text-fg-muted">unavailable</span>
                              )}
                            </td>
                            <td>
                              {plainActor(row.makerId)} →{' '}
                              {(row.decisions ?? []).length === 0
                                ? 'waiting for a second person'
                                : (row.decisions ?? []).map((d) => `${plainActor(d.by)} (${String(d.role ?? 'role not reported').replace(/[-_]+/g, ' ')})`).join(', ')}{' '}
                              ({(row.decisions ?? []).length} of {row.requiredSignoffs ?? 0} sign-offs)
                            </td>
                            <td>
                              {row.status ? <StatusBadge status={row.status} /> : 'Status not reported'}
                              <span className="block text-xs text-fg-muted">
                                {intent === null
                                  ? 'request details missing — investigate before approving'
                                  : intent.policyConfigured
                                    ? intent.escalated
                                      ? 'limits checked — two approvers needed'
                                      : 'limits checked'
                                    : 'no limits set up'}
                              </span>
                              {row.executeError ? (
                                <span className="block text-xs text-danger-text">
                                  Approved, but running it failed: {row.executeError}
                                </span>
                              ) : null}
                            </td>
                            <td>
                              <Button variant="secondary" size="sm" onPress={() => setSelected(row)}>
                                View details
                              </Button>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                </LedgerTable>
              )}
              {selected ? <IntentDetail record={selected} institutionName={institutionName} accountDisplay={accountDisplay} onClose={() => setSelected(null)} /> : null}
            </div>
          </LedgerSection>
          ) : null}

          {activeTab === 'balances' ? (
          <>
          <LedgerSection title={<>Funding movements</>}>
<div>
              {movements.length === 0 ? (
                <p className="text-sm text-fg-muted">No funding movements returned.</p>
              ) : (
                <LedgerTable label="Funding movements">
                    <thead>
                      <tr>
                        <th scope="col">Movement</th>
                      <th scope="col">Institution</th>
                      <th scope="col">Type</th>
                      <th scope="col">Amount</th>
                      <th scope="col">Ledger journal</th>
                      <th scope="col">Status</th>
                      <th scope="col">When</th>
                      </tr>
                    </thead>
                    <tbody>
                      {movements.map((row) => (
                        <tr key={row.movementId}>
                          <td>
                            {plainWords(row.type)} movement<span className="block text-xs text-fg-muted">{shortId(row.movementId)}</span>
                          </td>
                          <td>{institutionName(row.institutionId)}</td>
                          <td>{plainWords(row.type)}</td>
                          <td>
                            {row.amountMinor === null || row.amountMinor === undefined ? (
                              <span className="text-fg-muted">unavailable</span>
                            ) : (
                              <Money amountMinor={row.amountMinor} currency={row.currency} />
                            )}
                          </td>
                          <td>
                            {row.journalId ? (
                              <Link className="text-accent underline" to={`/ledger/journals/${encodeURIComponent(row.journalId)}`}>
                                Journal {shortId(row.journalId)}
                              </Link>
                            ) : (
                              <span className="text-fg">unlinked — investigate</span>
                            )}
                          </td>
                          <td>{row.status ? <StatusBadge status={row.status} /> : 'Not reported'}</td>
                          <td>{formatLagosTime(row.createdAt) ?? '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                </LedgerTable>
              )}
            </div>
          </LedgerSection>

          <LedgerSection title={<>Reconciliation visibility</>}>
<div>
              <p className="text-sm">
                {linkedMovements} of {movements.length} movements link to a ledger journal; {movements.length - linkedMovements} are unlinked.
              </p>
              <p className="mt-2 text-sm">
                <Link className="text-accent underline" to="/reconciliation">
                  Reconciliation breaks
                </Link>{' '}
                ·{' '}
                <Link className="text-accent underline" to="/reconciliation/runs">
                  Reconciliation runs
                </Link>{' '}
                ·{' '}
                <Link className="text-accent underline" to="/audit?action=treasury.fund">
                  Audit history
                </Link>
              </p>
            </div>
          </LedgerSection>

          <LedgerSection title={<>Exposure — {institutionName(scopeInstitutionId)}</>}>
            {data.exposure && Object.keys(data.exposure).length > 0 ? (
              <LedgerDl rows={[
                { term: 'Total exposure', value: data.exposure.totalExposureMinor != null || data.exposure.totalExposure != null ? (formatMinor(Number(data.exposure.totalExposureMinor ?? data.exposure.totalExposure), String(data.exposure.currency ?? defaultCurrency)) ?? 'Not reported') : 'Not reported' },
                { term: 'Currency', value: currencyDisplayLabel(String(data.exposure.currency ?? defaultCurrency)) },
                { term: 'Peak exposure', value: data.exposure.peakExposureMinor != null || data.exposure.peakExposure != null ? (formatMinor(Number(data.exposure.peakExposureMinor ?? data.exposure.peakExposure), String(data.exposure.currency ?? defaultCurrency)) ?? 'Not reported') : 'Not reported' },
                { term: 'Intraday exposure', value: data.exposure.intradayExposureMinor != null || data.exposure.intradayExposure != null ? (formatMinor(Number(data.exposure.intradayExposureMinor ?? data.exposure.intradayExposure), String(data.exposure.currency ?? defaultCurrency)) ?? 'Not reported') : 'Not reported' },
                { term: 'Exposure limit', value: data.exposure.limitMinor != null || data.exposure.limit != null ? (formatMinor(Number(data.exposure.limitMinor ?? data.exposure.limit), String(data.exposure.currency ?? defaultCurrency)) ?? 'Not reported') : 'Not reported' },
              ]} />
            ) : <p className="text-sm text-fg-muted">Exposure not reported for this institution.</p>}
          </LedgerSection>
          </>
          ) : null}
        </>
      ) : null}
    </>
  )
}

/** Persisted intent + policy snapshot for one treasury filing, exactly as
 * the backend recorded it. Missing fields render unavailable. */
function IntentDetail({
  record,
  institutionName,
  accountDisplay,
  onClose,
}: {
  record: ApprovalRecord
  institutionName: (id?: string | null) => string
  accountDisplay: (accountId?: string | null) => string
  onClose: () => void
}) {
  const intent = treasuryIntentOf(record)
  const payload = treasuryPayloadOf(record)
  const policy = intent?.policy ?? null
  const money = (minor: number | undefined) =>
    minor === undefined || minor === 0
      ? 'not set'
      : (intent?.asset ? formatMinor(minor, intent.asset) : `${minor.toLocaleString('en-GB')} minor units · currency not reported`  )
  const rows: Array<[string, string]> =
    intent === null
      ? []
      : [
          ['Institution', institutionName(intent.institutionId)],
          ['Filed by', plainActor(intent.operatorId)],
          ['What', plainAction(intent.action)],
          ['Purpose', intent.purpose],
          [
            'Amount',
            `${intent.asset ? (formatMinor(intent.amountMinor, intent.asset) ?? 'amount not reported') : `${intent.amountMinor.toLocaleString('en-GB')} minor units · currency not reported`} (${intent.asset || 'asset not reported'})`,
          ],
          ['Source', accountDisplay(intent.source || null)],
          ['Destination', accountDisplay(intent.destination || null)],
          ['Jurisdiction', intent.jurisdiction || 'not supplied'],
          ['Approvals required', intent.approvalsRequired.replace(/[-_]+/g, ' ')],
          ['Status when filed', plainTreasuryStatus(intent.status)],
          ['Filed at', formatLagosTime(intent.filedAt) ?? 'unavailable'],
          [
            'Limits check',
            intent.policyConfigured
              ? `limits were checked${intent.escalated ? ' — this amount needs two approvers' : ''}`
              : 'no limits were set up when this was filed; a second person still had to approve',
          ],
          ...(policy
            ? ([
                ['Limit per request', money(policy.perTransactionMinor)],
                [
                  'Total limit',
                  policy.aggregatePeriodMinor
                    ? `${money(policy.aggregatePeriodMinor)} per ${policy.aggregatePeriodHours ?? '—'}h`
                    : 'not set',
                ],
                ['Two approvers at or above', money(policy.escalationMinor)],
                ['Currencies covered', policy.assets?.join(', ') || 'not scoped'],
                ['Countries covered', policy.jurisdictions?.join(', ') || 'not scoped'],
              ] as Array<[string, string]>)
            : []),
          ['Request reference', shortId(payload?.idempotencyKey ?? record.targetId)],
          ['Expires', formatLagosTime(record.expiresAt) ?? 'unavailable'],
        ]
  return (
    <Drawer
      open
      title={`Treasury request (ref ${shortId(record.approvalId)})`}
      eyebrow={`${plainAction(record.action)} · ${plainTreasuryStatus(record.status)}`}
      onClose={onClose}
    >
      {intent === null ? (
        <p className="text-sm">
          The details of this request were not recorded (it may predate request recording,
          or the details could not be read). Do not approve it until this is understood.
        </p>
      ) : (
        <LedgerDl rows={rows.map(([term, value]) => ({ term, value }))} />
      )}
    </Drawer>
  )
}
