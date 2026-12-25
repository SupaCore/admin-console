import { useCallback, useEffect, useMemo, useState } from 'react'
import { Button } from '@heroui/react'
import {
  DataStateView,
  PageHeader,
  SkeletonTable,
  StatusBadge,
  stateForError,
  type DataState,
  Drawer,
  FilterBar,
  LedgerDl,
  LedgerSection,
  LedgerTable,
  MetricCard,
  MetricsRow,
  Modal,
} from '../components/ui'
import { RoleGate } from '../auth/session-context'
import { MoneyInput, NamePicker, PendingToast, SelectField, TextField, usePendingToast } from '../components/forms'
import RefreshBar from '../components/RefreshBar'
import { ExportShareBar } from './waveC'
import {
  assetDecimals,
  createAsset,
  approvalDenomination,
  decideAssetApproval,
  fetchAssetApprovals,
  fetchAssetsPage,
  fetchInstitutions,
  fetchCorridors,
  fetchLedgerAccounts,
  fetchReserveRatio,
  fileAssetDenominationUpdate,
  fileAssetResume,
  fileAssetSuspend,
  fileMint,
  fileRedeem,
  humanErrorMessage,
  isApiError,
  isValidDenomination,
  newIdempotencyKey,
  type AssetApproval,
  type AssetRecord,
  type ListSummary,
  type InstitutionSummary,
  type Corridor,
  type LedgerAccount,
  type ReserveRatio,
} from '../api'
import {
  DENOMINATION_CURRENCIES,
  decimalsFor,
  formatMinorWithDecimals,
  minorToWireNumber,
  parseMajorToMinor,
} from '../lib/moneyInput'
import { groupCount, scopedCount, summaryCount } from '../lib/summaryCounts'

/**
 * Assets (`/assets`) — Wave 1 operations.
 *
 * Directory by name, structured create form (issuer name picker,
 * denomination picker, major-unit supply cap), denomination edit on
 * an existing asset from its detail (maker files, checker decides in
 * Pending asset approvals — no duplicate asset is created), mint/redeem filing
 * (asset/account name pickers, major-unit amount converted by the
 * asset's own denomination), and suspend/resume filing.
 *
 * Honest boundaries, stated on the page:
 * - Suspend/resume files a pending approval — nothing changes until a
 *   second approver decides (CR-02).
 * - Staff cannot mint/redeem directly (B2): the filing is rejected for
 *   staff sessions and the issuer executes in the Issuer Portal. The
 *   form never claims a mint happened when the backend refused it.
 * Every submit shows a pending toast immediately, then the outcome.
 */

const ASSET_CLASSES = [
  { value: 'STABLECOIN', label: 'Stablecoin' },
  { value: 'FIAT', label: 'Fiat currency' },
  { value: 'EQUITY', label: 'Equity / security' },
  { value: 'COMMODITY', label: 'Commodity' },
  { value: 'OTHER', label: 'Other' },
]

function errorMessage(error: unknown, fallback: string): string {
  return humanErrorMessage(error, fallback)
}

export default function Assets() {
  const { toast, showPending, showSuccess, showError, dismiss } = usePendingToast()
  const [assets, setAssets] = useState<AssetRecord[]>([])
  const [assetsSummary, setAssetsSummary] = useState<ListSummary | undefined>(undefined)
  const [assetApprovals, setAssetApprovals] = useState<AssetApproval[]>([])
  const [approvalsError, setApprovalsError] = useState<string | null>(null)
  const [institutions, setInstitutions] = useState<InstitutionSummary[]>([])
  const [accounts, setAccounts] = useState<LedgerAccount[]>([])
  const [corridors, setCorridors] = useState<Corridor[]>([])
  const [ratios, setRatios] = useState<Record<string, ReserveRatio | null>>({})
  const [filingReason, setFilingReason] = useState('')
  const [state, setState] = useState<DataState>({ status: 'loading' })
  const [loaded, setLoaded] = useState(false)
  const [loading, setLoading] = useState(true)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [fetchMs, setFetchMs] = useState<number | null>(null)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [busy, setBusy] = useState(false)
  const [selectedAsset, setSelectedAsset] = useState<AssetRecord | null>(null)
  const [openPanel, setOpenPanel] = useState<'create' | 'filing' | 'lifecycle' | 'denomination' | null>(null)

  // Create form
  const [name, setName] = useState('')
  const [symbol, setSymbol] = useState('')
  const [assetClass, setAssetClass] = useState('')
  const [jurisdiction, setJurisdiction] = useState('')
  const [issuerId, setIssuerId] = useState('')
  const [denomination, setDenomination] = useState<string>('')
  const [maxSupplyMajor, setMaxSupplyMajor] = useState('')

  // Mint/redeem filing
  const [filingKind, setFilingKind] = useState<'mint' | 'redeem'>('mint')
  const [filingAssetId, setFilingAssetId] = useState('')
  const [fromAccountId, setFromAccountId] = useState('')
  const [toAccountId, setToAccountId] = useState('')
  const [filingAmount, setFilingAmount] = useState('')

  // Denomination edit on an existing asset (maker-checker filing)
  const [editDenomination, setEditDenomination] = useState<string>('')

  // Suspend/resume filing
  const [lifecycleAssetId, setLifecycleAssetId] = useState('')
  const [lifecycleReason, setLifecycleReason] = useState('')

  const load = useCallback(() => {
    const started = Date.now()
    setLoading(true)
    Promise.allSettled([fetchAssetsPage(), fetchInstitutions(), fetchLedgerAccounts({}), fetchAssetApprovals(), fetchCorridors({}, { pageSize: 100 })]).then(
      ([assetsResult, institutionsResult, accountsResult, approvalsResult, corridorsResult]) => {
        setLoading(false)
        if (assetsResult.status === 'rejected') {
          setState(stateForError(assetsResult.reason))
          return
        }
        setAssets(assetsResult.value.items)
        setAssetsSummary(assetsResult.value.meta?.summary)
        if (institutionsResult.status === 'fulfilled') setInstitutions(institutionsResult.value)
        if (accountsResult.status === 'fulfilled') setAccounts(accountsResult.value.items)
        if (approvalsResult.status === 'fulfilled') {
          setAssetApprovals(approvalsResult.value)
          setApprovalsError(null)
        } else {
          // Never show a failed approvals fetch as zero / nothing waiting:
          // a checker must see the queue is unavailable, not empty.
          setApprovalsError(errorMessage(approvalsResult.reason, 'Pending approvals could not be loaded.'))
        }
        if (corridorsResult.status === 'fulfilled') setCorridors(corridorsResult.value.items)
        assetsResult.value.items.forEach((a) => { fetchReserveRatio(a.symbol).then((r) => setRatios((prev) => ({ ...prev, [a.symbol]: r }))).catch(() => setRatios((prev) => ({ ...prev, [a.symbol]: null }))) })
        setLoaded(true)
        setLastUpdated(new Date())
        setFetchMs(Date.now() - started)
        setState(
          assetsResult.value.items.length === 0
            ? {
                status: 'empty',
                title: 'No assets yet',
                description: 'No assets are registered. Create the first asset below.',
              }
            : { status: 'loading' },
        )
      },
    )
  }, [])

  useEffect(() => {
    load()
  }, [load])

  // Denomination live state: the detail drawer must never show a stale
  // snapshot after a reload (e.g. a checker just approved a change).
  useEffect(() => {
    setSelectedAsset((current) =>
      current ? (assets.find((row) => row.id === current.id) ?? current) : current,
    )
  }, [assets])

  const institutionName = useCallback(
    (id: string | undefined) => {
      if (!id) return '—'
      const match = institutions.find((row) => (row.institutionId ?? row.id) === id)
      if (id.toLowerCase() === 'system') return 'SupaCore (system)'
      return match?.name ?? 'Issuer not reported'
    },
    [institutions],
  )

  const issuerLabel = (asset: AssetRecord) => asset.issuerShortName?.trim() || asset.issuerName?.trim() || institutionName(asset.issuerId)
  const capLabel = (a: AssetRecord) => !a.maxSupply ? 'Unlimited (no cap recorded)' : (formatMinorWithDecimals(a.maxSupply, a.symbol, assetDecimals(a)) ?? 'unavailable')
  const supplyLabel = (v: number | null | undefined, a: AssetRecord) => v === null || v === undefined ? 'Not reported' : (formatMinorWithDecimals(v, a.symbol, assetDecimals(a)) ?? 'unavailable')
  // Backing is derived from the amounts/ratio themselves, never from
  // the backend `sufficient` flag alone: a 0 ratio beside
  // sufficient=true (TESTUSD) must not read as backed.
  const backingLabel = (a: AssetRecord) => {
    const r = ratios[a.symbol]
    if (r === undefined) return 'Loading…'
    if (!r || (r.ratio === null || r.ratio === undefined) && r.reserveMinor == null && r.liabilityMinor == null) return 'No attestation'
    if (r.liabilityMinor === 0) return 'Nothing issued yet'
    const effective = r.reserveMinor != null && r.liabilityMinor != null && r.liabilityMinor > 0
      ? r.reserveMinor / r.liabilityMinor
      : r.ratio === null || r.ratio === undefined ? null : Number(r.ratio)
    if (effective === null || Number.isNaN(effective)) return 'No attestation'
    const word = effective >= 1 ? 'fully backed' : effective > 0 ? 'partly backed' : 'not backed'
    return `${effective.toFixed(4)}× · ${word}`
  }
  const corridorCount = (a: AssetRecord) => corridors.filter((c) => [c.baseAsset, c.quoteAsset, c.settlementAsset, ...(c.supportedAssets ?? []), ...(c.supportedCurrencies ?? [])].some((x) => x?.toUpperCase() === a.symbol.toUpperCase())).length
  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase()
    return assets.filter((asset) => {
      if (statusFilter !== 'all' && (asset.status ?? '').toUpperCase() !== statusFilter) {
        return false
      }
      if (!needle) return true
      return (
        asset.name.toLowerCase().includes(needle) ||
        asset.symbol.toLowerCase().includes(needle) ||
        issuerLabel(asset).toLowerCase().includes(needle)
      )
    })
  }, [assets, search, statusFilter, institutionName])

  const institutionOptions = institutions.map((row) => ({
    id: row.institutionId ?? row.id,
    label: row.name ?? row.id,
    detail: row.status ? `Status: ${row.status}` : undefined,
  }))
  const assetOptions = assets.map((asset) => ({
    id: asset.id,
    label: `${asset.name} (${asset.symbol})`,
    detail: `Issuer: ${issuerLabel(asset)} · ${assetDecimals(asset)} decimals`,
  }))
  const accountOptions = accounts.map((account) => ({
    id: account.accountId,
    label: `${institutionName(account.institutionId)} · ${account.type} · ${account.currency} · …${account.accountId.slice(-6)}`,
    detail: account.accountId,
  }))

  const filingAsset = assets.find((asset) => asset.id === filingAssetId)
  const filingDecimals = filingAsset ? assetDecimals(filingAsset) : 2
  const createDecimals = decimalsFor(denomination)

  const submitCreate = () => {
    if (!name.trim() || !symbol.trim() || !issuerId || !assetClass) {
      showError('Name, code, type and issuer are required to create an asset.')
      return
    }
    if (!isValidDenomination(denomination)) {
      showError('Choose a denomination currency (ISO 4217 code).')
      return
    }
    const cap = parseMajorToMinor(maxSupplyMajor, createDecimals)
    if (!cap.ok) {
      showError(`Supply cap: ${cap.error}`)
      return
    }
    const maxSupply = minorToWireNumber(cap.minor)
    if (maxSupply === null) {
      showError('Supply cap is too large to send exactly. Lower it and try again.')
      return
    }
    setBusy(true)
    showPending(`Creating asset ${symbol.trim().toUpperCase()}…`)
    createAsset(
      {
        name: name.trim(),
        symbol: symbol.trim().toUpperCase(),
        assetClass,
        jurisdiction: jurisdiction.trim().toUpperCase(),
        issuerId,
        denomination,
        maxSupply,
        decimals: createDecimals,
      },
      { idempotencyKey: newIdempotencyKey() },
    )
      .then((created) => {
        showSuccess(`Asset ${created.name} (${created.symbol}) created.`)
        setOpenPanel(null)
        setName('')
        setSymbol('')
        setMaxSupplyMajor('')
        load()
      })
      .catch((error: unknown) => {
        showError(errorMessage(error, 'Asset creation failed. Nothing was created.'))
      })
      .finally(() => setBusy(false))
  }

  const submitFiling = () => {
    if (!filingReason.trim()) { showError('Give a reason — it is recorded with the filing.'); return }
    if (!filingAsset || !fromAccountId || !toAccountId) {
      showError('Pick an asset and both accounts before filing.')
      return
    }
    if (fromAccountId === toAccountId) {
      showError('From and to accounts must be different.')
      return
    }
    const amount = parseMajorToMinor(filingAmount, filingDecimals)
    if (!amount.ok) {
      showError(amount.error)
      return
    }
    const amountMinor = minorToWireNumber(amount.minor)
    if (amountMinor === null) {
      showError('Amount is too large to send exactly. Lower it and try again.')
      return
    }
    const body = {
      issuerId: filingAsset.issuerId ?? '',
      assetId: filingAsset.id,
      amount: amountMinor,
      fromAccountId,
      toAccountId,
      currency: filingAsset.symbol,
      reason: filingReason.trim(),
    }
    setBusy(true)
    showPending(
      `Filing ${filingKind} of ${formatMinorWithDecimals(amount.minor, filingAsset.symbol, filingDecimals)}…`,
    )
    const file = filingKind === 'mint' ? fileMint : fileRedeem
    file(body, { idempotencyKey: newIdempotencyKey() })
      .then(() => {
        showSuccess(
          `${filingKind === 'mint' ? 'Mint' : 'Redeem'} filed for ${filingAsset.name}.`,
        )
        setFilingAmount('')
        load()
      })
      .catch((error: unknown) => {
        if (isApiError(error) && error.kind === 'forbidden') {
          showError(
            `Staff cannot ${filingKind} directly. The issuer must execute this in the Issuer Portal — nothing was ${filingKind === 'mint' ? 'minted' : 'redeemed'}.`,
          )
          return
        }
        showError(errorMessage(error, `The ${filingKind} filing failed. Nothing moved.`))
      })
      .finally(() => setBusy(false))
  }

  const submitLifecycle = (action: 'suspend' | 'resume') => {
    if (!lifecycleAssetId || !lifecycleReason.trim()) {
      showError('Pick an asset and give a reason — it is written to the audit trail.')
      return
    }
    const asset = assets.find((row) => row.id === lifecycleAssetId)
    setBusy(true)
    showPending(`Filing ${action} for ${asset?.name ?? 'asset'}…`)
    const file = action === 'suspend' ? fileAssetSuspend : fileAssetResume
    file(lifecycleAssetId, lifecycleReason.trim(), { idempotencyKey: newIdempotencyKey() })
      .then(() => {
        showSuccess(
          `${action === 'suspend' ? 'Suspend' : 'Resume'} filed for ${asset?.name ?? 'asset'}. A second approver must decide before anything changes.`,
        )
        setLifecycleReason('')
        load()
      })
      .catch((error: unknown) => {
        showError(errorMessage(error, `The ${action} filing failed. Nothing changed.`))
      })
      .finally(() => setBusy(false))
  }

  const pendingDenominationFor = (assetId: string) =>
    assetApprovals.find((a) => a.resourceId === assetId && a.kind === 'asset-update')

  const submitDenomination = () => {
    const asset = selectedAsset
    if (!asset) return
    if (!isValidDenomination(editDenomination)) {
      showError('Choose a denomination currency (ISO 4217 code).')
      return
    }
    if (asset.denomination === editDenomination) {
      showError(`${asset.name} is already denominated in ${editDenomination}.`)
      return
    }
    if (pendingDenominationFor(asset.id)) {
      showError('A denomination change for this asset is already waiting for a checker.')
      return
    }
    setBusy(true)
    showPending(`Filing denomination change for ${asset.name} to ${editDenomination}…`)
    fileAssetDenominationUpdate(asset.id, editDenomination, { idempotencyKey: newIdempotencyKey() })
      .then(() => {
        showSuccess(
          `Denomination change filed for ${asset.name} (${asset.symbol}) to ${editDenomination}. A second approver must decide before anything changes — no new asset was created.`,
        )
        setOpenPanel(null)
        setSelectedAsset(null)
        load()
      })
      .catch((error: unknown) => {
        showError(errorMessage(error, 'The denomination filing failed. Nothing changed.'))
      })
      .finally(() => setBusy(false))
  }

  return (
    <>
      <PageHeader
        title="Assets"
        actions={
          <RoleGate action="mutate" label="New asset / mint-redeem / suspend-resume">
            <span className="flex flex-wrap items-center gap-2">
              <Button variant="secondary" size="sm" isDisabled={!loaded} onPress={() => setOpenPanel('filing')}>Mint / redeem</Button>
              <Button variant="secondary" size="sm" isDisabled={!loaded} onPress={() => setOpenPanel('lifecycle')}>Suspend / resume</Button>
              <Button variant="primary" size="sm" isDisabled={!loaded} onPress={() => setOpenPanel('create')}>New asset</Button>
              {!loaded && !loading ? (
                <span className="text-sm text-fg-muted">Actions are disabled while the assets service is unavailable.</span>
              ) : null}
            </span>
          </RoleGate>
        }
      />
      <RefreshBar lastUpdated={lastUpdated} fetchMs={fetchMs} loading={loading} onRefresh={load} />
      <PendingToast toast={toast} onDismiss={dismiss} />

      {!loaded && loading ? <SkeletonTable cols={6} /> : null}
      {loaded && assets.length === 0 ? <DataStateView state={state} onRetry={load} /> : null}
      {!loaded && !loading ? <DataStateView state={state} onRetry={load} /> : null}

      {loaded ? (
        <MetricsRow>
          {(() => {
            const total = scopedCount(summaryCount(assetsSummary, 'total'), assets.length)
            const registered = scopedCount(
              groupCount(assetsSummary?.byStatus, 'registered'),
              assets.filter((a) => (a.status ?? '').toUpperCase() === 'REGISTERED').length,
            )
            const suspended = scopedCount(
              groupCount(assetsSummary?.byStatus, 'suspended'),
              assets.filter((a) => (a.status ?? '').toUpperCase() === 'SUSPENDED').length,
            )
            const hint = (s: typeof total) => (s.scope === 'full' ? 'All assets' : 'Returned page only')
            return (
              <>
                <MetricCard label="Assets" value={total.value} hint={hint(total)} />
                <MetricCard label="Registered" value={registered.value} hint={hint(registered)} />
                <MetricCard label="Suspended" value={suspended.value} hint={hint(suspended)} />
              </>
            )
          })()}
          <MetricCard label="Waiting for a checker" value={approvalsError ? 'Unavailable' : assetApprovals.length} hint={approvalsError ? 'Approvals could not be loaded' : 'Second approver decides'} />
        </MetricsRow>
      ) : null}
      {loaded && assets.length > 0 ? (
        <>
          <FilterBar>
            <TextField
              label="Search assets"
              value={search}
              onChange={setSearch}
              placeholder="Search by asset name, code or issuer"
            />
            <SelectField
              label="Status"
              value={statusFilter}
              onChange={setStatusFilter}
              options={[
                { value: 'all', label: 'All statuses' },
                { value: 'REGISTERED', label: 'Registered' },
                { value: 'SUSPENDED', label: 'Suspended' },
                { value: 'DEREGISTERED', label: 'Deregistered' },
              ]}
            />
          </FilterBar>
          <ExportShareBar
            filename="assets.csv"
            headers={['name','code','issuer','denomination','decimals','supply cap','status','reference']}
            rows={filtered.map((a) => [a.name, a.symbol, issuerLabel(a), a.denomination ?? 'Not recorded', assetDecimals(a), formatMinorWithDecimals(a.maxSupply, a.symbol, assetDecimals(a)) ?? '', a.status ?? '', a.id])}
          />
          <p className="mb-2 text-sm text-fg-muted">
            {filtered.length} of {assets.length} assets
          </p>
          <div >
            <LedgerTable label="Assets">
                <thead>
                  <tr>
                    <th scope="col">Asset</th>
                  <th scope="col">Code</th>
                  <th scope="col">Issuer</th>
                  <th scope="col">Denomination</th>
                  <th scope="col">Supply cap</th>
                  <th scope="col">Circulating</th>
                  <th scope="col">Minted</th>
                  <th scope="col">Redeemed</th>
                  <th scope="col">Reserve backing</th>
                  <th scope="col">Corridors</th>
                  <th scope="col">Status</th>
                  <th scope="col">Detail</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((asset) => (
                    <tr key={asset.id}>
                      <td>{asset.name}</td>
                      <td className="min-w-[7rem]">{asset.symbol}</td>
                      <td className="max-w-[12rem]"><span className="block truncate" title={issuerLabel(asset)}>{issuerLabel(asset)}</span></td>
                      <td>{asset.denomination ? `${asset.denomination.toUpperCase()} · ` : 'Not recorded · '}{assetDecimals(asset)} decimals{pendingDenominationFor(asset.id) ? <span className="block text-xs text-fg-muted">Change to {approvalDenomination(pendingDenominationFor(asset.id)!) ?? 'a new currency'} waiting for a checker</span> : null}</td>
                      <td>{capLabel(asset)}</td>
                      <td>{supplyLabel(asset.circulatingSupply ?? asset.totalSupply, asset)}</td>
                      <td>{supplyLabel(asset.mintedTotal, asset)}</td>
                      <td>{supplyLabel(asset.redeemedTotal, asset)}</td>
                      <td>{backingLabel(asset)}</td>
                      <td>{corridorCount(asset)}</td>
                      <td className="min-w-[8.5rem]">
                        {asset.status ? <StatusBadge status={asset.status} /> : '—'}
                      </td>
                      <td>
                        <Button variant="secondary" size="sm" onPress={() => setSelectedAsset(asset)}>
                          Details
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
            </LedgerTable>
          </div>
        </>
      ) : null}

      <RoleGate action="mutate">
      <Modal open={openPanel === 'create'} title="Create asset" eyebrow="Assets" onClose={() => setOpenPanel(null)}>
<div className="flex flex-col gap-4">
          <div className="grid gap-3 md:grid-cols-2">
            <TextField label="Asset name" required value={name} onChange={setName} placeholder="e.g. Test Dollar" />
            <TextField
              label="Asset code"
              required
              value={symbol}
              onChange={setSymbol}
              placeholder="e.g. TESTUSD"
              hint="Short code shown everywhere the asset appears."
            />
            <SelectField label="Asset type" required value={assetClass} onChange={setAssetClass} options={[{ value: '', label: 'Choose asset type…' }, ...ASSET_CLASSES]} />
            <TextField
              label="Jurisdiction"
              value={jurisdiction}
              onChange={setJurisdiction}
              placeholder="e.g. NG"
            />
            <NamePicker label="Issuer institution" required options={institutionOptions} value={issuerId} onChange={setIssuerId} />
            <SelectField
              label="Denomination currency"
              required
              value={denomination}
              onChange={setDenomination}
              options={[{ value: '', label: 'Choose denomination…' }, ...DENOMINATION_CURRENCIES.map((code) => ({
                value: code,
                label: `${code} — ${decimalsFor(code)} decimals`,
              }))]}
            />
            <MoneyInput
              label="Authorised supply cap"
              value={maxSupplyMajor}
              onChange={setMaxSupplyMajor}
              currency={denomination}
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" size="sm" isDisabled={busy || !name.trim() || !symbol.trim() || !assetClass || !issuerId || !denomination} onPress={submitCreate}>
              Create asset
            </Button>
            <Button variant="secondary" size="sm" isDisabled={busy} onPress={() => setOpenPanel(null)}>Cancel</Button>
          </div>
        </div>
      </Modal>

      </RoleGate>
      <RoleGate action="mutate">
      <Modal open={openPanel === 'filing'} title="Mint / redeem filing" eyebrow="Assets" onClose={() => setOpenPanel(null)}>
<div className="flex flex-col gap-4">
          <p className="text-sm text-fg-muted">Filing records the request for the issuer — it does not mint or redeem. Staff cannot execute directly; the issuer executes in the Issuer Portal.</p>
          <div className="grid gap-3 md:grid-cols-2">
            <SelectField
              label="Filing type"
              value={filingKind}
              onChange={(value) => setFilingKind(value as 'mint' | 'redeem')}
              options={[
                { value: 'mint', label: 'Mint' },
                { value: 'redeem', label: 'Redeem' },
              ]}
            />
            <NamePicker label="Asset" required options={assetOptions} value={filingAssetId} onChange={setFilingAssetId} />
            <NamePicker label="From account" required options={accountOptions} value={fromAccountId} onChange={setFromAccountId} />
            <NamePicker label="To account" required options={accountOptions} value={toAccountId} onChange={setToAccountId} />
            <MoneyInput
              label="Amount"
              value={filingAmount}
              onChange={setFilingAmount}
              currency={filingAsset?.symbol ?? '—'}
              decimals={filingDecimals}
            />
            <TextField label="Reason" required value={filingReason} onChange={setFilingReason} placeholder="Why is this being filed? (recorded)" />
          </div>
          <div>
            <Button variant="primary" size="sm" isDisabled={busy || !filingAsset || !fromAccountId || !toAccountId || fromAccountId === toAccountId || !filingAmount.trim() || !filingReason.trim()} onPress={submitFiling}>
              File {filingKind}
            </Button>
            <Button variant="secondary" size="sm" isDisabled={busy} onPress={() => setOpenPanel(null)}>Cancel</Button>
          </div>
        </div>
      </Modal>

      </RoleGate>
      <LedgerSection className="mt-4" title={<>Pending asset approvals</>}>
<div className="flex flex-col gap-3">
          {approvalsError ? (
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <p className="text-fg">Pending approvals unavailable — {approvalsError}</p>
              <Button variant="secondary" size="sm" onPress={load}>Retry</Button>
            </div>
          ) : assetApprovals.length === 0 ? (
            <p className="text-sm text-fg-muted">Nothing is waiting for a second approver.</p>
          ) : (
            assetApprovals.map((approval) => {
              const asset = assets.find((row) => row.id === approval.resourceId)
              const proposed = approval.kind === 'asset-update' ? approvalDenomination(approval) : null
              const label = proposed
                ? `Denomination change to ${proposed} — ${asset ? `${asset.name} (${asset.symbol})` : 'asset'} (currently ${asset?.denomination ?? 'not recorded'})`
                : `${approval.action ?? 'change'} — ${asset ? `${asset.name} (${asset.symbol})` : 'asset'}`
              return (
                <div key={approval.id} className="flex flex-wrap items-center gap-3 text-sm">
                  <span className="text-fg">{label}</span>
                  {approval.status ? <StatusBadge status={approval.status} /> : null}
                  <span className="text-fg-muted">Filed by {approval.maker ?? 'maker not reported'}</span>
                  <RoleGate action="decideApproval">
                  <Button
                    variant="secondary"
                    size="sm"
                    isDisabled={busy}
                    onPress={() => {
                      setBusy(true)
                      showPending(`Approving ${label}…`)
                      decideAssetApproval(approval.id, 'approve', { idempotencyKey: newIdempotencyKey() })
                        .then(() => { showSuccess('Asset change approved and applied.'); load() })
                        .catch((error: unknown) => showError(errorMessage(error, 'Approval failed. Nothing changed.')))
                        .finally(() => setBusy(false))
                    }}
                  >
                    Approve
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    isDisabled={busy}
                    onPress={() => {
                      setBusy(true)
                      showPending(`Rejecting ${label}…`)
                      decideAssetApproval(approval.id, 'reject', { idempotencyKey: newIdempotencyKey() })
                        .then(() => { showSuccess('Asset change rejected.'); load() })
                        .catch((error: unknown) => showError(errorMessage(error, 'Rejection failed. Nothing changed.')))
                        .finally(() => setBusy(false))
                    }}
                  >
                    Reject
                  </Button>
                  </RoleGate>
                </div>
              )
            })
          )}
        </div>
      </LedgerSection>

      <RoleGate action="mutate">
      <Modal open={openPanel === 'lifecycle'} title="Suspend / resume asset" eyebrow="Assets" onClose={() => setOpenPanel(null)}>
<div className="flex flex-col gap-4">
          <p className="text-sm text-fg-muted">A second approver must decide before the status changes.</p>
          <div className="grid gap-3 md:grid-cols-2">
            <NamePicker
              label="Asset to suspend or resume" required
              options={assetOptions}
              value={lifecycleAssetId}
              onChange={setLifecycleAssetId}
            />
            <TextField
              label="Reason"
              required
              value={lifecycleReason}
              onChange={setLifecycleReason}
              placeholder="Why is this changing? (audit trail)"
            />
          </div>
          {(() => { const a = assets.find((r) => r.id === lifecycleAssetId); return a ? <p className="text-sm text-fg-muted">{a.name} ({a.symbol}) is currently {a.status ?? 'status not reported'} — {(a.status ?? '').toUpperCase() === 'SUSPENDED' ? 'resume is the available filing; suspend is disabled.' : 'suspend is the available filing; resume is disabled until it is suspended.'}</p> : null })()}
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" isDisabled={busy || !lifecycleAssetId || !lifecycleReason.trim() || (assets.find((r) => r.id === lifecycleAssetId)?.status ?? '').toUpperCase() === 'SUSPENDED'} onPress={() => submitLifecycle('suspend')}>
              File suspend
            </Button>
            <Button variant="secondary" size="sm" isDisabled={busy || !lifecycleAssetId || !lifecycleReason.trim() || (assets.find((r) => r.id === lifecycleAssetId)?.status ?? '').toUpperCase() !== 'SUSPENDED'} onPress={() => submitLifecycle('resume')}>
              File resume
            </Button>
            <Button variant="secondary" size="sm" isDisabled={busy} onPress={() => setOpenPanel(null)}>Cancel</Button>
          </div>
        </div>
      </Modal>
      </RoleGate>
      <RoleGate action="mutate">
      <Modal open={openPanel === 'denomination' && selectedAsset !== null} title="Edit denomination" eyebrow="Assets" onClose={() => setOpenPanel(null)}>
        {selectedAsset ? (
        <div className="flex flex-col gap-4">
          <p className="text-sm text-fg-muted">
            {selectedAsset.name} ({selectedAsset.symbol}) is currently{' '}
            {selectedAsset.denomination ? `denominated in ${selectedAsset.denomination}` : 'without a recorded denomination'}.
            Filing sends this existing asset for a second approver to decide — nothing changes yet and no new asset is created.
          </p>
          <SelectField
            label="Denomination currency"
            required
            value={editDenomination}
            onChange={setEditDenomination}
            options={[{ value: '', label: 'Choose denomination…' }, ...DENOMINATION_CURRENCIES.map((code) => ({
              value: code,
              label: `${code} — ${decimalsFor(code)} decimals`,
            }))]}
          />
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" size="sm" isDisabled={busy || !editDenomination || editDenomination === selectedAsset.denomination || Boolean(pendingDenominationFor(selectedAsset.id))} onPress={submitDenomination}>
              File denomination change
            </Button>
            <Button variant="secondary" size="sm" isDisabled={busy} onPress={() => setOpenPanel(null)}>Cancel</Button>
            {!editDenomination ? <span className="self-center text-sm text-fg-muted">Choose the new denomination first.</span> : editDenomination === selectedAsset.denomination ? <span className="self-center text-sm text-fg-muted">Already denominated in {editDenomination}.</span> : null}
          </div>
        </div>
        ) : null}
      </Modal>
      </RoleGate>
      <Drawer
        open={selectedAsset !== null}
        title={selectedAsset ? `${selectedAsset.name} (${selectedAsset.symbol})` : 'Asset'}
        eyebrow="Asset detail"
        onClose={() => setSelectedAsset(null)}
      >
        {selectedAsset ? (
          <>
          <LedgerDl
            rows={[
              { term: 'Name', value: selectedAsset.name },
              { term: 'Code', value: <span className="font-mono">{selectedAsset.symbol}</span> },
              { term: 'Issuer', value: issuerLabel(selectedAsset) },
              {
                term: 'Denomination',
                value: selectedAsset.denomination
                  ? `${selectedAsset.denomination} · ${assetDecimals(selectedAsset)} decimals`
                  : `Not recorded · ${assetDecimals(selectedAsset)} decimals`,
              },
              { term: 'Supply cap', value: capLabel(selectedAsset) },
              { term: 'Circulating supply', value: supplyLabel(selectedAsset.circulatingSupply ?? selectedAsset.totalSupply, selectedAsset) },
              { term: 'Minted / redeemed', value: `${supplyLabel(selectedAsset.mintedTotal, selectedAsset)} / ${supplyLabel(selectedAsset.redeemedTotal, selectedAsset)}` },
              { term: 'Reserve backing', value: backingLabel(selectedAsset) },
              { term: 'Corridors using it', value: corridorCount(selectedAsset) },
              { term: 'Registered', value: selectedAsset.createdAt ?? 'Not recorded' },
              { term: 'Pending approvals', value: approvalsError ? 'Unavailable' : assetApprovals.filter((a) => a.resourceId === selectedAsset.id).length },
              {
                term: 'Status',
                value: selectedAsset.status ? <StatusBadge status={selectedAsset.status} /> : '—',
              },
              { term: 'Reference', value: <span className="font-mono text-xs">{selectedAsset.id}</span> },
            ]}
          />
            {pendingDenominationFor(selectedAsset.id) ? (
              <p className="mt-4 text-sm text-fg-muted">
                A denomination change to {approvalDenomination(pendingDenominationFor(selectedAsset.id)!) ?? 'a new currency'} is waiting for a checker in Pending asset approvals.
              </p>
            ) : null}
            <div className="mt-4 flex flex-wrap gap-2">
              <RoleGate action="mutate">
                <Button variant="secondary" size="sm" isDisabled={!loaded || Boolean(approvalsError) || Boolean(pendingDenominationFor(selectedAsset.id))} onPress={() => { setEditDenomination(selectedAsset.denomination ?? ''); setOpenPanel('denomination') }}>Edit denomination</Button>
              </RoleGate>
              <RoleGate action="mutate">
                <Button variant="secondary" size="sm" isDisabled={!loaded} onPress={() => { setFilingAssetId(selectedAsset.id); setSelectedAsset(null); setOpenPanel('filing') }}>File mint / redeem for {selectedAsset.symbol}</Button>
              </RoleGate>
              <RoleGate action="mutate">
                <Button variant="secondary" size="sm" isDisabled={!loaded} onPress={() => { setLifecycleAssetId(selectedAsset.id); setSelectedAsset(null); setOpenPanel('lifecycle') }}>{(selectedAsset.status ?? '').toUpperCase() === 'SUSPENDED' ? `Resume ${selectedAsset.symbol}` : `Suspend ${selectedAsset.symbol}`}</Button>
              </RoleGate>
              {pendingDenominationFor(selectedAsset.id) ? <span className="self-center text-sm text-fg-muted">Denomination edit disabled — a change is already waiting for a checker.</span> : approvalsError ? <span className="self-center text-sm text-fg-muted">Denomination edit disabled — pending approvals are unavailable, so a waiting change cannot be ruled out.</span> : null}
            </div>
          </>
        ) : null}
      </Drawer>
    </>
  )
}
