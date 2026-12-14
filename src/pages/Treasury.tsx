import { useCallback, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Alert, Button, Card, Input, Table } from '@heroui/react'
import {
  DataStateView,
  Money,
  PageHeader,
  SectionTabs,
  stateForError,
  type DataState,
} from '../components/ui'
import {
  fetchApprovals,
  fetchTreasury,
  fileTreasuryFund,
  fileTreasuryTransfer,
  newIdempotencyKey,
  treasuryIntentOf,
  treasuryPayloadOf,
  type ApprovalRecord,
  type TreasuryData,
  type TreasuryPosition,
} from '../api'
import { formatLagosTime, formatMinor } from '../lib/money'
import { RoleGate } from '../auth/session-context'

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
  amountMinor: string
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
  amountMinor: string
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
      text: 'Balance unavailable for this institution/asset/account in the treasury data returned — this filing is not balance-validated here; the backend checks at execution.',
      exceeds: false,
    }
  }
  const available = formatMinor(match.availableMinor, match.currency) ?? 'unavailable'
  if (amountMinor > match.availableMinor) {
    return {
      text: `Amount exceeds the available balance ${available} on account ${match.accountId ?? '—'}. Reduce the amount or fund the account first.`,
      exceeds: true,
    }
  }
  return {
    text: `Within the available balance ${available} on account ${match.accountId ?? '—'} (balance as returned by E45; rechecked by the backend at execution).`,
    exceeds: false,
  }
}

function parseAmount(raw: string): number | null {
  if (!/^\d+$/.test(raw.trim())) return null
  const value = Number(raw.trim())
  return Number.isSafeInteger(value) && value > 0 ? value : null
}

type TreasuryTab = 'balances' | 'actions' | 'filings'

export default function Treasury() {
  const [searchParams, setSearchParams] = useSearchParams()
  const scopeInstitutionId = searchParams.get('institutionId') ?? ''
  const [activeTab, setActiveTab] = useState<TreasuryTab>('balances')

  const [state, setState] = useState<DataState>({ status: 'loading' })
  const [data, setData] = useState<TreasuryData | null>(null)

  const load = useCallback(() => {
    setState({ status: 'loading' })
    fetchTreasury(scopeInstitutionId || undefined)
      .then((result) => {
        setData(result)
      })
      .catch((error: unknown) => {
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
        setApprovalsState(
          merged.length === 0
            ? {
                status: 'empty',
                title: 'No treasury filings',
                description:
                  'No treasury.fund or treasury.transfer approvals were returned. File a fund or transfer above — it appears here as PENDING until a second admin decides.',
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

  const allPositions = data?.positions ?? []
  const allMovements = data?.movements ?? []
  // Institution scope enforced in display: hide (and count) rows for any
  // other institution than the scoped one.
  const inScope = (institutionId?: string) =>
    scopeInstitutionId === '' || institutionId === scopeInstitutionId
  const positions = allPositions.filter((p) => inScope(p.institutionId))
  const movements = allMovements.filter((m) => inScope(m.institutionId))
  const hiddenRows =
    allPositions.length - positions.length + (allMovements.length - movements.length)
  const visibleApprovals = approvals.filter((record) => {
    if (scopeInstitutionId === '') return true
    return treasuryIntentOf(record)?.institutionId === scopeInstitutionId
  })
  const linkedMovements = movements.filter((m) => m.journalId).length
  const hasData = data !== null

  /* ------------------------------------------------------------ fund -- */
  const [fund, setFund] = useState<FundForm>({
    institutionId: scopeInstitutionId,
    amountMinor: '',
    currency: 'NGN',
    account: '',
    sourceAccount: '',
    jurisdiction: '',
    reason: '',
  })
  const [fundPreview, setFundPreview] = useState(false)
  const [fundState, setFundState] = useState<DataState | null>(null)
  const [fundFiled, setFundFiled] = useState<ApprovalRecord | null>(null)

  const validateFund = (): string | null => {
    if (!fund.institutionId.trim()) return 'Institution ID is required.'
    if (parseAmount(fund.amountMinor) === null)
      return 'Amount must be a positive whole number of minor units.'
    if (!fund.currency.trim()) return 'Currency / asset is required.'
    if (!fund.reason.trim()) return 'Purpose (reason) is required — it is persisted on the intent.'
    return null
  }

  const fundAmount = parseAmount(fund.amountMinor)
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
    const amount = parseAmount(fund.amountMinor)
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
    amountMinor: '',
    currency: 'NGN',
    ledgerJournalReference: '',
    jurisdiction: '',
    reason: '',
  })
  const [transferPreview, setTransferPreview] = useState(false)
  const [transferState, setTransferState] = useState<DataState | null>(null)
  const [transferFiled, setTransferFiled] = useState<ApprovalRecord | null>(null)

  const validateTransfer = (): string | null => {
    if (!transfer.institutionId.trim()) return 'Institution ID is required.'
    if (!transfer.fromAccount.trim() || !transfer.toAccount.trim())
      return 'From account and to account are required.'
    if (transfer.fromAccount.trim() === transfer.toAccount.trim())
      return 'From account and to account must differ — a transfer to itself moves nothing.'
    if (parseAmount(transfer.amountMinor) === null)
      return 'Amount must be a positive whole number of minor units.'
    if (!transfer.currency.trim()) return 'Currency / asset is required.'
    if (!transfer.reason.trim())
      return 'Purpose (reason) is required — it is persisted on the intent.'
    return null
  }

  const transferAmount = parseAmount(transfer.amountMinor)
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
    const amount = parseAmount(transfer.amountMinor)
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
        Threshold / escalation: evaluated by the backend against the institution&apos;s configured
        threshold policy at filing, and the snapshot is persisted on the intent. No threshold value
        is assumed in this UI. If no policy is configured, the intent records{' '}
        <span className="font-mono">policyConfigured: false</span> and dual control still applies —
        that is shown on the filed record below, not hidden.
      </p>
      <p className="text-sm">
        Idempotency: a fresh Idempotency-Key is generated when you file and is never reused for
        another filing, so two distinct movements never share a key.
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
            Filed — approval {record.approvalId} is {record.status}
          </Alert.Title>
          <Alert.Description>
            Nothing has moved yet. Maker {record.makerId}; a second, different admin decides in the{' '}
            <Link className="text-accent underline" to="/approvals">
              approvals queue
            </Link>
            .{' '}
            {intent
              ? intent.policyConfigured
                ? `Threshold policy was configured for this institution${intent.escalated ? ' and this filing is marked escalated' : ''} — see the intent detail in the filings table.`
                : 'No threshold policy was configured for this institution at filing (policyConfigured: false) — dual control still applies.'
              : 'The backend returned no persisted intent on this record — investigate before approval.'}
          </Alert.Description>
        </Alert.Content>
      </Alert>
    )
  }

  return (
    <>
      <PageHeader
        title="Treasury & liquidity"
        description="Prefunded balances and funding movements, each linked to a ledger journal. Fund and transfer file under dual control (E43/E44): preview the intent, file it, and a second, different admin approves before anything moves."
      />
      <Alert className="mb-4 max-w-3xl">
        <Alert.Indicator />
        <Alert.Content>
          <Alert.Title>Dual control — filing moves nothing</Alert.Title>
          <Alert.Description>
            Fund and transfer here are treasury movements, distinct from ledger corrections or
            adjustments (those live under{' '}
            <Link className="text-accent underline" to="/ledger/corrections">
              ledger corrections
            </Link>
            ). A filing persists the explicit intent (institution, operator, purpose, asset,
            amount, source, destination, policy snapshot) and waits for a checker. Audit history:{' '}
            <Link className="text-accent underline" to="/audit?action=treasury.fund">
              treasury.fund
            </Link>{' '}
            ·{' '}
            <Link className="text-accent underline" to="/audit?action=treasury.transfer">
              treasury.transfer
            </Link>
            .
          </Alert.Description>
        </Alert.Content>
      </Alert>

      <Card className="mb-4 border border-line bg-canvas-elevated">
        <Card.Content className="grid gap-3 md:grid-cols-2">
          <Field
            label="Institution scope (institutionId)"
            value={scopeInstitutionId}
            onChange={(value) => {
              const next = new URLSearchParams(searchParams)
              if (value) next.set('institutionId', value)
              else next.delete('institutionId')
              setSearchParams(next, { replace: true })
            }}
            placeholder="institution id — scopes balances, movements and filings"
          />
          <p className="self-end text-sm text-fg-muted">
            {scopeInstitutionId
              ? `Showing institution ${scopeInstitutionId} only.`
              : 'No institution scope set: the backend uses the institution on your session, or answers 400 naming the requirement — it never guesses one.'}
            {hiddenRows > 0
              ? ` ${hiddenRows} returned row(s) for another institution were hidden by the scope.`
              : ''}
          </p>
        </Card.Content>
      </Card>

      {state.status === 'loading' ? <DataStateView state={state} /> : null}
      {state.status !== 'loading' && !hasData ? (
        <DataStateView state={state} onRetry={load} />
      ) : null}

      {hasData ? (
        <>
          <SectionTabs
            tabs={[
              { id: 'balances', label: 'Balances' },
              { id: 'actions', label: 'Actions' },
              {
                id: 'filings',
                label: 'Filings',
                count: visibleApprovals.length > 0 ? visibleApprovals.length : undefined,
              },
            ]}
            activeId={activeTab}
            onChange={(id) => setActiveTab(id as TreasuryTab)}
          />

          {activeTab === 'balances' ? (
          <Card className="mb-4 border border-line bg-canvas-elevated">
            <Card.Header>
              <Card.Title>Prefunded balances</Card.Title>
            </Card.Header>
            <Card.Content>
              {positions.length === 0 ? (
                <p className="text-sm text-fg-muted">No prefunded positions returned.</p>
              ) : (
                <Table aria-label="Prefunded balances">
                  <Table.Content>
                    <Table.Header>
                      <Table.Column isRowHeader>Account</Table.Column>
                      <Table.Column>Institution</Table.Column>
                      <Table.Column>Currency</Table.Column>
                      <Table.Column>Available</Table.Column>
                      <Table.Column>Reserved</Table.Column>
                      <Table.Column>Credit line</Table.Column>
                    </Table.Header>
                    <Table.Body>
                      {positions.map((row, index) => (
                        <Table.Row key={row.accountId ?? `${row.currency}-${index}`}>
                          <Table.Cell>
                            <span className="font-mono">{row.accountId ?? '—'}</span>
                          </Table.Cell>
                          <Table.Cell>{row.institutionId ?? '—'}</Table.Cell>
                          <Table.Cell>{row.currency}</Table.Cell>
                          <Table.Cell>
                            {row.availableMinor === null || row.availableMinor === undefined ? (
                              <span className="text-fg-muted">unavailable</span>
                            ) : (
                              <Money amountMinor={row.availableMinor} currency={row.currency} />
                            )}
                          </Table.Cell>
                          <Table.Cell>
                            {row.reservedMinor === null || row.reservedMinor === undefined ? (
                              <span className="text-fg-muted">unavailable</span>
                            ) : (
                              <Money amountMinor={row.reservedMinor} currency={row.currency} />
                            )}
                          </Table.Cell>
                          <Table.Cell>
                            {row.creditLineMinor === null || row.creditLineMinor === undefined ? (
                              <span className="text-fg-muted">unavailable</span>
                            ) : (
                              <Money amountMinor={row.creditLineMinor} currency={row.currency} />
                            )}
                          </Table.Cell>
                        </Table.Row>
                      ))}
                    </Table.Body>
                  </Table.Content>
                </Table>
              )}
            </Card.Content>
          </Card>
          ) : null}

          {activeTab === 'actions' ? (
          <>
          <RoleGate action="mutate">
          <Card className="mb-4 border border-line bg-canvas-elevated">
            <Card.Header>
              <Card.Title>Fund treasury account (E43)</Card.Title>
            </Card.Header>
            <Card.Content className="flex flex-col gap-3">
              <div className="grid gap-3 md:grid-cols-2">
                <Field label="Fund institution ID" value={fund.institutionId} onChange={(v) => setFund({ ...fund, institutionId: v })} placeholder="institution id" />
                <Field label="Fund amount (minor units)" value={fund.amountMinor} onChange={(v) => setFund({ ...fund, amountMinor: v })} placeholder="e.g. 125000 (= NGN 1,250.00)" />
                <Field label="Fund currency / asset" value={fund.currency} onChange={(v) => setFund({ ...fund, currency: v })} />
                <Field label="Fund destination account (optional)" value={fund.account} onChange={(v) => setFund({ ...fund, account: v })} placeholder="account to fund" />
                <Field label="Fund source account (optional)" value={fund.sourceAccount} onChange={(v) => setFund({ ...fund, sourceAccount: v })} placeholder="source account" />
                <Field label="Fund jurisdiction (optional)" value={fund.jurisdiction} onChange={(v) => setFund({ ...fund, jurisdiction: v })} placeholder="e.g. NG" />
                <Field label="Fund purpose (reason)" value={fund.reason} onChange={(v) => setFund({ ...fund, reason: v })} placeholder="Why is this funding needed?" />
              </div>
              {fundPreview && fundAmount !== null ? (
                <div className="flex flex-col gap-2">
                  <p className="text-sm">
                    Preview — intent to be persisted: <span className="font-mono">treasury.fund</span>{' '}
                    for institution <span className="font-mono">{fund.institutionId.trim()}</span>,{' '}
                    <Money amountMinor={fundAmount} currency={fund.currency.trim() || 'NGN'} /> (
                    {fundAmount} minor units), source{' '}
                    <span className="font-mono">{fund.sourceAccount.trim() || 'not supplied'}</span>{' '}
                    → destination{' '}
                    <span className="font-mono">{fund.account.trim() || 'not supplied'}</span>,
                    jurisdiction {fund.jurisdiction.trim() || 'not supplied'}, purpose “
                    {fund.reason.trim()}”, operator recorded by the backend as the maker, status{' '}
                    <span className="font-mono">PENDING_APPROVAL</span>.
                  </p>
                  {fundBalance ? <p className="text-sm">{fundBalance.text}</p> : null}
                  {previewNotes}
                  <div className="flex gap-2">
                    <Button variant="primary" size="sm" onPress={submitFund}>
                      File fund for approval
                    </Button>
                    <Button variant="secondary" size="sm" onPress={() => setFundPreview(false)}>
                      Back
                    </Button>
                  </div>
                </div>
              ) : (
                <div>
                  <Button variant="primary" size="sm" onPress={previewFund}>
                    Preview fund filing
                  </Button>
                </div>
              )}
              {fundState ? <DataStateView state={fundState} /> : null}
              {fundFiled ? filedSummary(fundFiled) : null}
            </Card.Content>
          </Card>
          </RoleGate>

          <RoleGate action="mutate">
          <Card className="mb-4 border border-line bg-canvas-elevated">
            <Card.Header>
              <Card.Title>Transfer between treasury accounts (E44)</Card.Title>
            </Card.Header>
            <Card.Content className="flex flex-col gap-3">
              <div className="grid gap-3 md:grid-cols-2">
                <Field label="Transfer institution ID" value={transfer.institutionId} onChange={(v) => setTransfer({ ...transfer, institutionId: v })} placeholder="institution id" />
                <Field label="Transfer amount (minor units)" value={transfer.amountMinor} onChange={(v) => setTransfer({ ...transfer, amountMinor: v })} placeholder="e.g. 125000 (= NGN 1,250.00)" />
                <Field label="Transfer currency / asset" value={transfer.currency} onChange={(v) => setTransfer({ ...transfer, currency: v })} />
                <Field label="Transfer from account" value={transfer.fromAccount} onChange={(v) => setTransfer({ ...transfer, fromAccount: v })} placeholder="source account" />
                <Field label="Transfer to account" value={transfer.toAccount} onChange={(v) => setTransfer({ ...transfer, toAccount: v })} placeholder="destination account" />
                <Field label="Transfer jurisdiction (optional)" value={transfer.jurisdiction} onChange={(v) => setTransfer({ ...transfer, jurisdiction: v })} placeholder="e.g. NG" />
                <Field label="Transfer ledger journal reference (optional)" value={transfer.ledgerJournalReference} onChange={(v) => setTransfer({ ...transfer, ledgerJournalReference: v })} placeholder="journal reference" />
                <Field label="Transfer purpose (reason)" value={transfer.reason} onChange={(v) => setTransfer({ ...transfer, reason: v })} placeholder="Why is this transfer needed?" />
              </div>
              {transferPreview && transferAmount !== null ? (
                <div className="flex flex-col gap-2">
                  <p className="text-sm">
                    Preview — intent to be persisted:{' '}
                    <span className="font-mono">treasury.transfer</span> for institution{' '}
                    <span className="font-mono">{transfer.institutionId.trim()}</span>,{' '}
                    <Money amountMinor={transferAmount} currency={transfer.currency.trim() || 'NGN'} />{' '}
                    ({transferAmount} minor units), source{' '}
                    <span className="font-mono">{transfer.fromAccount.trim()}</span> → destination{' '}
                    <span className="font-mono">{transfer.toAccount.trim()}</span>, jurisdiction{' '}
                    {transfer.jurisdiction.trim() || 'not supplied'}, purpose “
                    {transfer.reason.trim()}”, operator recorded by the backend as the maker, status{' '}
                    <span className="font-mono">PENDING_APPROVAL</span>.
                  </p>
                  {transferBalance ? <p className="text-sm">{transferBalance.text}</p> : null}
                  {previewNotes}
                  <div className="flex gap-2">
                    <Button variant="primary" size="sm" onPress={submitTransfer}>
                      File transfer for approval
                    </Button>
                    <Button variant="secondary" size="sm" onPress={() => setTransferPreview(false)}>
                      Back
                    </Button>
                  </div>
                </div>
              ) : (
                <div>
                  <Button variant="primary" size="sm" onPress={previewTransfer}>
                    Preview transfer filing
                  </Button>
                </div>
              )}
              {transferState ? <DataStateView state={transferState} /> : null}
              {transferFiled ? filedSummary(transferFiled) : null}
            </Card.Content>
          </Card>
          </RoleGate>
          </>
          ) : null}

          {activeTab === 'filings' ? (
          <Card className="mb-4 border border-line bg-canvas-elevated">
            <Card.Header>
              <Card.Title>Treasury filings — maker-checker status</Card.Title>
            </Card.Header>
            <Card.Content>
              {approvalsState.status !== 'loading' && visibleApprovals.length === 0 ? (
                <DataStateView state={approvalsState} onRetry={loadApprovals} />
              ) : visibleApprovals.length === 0 ? (
                <p className="text-sm text-fg-muted">Loading treasury filings…</p>
              ) : (
                <Table aria-label="Treasury filings">
                  <Table.Content>
                    <Table.Header>
                      <Table.Column isRowHeader>Approval</Table.Column>
                      <Table.Column>Action</Table.Column>
                      <Table.Column>Institution</Table.Column>
                      <Table.Column>Amount</Table.Column>
                      <Table.Column>Maker → checker</Table.Column>
                      <Table.Column>Threshold policy</Table.Column>
                      <Table.Column>Status</Table.Column>
                      <Table.Column>Intent</Table.Column>
                    </Table.Header>
                    <Table.Body>
                      {visibleApprovals.map((row) => {
                        const intent = treasuryIntentOf(row)
                        return (
                          <Table.Row key={row.approvalId}>
                            <Table.Cell>
                              <span className="font-mono">{row.approvalId}</span>
                            </Table.Cell>
                            <Table.Cell>
                              <span className="font-mono">{row.action}</span>
                            </Table.Cell>
                            <Table.Cell>{intent?.institutionId ?? 'unavailable'}</Table.Cell>
                            <Table.Cell>
                              {intent ? (
                                <Money amountMinor={intent.amountMinor} currency={intent.asset || 'NGN'} />
                              ) : (
                                <span className="text-fg-muted">unavailable</span>
                              )}
                            </Table.Cell>
                            <Table.Cell>
                              {row.makerId} →{' '}
                              {(row.decisions ?? []).length === 0
                                ? 'awaiting checker'
                                : (row.decisions ?? []).map((d) => `${d.by} (${d.role})`).join(', ')}{' '}
                              ({(row.decisions ?? []).length} / {row.requiredSignoffs ?? 0} sign-offs)
                            </Table.Cell>
                            <Table.Cell>
                              {intent === null
                                ? 'no persisted intent — investigate'
                                : intent.policyConfigured
                                  ? intent.escalated
                                    ? 'policy configured — escalated'
                                    : 'policy configured'
                                  : 'no policy configured (policyConfigured: false)'}
                            </Table.Cell>
                            <Table.Cell>
                              {row.status}
                              {row.executeError ? ` — effect error: ${row.executeError}` : ''}
                            </Table.Cell>
                            <Table.Cell>
                              <Button variant="secondary" size="sm" onPress={() => setSelected(row)}>
                                View intent
                              </Button>
                            </Table.Cell>
                          </Table.Row>
                        )
                      })}
                    </Table.Body>
                  </Table.Content>
                </Table>
              )}
              {selected ? <IntentDetail record={selected} onClose={() => setSelected(null)} /> : null}
              <p className="mt-4 text-sm text-fg-muted">
                The checker decides in the{' '}
                <Link className="text-accent underline" to="/approvals">
                  approvals queue
                </Link>{' '}
                — the maker cannot approve their own filing (403). An effect failure leaves the
                approval APPROVED with the error recorded, never EXECUTED.
              </p>
            </Card.Content>
          </Card>
          ) : null}

          {activeTab === 'balances' ? (
          <>
          <Card className="mb-4 border border-line bg-canvas-elevated">
            <Card.Header>
              <Card.Title>Funding movements</Card.Title>
            </Card.Header>
            <Card.Content>
              {movements.length === 0 ? (
                <p className="text-sm text-fg-muted">No funding movements returned.</p>
              ) : (
                <Table aria-label="Funding movements">
                  <Table.Content>
                    <Table.Header>
                      <Table.Column isRowHeader>Movement</Table.Column>
                      <Table.Column>Type</Table.Column>
                      <Table.Column>Amount</Table.Column>
                      <Table.Column>Ledger journal</Table.Column>
                      <Table.Column>Status</Table.Column>
                      <Table.Column>When</Table.Column>
                    </Table.Header>
                    <Table.Body>
                      {movements.map((row) => (
                        <Table.Row key={row.movementId}>
                          <Table.Cell>
                            <span className="font-mono">{row.movementId}</span>
                          </Table.Cell>
                          <Table.Cell>{row.type ?? '—'}</Table.Cell>
                          <Table.Cell>
                            {row.amountMinor === null || row.amountMinor === undefined ? (
                              <span className="text-fg-muted">unavailable</span>
                            ) : (
                              <Money amountMinor={row.amountMinor} currency={row.currency ?? 'NGN'} />
                            )}
                          </Table.Cell>
                          <Table.Cell>
                            {row.journalId ? (
                              <Link className="font-mono text-accent underline" to={`/ledger/journals/${encodeURIComponent(row.journalId)}`}>
                                {row.journalId}
                              </Link>
                            ) : (
                              <span className="text-fg">unlinked — investigate</span>
                            )}
                          </Table.Cell>
                          <Table.Cell>{row.status ?? '—'}</Table.Cell>
                          <Table.Cell>{formatLagosTime(row.createdAt) ?? '—'}</Table.Cell>
                        </Table.Row>
                      ))}
                    </Table.Body>
                  </Table.Content>
                </Table>
              )}
              <p className="mt-4 text-sm text-fg-muted">
                A movement with no journal link is flagged “unlinked — investigate” and is never
                shown as funded: prefunding that never moved in the ledger is a discrepancy, not a
                balance.
              </p>
            </Card.Content>
          </Card>

          <Card className="mb-4 border border-line bg-canvas-elevated">
            <Card.Header>
              <Card.Title>Reconciliation visibility</Card.Title>
            </Card.Header>
            <Card.Content>
              <p className="text-sm">
                Of the {movements.length} movement(s) returned above, {linkedMovements} link to a
                ledger journal and {movements.length - linkedMovements} are unlinked. Unlinked
                movements need investigation before they can be treated as funded.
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
            </Card.Content>
          </Card>

          <Card className="mb-4 border border-line bg-canvas-elevated">
            <Card.Header>
              <Card.Title>Exposure</Card.Title>
            </Card.Header>
            <Card.Content>
              {data.exposure && Object.keys(data.exposure).length > 0 ? (
                <Table aria-label="Treasury exposure">
                  <Table.Content>
                    <Table.Header>
                      <Table.Column isRowHeader>Field</Table.Column>
                      <Table.Column>Value</Table.Column>
                    </Table.Header>
                    <Table.Body>
                      {Object.entries(data.exposure).map(([key, value]) => (
                        <Table.Row key={key}>
                          <Table.Cell>{key}</Table.Cell>
                          <Table.Cell>
                            <span className="font-mono text-xs">{String(value ?? '—')}</span>
                          </Table.Cell>
                        </Table.Row>
                      ))}
                    </Table.Body>
                  </Table.Content>
                </Table>
              ) : (
                <p className="text-sm text-fg-muted">Exposure unavailable.</p>
              )}
            </Card.Content>
          </Card>
          </>
          ) : null}
        </>
      ) : null}
    </>
  )
}

/** Persisted intent + policy snapshot for one treasury filing, exactly as
 * the backend recorded it. Missing fields render unavailable. */
function IntentDetail({ record, onClose }: { record: ApprovalRecord; onClose: () => void }) {
  const intent = treasuryIntentOf(record)
  const payload = treasuryPayloadOf(record)
  const policy = intent?.policy ?? null
  const money = (minor: number | undefined) =>
    minor === undefined || minor === 0
      ? 'not set'
      : (formatMinor(minor, intent?.asset || 'NGN') ?? 'unavailable')
  const rows: Array<[string, string]> =
    intent === null
      ? []
      : [
          ['Institution', intent.institutionId],
          ['Operator (maker)', intent.operatorId],
          ['Action', intent.action],
          ['Purpose', intent.purpose],
          [
            'Amount',
            `${formatMinor(intent.amountMinor, intent.asset || 'NGN') ?? 'unavailable'} (${intent.amountMinor} minor units, asset ${intent.asset || 'unavailable'})`,
          ],
          ['Source', intent.source || 'not supplied'],
          ['Destination', intent.destination || 'not supplied'],
          ['Jurisdiction', intent.jurisdiction || 'not supplied'],
          ['Approvals required', intent.approvalsRequired],
          ['Intent status at filing', intent.status],
          ['Filed at', formatLagosTime(intent.filedAt) ?? 'unavailable'],
          [
            'Threshold policy',
            intent.policyConfigured
              ? `configured${intent.escalated ? ' — this filing is marked escalated' : ''}`
              : 'no threshold policy configured at filing (policyConfigured: false); dual control still applied',
          ],
          ...(policy
            ? ([
                ['Per-transaction cap', money(policy.perTransactionMinor)],
                [
                  'Aggregate cap',
                  policy.aggregatePeriodMinor
                    ? `${money(policy.aggregatePeriodMinor)} per ${policy.aggregatePeriodHours ?? '—'}h`
                    : 'not set',
                ],
                ['Escalation at or above', money(policy.escalationMinor)],
                ['Policy assets', policy.assets?.join(', ') || 'not scoped'],
                ['Policy jurisdictions', policy.jurisdictions?.join(', ') || 'not scoped'],
              ] as Array<[string, string]>)
            : []),
          ['Idempotency key (filed)', payload?.idempotencyKey ?? record.targetId ?? 'unavailable'],
          ['Expires', formatLagosTime(record.expiresAt) ?? 'unavailable'],
        ]
  return (
    <div className="mt-4 flex flex-col gap-2">
      <p className="text-sm font-medium">
        Intent for approval {record.approvalId} ({record.action}, {record.status})
      </p>
      {intent === null ? (
        <p className="text-sm">
          No persisted intent on this record (filed before D-57, or the payload is unavailable).
          The backend refuses to execute a treasury movement without a matching intent — do not
          approve until this is understood.
        </p>
      ) : (
        <Table aria-label="Treasury intent detail">
          <Table.Content>
            <Table.Header>
              <Table.Column isRowHeader>Field</Table.Column>
              <Table.Column>Value</Table.Column>
            </Table.Header>
            <Table.Body>
              {rows.map(([field, value]) => (
                <Table.Row key={field}>
                  <Table.Cell>{field}</Table.Cell>
                  <Table.Cell>{value}</Table.Cell>
                </Table.Row>
              ))}
            </Table.Body>
          </Table.Content>
        </Table>
      )}
      <div>
        <Button variant="secondary" size="sm" onPress={onClose}>
          Close intent
        </Button>
      </div>
    </div>
  )
}
