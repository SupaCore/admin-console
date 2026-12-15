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
import { BreakdownDonut, ExportShareBar } from './waveC'
import {
  assetDecimals,
  createAsset,
  decideAssetApproval,
  fetchAssetApprovals,
  fetchAssets,
  fetchInstitutions,
  fetchLedgerAccounts,
  fileAssetResume,
  fileAssetSuspend,
  fileMint,
  fileRedeem,
  isApiError,
  newIdempotencyKey,
  type AssetApproval,
  type AssetRecord,
  type InstitutionSummary,
  type LedgerAccount,
} from '../api'
import {
  DENOMINATION_CURRENCIES,
  decimalsFor,
  formatMinorWithDecimals,
  minorToWireNumber,
  parseMajorToMinor,
} from '../lib/moneyInput'

/**
 * Assets (`/assets`) — Wave 1 operations.
 *
 * Directory by name, structured create form (issuer name picker,
 * denomination picker, major-unit supply cap), mint/redeem filing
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
  if (isApiError(error)) return error.message || fallback
  return fallback
}

export default function Assets() {
  const { toast, showPending, showSuccess, showError, dismiss } = usePendingToast()
  const [assets, setAssets] = useState<AssetRecord[]>([])
  const [assetApprovals, setAssetApprovals] = useState<AssetApproval[]>([])
  const [institutions, setInstitutions] = useState<InstitutionSummary[]>([])
  const [accounts, setAccounts] = useState<LedgerAccount[]>([])
  const [state, setState] = useState<DataState>({ status: 'loading' })
  const [loaded, setLoaded] = useState(false)
  const [loading, setLoading] = useState(true)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [fetchMs, setFetchMs] = useState<number | null>(null)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [busy, setBusy] = useState(false)
  const [selectedAsset, setSelectedAsset] = useState<AssetRecord | null>(null)
  const [openPanel, setOpenPanel] = useState<'create' | 'filing' | 'lifecycle' | null>(null)

  // Create form
  const [name, setName] = useState('')
  const [symbol, setSymbol] = useState('')
  const [assetClass, setAssetClass] = useState('STABLECOIN')
  const [jurisdiction, setJurisdiction] = useState('')
  const [issuerId, setIssuerId] = useState('')
  const [denomination, setDenomination] = useState<string>('USD')
  const [maxSupplyMajor, setMaxSupplyMajor] = useState('')

  // Mint/redeem filing
  const [filingKind, setFilingKind] = useState<'mint' | 'redeem'>('mint')
  const [filingAssetId, setFilingAssetId] = useState('')
  const [fromAccountId, setFromAccountId] = useState('')
  const [toAccountId, setToAccountId] = useState('')
  const [filingAmount, setFilingAmount] = useState('')

  // Suspend/resume filing
  const [lifecycleAssetId, setLifecycleAssetId] = useState('')
  const [lifecycleReason, setLifecycleReason] = useState('')

  const load = useCallback(() => {
    const started = Date.now()
    setLoading(true)
    Promise.allSettled([fetchAssets(), fetchInstitutions(), fetchLedgerAccounts({}), fetchAssetApprovals()]).then(
      ([assetsResult, institutionsResult, accountsResult, approvalsResult]) => {
        setLoading(false)
        if (assetsResult.status === 'rejected') {
          setState(stateForError(assetsResult.reason))
          return
        }
        setAssets(assetsResult.value)
        if (institutionsResult.status === 'fulfilled') setInstitutions(institutionsResult.value)
        if (accountsResult.status === 'fulfilled') setAccounts(accountsResult.value.items)
        if (approvalsResult.status === 'fulfilled') setAssetApprovals(approvalsResult.value)
        setLoaded(true)
        setLastUpdated(new Date())
        setFetchMs(Date.now() - started)
        setState(
          assetsResult.value.length === 0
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

  const institutionName = useCallback(
    (id: string | undefined) => {
      if (!id) return '—'
      const match = institutions.find((row) => (row.institutionId ?? row.id) === id)
      return match?.name ?? id
    },
    [institutions],
  )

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
        institutionName(asset.issuerId).toLowerCase().includes(needle)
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
    detail: `Issuer: ${institutionName(asset.issuerId)} · ${assetDecimals(asset)} decimals`,
  }))
  const accountOptions = accounts.map((account) => ({
    id: account.accountId,
    label: `${institutionName(account.institutionId)} · ${account.type} · ${account.currency}`,
    detail: account.accountId,
  }))

  const filingAsset = assets.find((asset) => asset.id === filingAssetId)
  const filingDecimals = filingAsset ? assetDecimals(filingAsset) : 2
  const createDecimals = decimalsFor(denomination)

  const submitCreate = () => {
    if (!name.trim() || !symbol.trim() || !issuerId) {
      showError('Name, code and issuer are required to create an asset.')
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
      currency: filingAsset.symbol.length === 3 ? filingAsset.symbol : denomination,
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

  return (
    <>
      <PageHeader
        title="Assets"
        actions={
          <RoleGate action="mutate">
            <span className="flex flex-wrap gap-2">
              <Button variant="secondary" size="sm" onPress={() => setOpenPanel('filing')}>Mint / redeem</Button>
              <Button variant="secondary" size="sm" onPress={() => setOpenPanel('lifecycle')}>Suspend / resume</Button>
              <Button variant="primary" size="sm" onPress={() => setOpenPanel('create')}>New asset</Button>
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
          <MetricCard label="Assets" value={assets.length} hint="Registered by name" />
          <MetricCard label="Registered" value={assets.filter((a) => (a.status ?? '').toUpperCase() === 'REGISTERED').length} />
          <MetricCard label="Suspended" value={assets.filter((a) => (a.status ?? '').toUpperCase() === 'SUSPENDED').length} />
          <MetricCard label="Waiting for a checker" value={assetApprovals.length} hint="Second approver decides" />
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
          <div className="mb-4 grid gap-4 lg:grid-cols-3">
            <BreakdownDonut title="Assets shown by status" rows={filtered} labelOf={(a) => (a.status ?? 'unknown').toLowerCase()} centreLabel="shown" />
            <BreakdownDonut title="Assets shown by issuer" rows={filtered} labelOf={(a) => institutionName(a.issuerId)} centreLabel="shown" />
            <BreakdownDonut title="Assets shown by denomination" rows={filtered} labelOf={(a) => `${assetDecimals(a)} decimals`} centreLabel="shown" />
          </div>
          <ExportShareBar
            filename="assets.csv"
            headers={['name','code','issuer','decimals','supply cap','status','reference']}
            rows={filtered.map((a) => [a.name, a.symbol, institutionName(a.issuerId), assetDecimals(a), formatMinorWithDecimals(a.maxSupply, a.symbol, assetDecimals(a)) ?? '', a.status ?? '', a.id])}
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
                  <th scope="col">Status</th>
                  <th scope="col">Detail</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((asset) => (
                    <tr key={asset.id}>
                      <td>{asset.name}</td>
                      <td>{asset.symbol}</td>
                      <td>{institutionName(asset.issuerId)}</td>
                      <td>{assetDecimals(asset)} decimals</td>
                      <td>
                        {formatMinorWithDecimals(
                          asset.maxSupply,
                          asset.symbol,
                          assetDecimals(asset),
                        ) ?? 'unavailable'}
                      </td>
                      <td>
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
            <TextField label="Asset name" value={name} onChange={setName} placeholder="e.g. Test Dollar" />
            <TextField
              label="Asset code"
              value={symbol}
              onChange={setSymbol}
              placeholder="e.g. TESTUSD"
              hint="Short code shown everywhere the asset appears."
            />
            <SelectField label="Asset type" value={assetClass} onChange={setAssetClass} options={ASSET_CLASSES} />
            <TextField
              label="Jurisdiction"
              value={jurisdiction}
              onChange={setJurisdiction}
              placeholder="e.g. NG"
            />
            <NamePicker label="Issuer institution" options={institutionOptions} value={issuerId} onChange={setIssuerId} />
            <SelectField
              label="Denomination currency"
              value={denomination}
              onChange={setDenomination}
              options={DENOMINATION_CURRENCIES.map((code) => ({
                value: code,
                label: `${code} — ${decimalsFor(code)} decimals`,
              }))}
            />
            <MoneyInput
              label="Authorised supply cap"
              value={maxSupplyMajor}
              onChange={setMaxSupplyMajor}
              currency={denomination}
            />
          </div>
          <div>
            <Button variant="primary" size="sm" isDisabled={busy} onPress={submitCreate}>
              Create asset
            </Button>
          </div>
        </div>
      </Modal>

      </RoleGate>
      <RoleGate action="mutate">
      <Modal open={openPanel === 'filing'} title="Mint / redeem filing" eyebrow="Assets" onClose={() => setOpenPanel(null)}>
<div className="flex flex-col gap-4">
          <p className="text-sm text-fg-muted">Staff cannot mint or redeem directly — the issuer executes in the Issuer Portal.</p>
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
            <NamePicker label="Asset" options={assetOptions} value={filingAssetId} onChange={setFilingAssetId} />
            <NamePicker label="From account" options={accountOptions} value={fromAccountId} onChange={setFromAccountId} />
            <NamePicker label="To account" options={accountOptions} value={toAccountId} onChange={setToAccountId} />
            <MoneyInput
              label="Amount"
              value={filingAmount}
              onChange={setFilingAmount}
              currency={filingAsset?.symbol ?? denomination}
              decimals={filingDecimals}
            />
          </div>
          <div>
            <Button variant="primary" size="sm" isDisabled={busy} onPress={submitFiling}>
              File {filingKind}
            </Button>
          </div>
        </div>
      </Modal>

      </RoleGate>
      <LedgerSection className="mt-4" title={<>Pending asset approvals</>}>
<div className="flex flex-col gap-3">
          {assetApprovals.length === 0 ? (
            <p className="text-sm text-fg-muted">Nothing is waiting for a second approver.</p>
          ) : (
            assetApprovals.map((approval) => {
              const asset = assets.find((row) => row.id === approval.resourceId)
              return (
                <div key={approval.id} className="flex flex-wrap items-center gap-3 text-sm">
                  <span className="text-fg">
                    {approval.action ?? 'change'} — {asset ? `${asset.name} (${asset.symbol})` : 'asset'}
                  </span>
                  {approval.status ? <StatusBadge status={approval.status} /> : null}
                  <span className="text-fg-muted">Filed by {approval.maker ?? 'unknown'}</span>
                  <RoleGate action="decideApproval">
                  <Button
                    variant="secondary"
                    size="sm"
                    isDisabled={busy}
                    onPress={() => {
                      setBusy(true)
                      showPending(`Approving ${approval.action ?? 'asset change'}…`)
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
                      showPending(`Rejecting ${approval.action ?? 'asset change'}…`)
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
              label="Asset to suspend or resume"
              options={assetOptions}
              value={lifecycleAssetId}
              onChange={setLifecycleAssetId}
            />
            <TextField
              label="Reason"
              value={lifecycleReason}
              onChange={setLifecycleReason}
              placeholder="Why is this changing? (audit trail)"
            />
          </div>
          <div className="flex gap-2">
            <Button variant="secondary" size="sm" isDisabled={busy} onPress={() => submitLifecycle('suspend')}>
              File suspend
            </Button>
            <Button variant="secondary" size="sm" isDisabled={busy} onPress={() => submitLifecycle('resume')}>
              File resume
            </Button>
          </div>
        </div>
      </Modal>
      </RoleGate>
      <Drawer
        open={selectedAsset !== null}
        title={selectedAsset ? `${selectedAsset.name} (${selectedAsset.symbol})` : 'Asset'}
        eyebrow="Asset detail"
        onClose={() => setSelectedAsset(null)}
      >
        {selectedAsset ? (
          <LedgerDl
            rows={[
              { term: 'Name', value: selectedAsset.name },
              { term: 'Code', value: <span className="font-mono">{selectedAsset.symbol}</span> },
              { term: 'Issuer', value: institutionName(selectedAsset.issuerId) },
              { term: 'Denomination', value: `${assetDecimals(selectedAsset)} decimals` },
              {
                term: 'Supply cap',
                value:
                  formatMinorWithDecimals(
                    selectedAsset.maxSupply,
                    selectedAsset.symbol,
                    assetDecimals(selectedAsset),
                  ) ?? 'unavailable',
              },
              {
                term: 'Status',
                value: selectedAsset.status ? <StatusBadge status={selectedAsset.status} /> : '—',
              },
              { term: 'Reference', value: <span className="font-mono text-xs">{selectedAsset.id}</span> },
            ]}
          />
        ) : null}
      </Drawer>
    </>
  )
}
