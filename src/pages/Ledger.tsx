import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Button, Input } from '@heroui/react'
import { ListBox, Select } from '../components/ui/Select'
import {
  DataStateView,
  FilterBar,
  FilterField,
  Money,
  PageHeader,
  PaginationControls,
  SkeletonTable,
  StatusBadge,
  stateForError,
  type DataState,
  Drawer,
  LedgerDl,
  LedgerTable,
  MetricCard,
  MetricsRow,
  Modal,
} from '../components/ui'
import RefreshBar from '../components/RefreshBar'
import { MoneyInput, NamePicker, PendingToast, SelectField, usePendingToast } from '../components/forms'
import { RoleGate } from '../auth/session-context'
import {
  assetDecimals,
  createLedgerAccount,
  fetchAssets,
  fetchInstitutions,
  fetchJournals,
  fetchLedgerAccounts,
  fetchLedgerAccount,
  humanErrorMessage,
  isApiError,
  newIdempotencyKey,
  type AssetRecord,
  type InstitutionSummary,
  type JournalSummary,
  type LedgerAccount,
  type PageInfo,
} from '../api'
import { sessionInstitutionDefault, shortId, useInstitutionNames, useInstitutionOptions, useSessionInstitutionId } from './wave5-plain'
import { minorToWireNumber, parseMajorToMinor } from '../lib/moneyInput'
import { formatLagosTime } from '../lib/money'
import { BreakdownDonut, CopyLinkButton, ExportShareBar } from './waveC'
import { canonicalLabel } from '../lib/labels'

/** Plain account-type/status label — never a raw snake_case token. */
export function plainLedgerLabel(value?: string | null): string {
  return value?.trim() ? canonicalLabel(value.trim().toLowerCase(), 'Not reported') : 'Not reported'
}
/** Full currency name + code when known; the code alone for test assets. */
export function currencyDisplayLabel(code?: string | null): string {
  const clean = code?.trim().toUpperCase()
  if (!clean || clean === 'XXX') return 'Currency not reported'
  const known: Record<string, string> = { NGN: 'Nigerian naira', USD: 'US dollar', EUR: 'Euro', GBP: 'British pound', GHS: 'Ghanaian cedi', KES: 'Kenyan shilling', ZAR: 'South African rand', AED: 'UAE dirham', TESTUSD: 'Test US dollar', TESTNGN: 'Test Nigerian naira', TESTEUR: 'Test euro', TESTZERO: 'Test zero-decimal asset' }
  const name = known[clean]
  return name ? `${name} (${clean})` : clean
}

/**
 * Ledger — accounts & balances (`/ledger`) — Wave 5.
 *
 * Name-first accounts with institution names and plain balances.
 * Missing account vs zero balance stay different states: a zero
 * balance is a real account with nothing in it; an account that
 * does not exist never appears, and a direct lookup that 404s says
 * so — never a zero row. Journals are immutable; corrections go
 * through the controlled correction request.
 */
const ACCOUNT_TYPES = [
  { value: 'TEST operating', label: 'TEST operating' },
  { value: 'operating', label: 'Operating' },
  { value: 'SETTLEMENT', label: 'Settlement' },
  { value: 'FUNDING', label: 'Funding' },
  { value: 'TREASURY', label: 'Treasury' },
  { value: 'RESERVE', label: 'Reserve' },
  { value: 'CUSTODY', label: 'Custody' },
  { value: 'FX_CLEARING', label: 'FX clearing' },
]

function createErrorMessage(error: unknown): string {
  return humanErrorMessage(error, 'Account creation failed. Nothing was created.')
}

export default function Ledger() {
  const [searchParams, setSearchParams] = useSearchParams()
  const [state, setState] = useState<DataState>({ status: 'loading' })
  const [items, setItems] = useState<LedgerAccount[]>([])
  const [page, setPage] = useState<PageInfo>({ page: 1, pageSize: 25, totalItems: 0, totalPages: 0 })
  const [pageNumber, setPageNumber] = useState(1)
  const [pageSize, setPageSize] = useState(25)
  const [loaded, setLoaded] = useState(false)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [fetchMs, setFetchMs] = useState<number | null>(null)
  const [loading, setLoading] = useState(true)

  const institutionName = useInstitutionNames()
  const institutionOptions = useInstitutionOptions()
  const [search, setSearch] = useState('')
  const [selectedAccount, setSelectedAccount] = useState<LedgerAccount | null>(null)
  const view = searchParams.get('view') === 'journals' ? 'journals' : 'accounts'
  const institutionId = searchParams.get('institutionId') ?? ''
  const currency = searchParams.get('currency') ?? ''
  const accountId = searchParams.get('accountId') ?? ''

  const { toast, showPending, showSuccess, showError, dismiss } = usePendingToast()
  const sessionInstitutionId = useSessionInstitutionId()
  const [createOpen, setCreateOpen] = useState(false)
  const [createInstitutions, setCreateInstitutions] = useState<InstitutionSummary[]>([])
  const [createAssets, setCreateAssets] = useState<AssetRecord[]>([])
  const [createReferenceLoading, setCreateReferenceLoading] = useState(false)
  const [createReferenceError, setCreateReferenceError] = useState('')
  const [createInstitutionId, setCreateInstitutionId] = useState('')
  const [createAssetId, setCreateAssetId] = useState('')
  const [createType, setCreateType] = useState('')
  const [initialBalanceMajor, setInitialBalanceMajor] = useState('')
  const [createBusy, setCreateBusy] = useState(false)
  const [createError, setCreateError] = useState('')
  const [createdAccount, setCreatedAccount] = useState<LedgerAccount | null>(null)
  const [readbackNote, setReadbackNote] = useState('')
  const [createOutcomeUnknown, setCreateOutcomeUnknown] = useState(false)
  const createAttemptRef = useRef<{ fingerprint: string; idempotencyKey: string } | null>(null)

  const load = useCallback(() => {
    if (view === 'journals') return
    const started = Date.now()
    setLoading(true)
    setState({ status: 'loading' })
    setLoaded(false)
    if (accountId) {
      // Shareable single-account view: GET /ledger/accounts/{id}.
      fetchLedgerAccount(accountId)
        .then((account) => {
          setItems([account])
          setPage({ page: 1, pageSize: 1, totalItems: 1, totalPages: 1 })
          setLoaded(true)
          setLoading(false)
          setLastUpdated(new Date())
          setFetchMs(Date.now() - started)
        })
        .catch((error: unknown) => {
          setLoading(false)
          setState(stateForError(error))
        })
      return
    }
    fetchLedgerAccounts(
      { institutionId: institutionId || undefined, currency: currency || undefined },
      { page: pageNumber, pageSize },
    )
      .then((result) => {
        const seen = new Set<string>()
        setItems(result.items.filter((row) => !row.accountId || (!seen.has(row.accountId) && seen.add(row.accountId))))
        setPage(result.page)
        setLoaded(true)
        setLoading(false)
        setLastUpdated(new Date())
        setFetchMs(Date.now() - started)
        if (result.items.length === 0) {
          setState({
            status: 'empty',
            title: 'No ledger accounts match',
            description:
              'No accounts match these filters. An institution with no accounts shows this empty state — it is not the same as a zero balance.',
          })
        }
      })
      .catch((error: unknown) => {
        setLoading(false)
        setState(stateForError(error))
      })
  }, [view, accountId, institutionId, currency, pageNumber, pageSize])

  useEffect(() => {
    load()
  }, [load])

  const setParam = (key: string, value: string) => {
    const next = new URLSearchParams(searchParams)
    if (value) next.set(key, value)
    else next.delete(key)
    setSearchParams(next)
    // A new filter is a new population: staying on page N of the old
    // one can show an empty page while matches exist on page 1.
    if (key !== 'view') setPageNumber(1)
  }
  const clearAllFilters = () => {
    setSearch('')
    setSearchParams(new URLSearchParams())
    setPageNumber(1)
  }


  const createInstitutionOptions = useMemo(
    () =>
      createInstitutions
        .map((row) => {
          const id = row.institutionId ?? row.id
          if (!id || !row.name?.trim()) return null
          return {
            id,
            label: row.name.trim(),
            detail: row.status ? `Status: ${plainLedgerLabel(row.status)}` : undefined,
          }
        })
        .filter((row): row is { id: string; label: string; detail: string | undefined } => row !== null)
        .sort((a, b) => a.label.localeCompare(b.label)),
    [createInstitutions],
  )

  const selectedCreateInstitution = createInstitutions.find(
    (row) => (row.institutionId ?? row.id) === createInstitutionId,
  )
  // The create form preselects the session institution; the
  // selector is labelled as such (below) while that preselection
  // stands, so it never looks like a choice the operator made.
  const sessionCreateInstitutionId = sessionInstitutionDefault(
    createInstitutions,
    sessionInstitutionId,
  )
  const createCurrencyAssets = useMemo(
    () =>
      createAssets
        .filter((asset) => {
          if ((asset.status ?? '').toUpperCase() === 'SUSPENDED') return false
          if (!createInstitutionId) return true
          // Institution-issued assets (TESTUSD/TESTZERO) belong to their
          // issuer; system/fiat assets with no issuer are available to all.
          return !asset.issuerId || asset.issuerId === createInstitutionId
        })
        .sort((a, b) => a.symbol.localeCompare(b.symbol)),
    [createAssets, createInstitutionId],
  )
  const selectedCreateAsset = createCurrencyAssets.find((asset) => asset.id === createAssetId)
  const createCurrencyOptions = createCurrencyAssets.map((asset) => ({
    id: asset.id,
    label: `${asset.name} (${asset.symbol})`,
    detail: `${assetDecimals(asset)} decimals${asset.status ? ` · ${plainLedgerLabel(asset.status)}` : ''}`,
  }))

  const loadCreateReference = useCallback(() => {
    setCreateReferenceLoading(true)
    setCreateReferenceError('')
    Promise.allSettled([fetchInstitutions(), fetchAssets()])
      .then(([institutionsResult, assetsResult]) => {
        if (institutionsResult.status === 'fulfilled') {
          setCreateInstitutions(institutionsResult.value)
          setCreateInstitutionId((current) =>
            current || sessionInstitutionDefault(institutionsResult.value, sessionInstitutionId),
          )
        }
        if (assetsResult.status === 'fulfilled') setCreateAssets(assetsResult.value)
        if (institutionsResult.status === 'rejected' || assetsResult.status === 'rejected') {
          const reason =
            institutionsResult.status === 'rejected'
              ? institutionsResult.reason
              : assetsResult.status === 'rejected'
                ? assetsResult.reason
                : null
          setCreateReferenceError(
            isApiError(reason)
              ? reason.message
              : 'Institutions or currencies could not be loaded. Retry before creating an account.',
          )
        }
      })
      .finally(() => setCreateReferenceLoading(false))
  }, [sessionInstitutionId])

  const openCreate = () => {
    setCreateOpen(true)
    setCreateError('')
    setCreatedAccount(null)
    setReadbackNote('')
    setCreateOutcomeUnknown(false)
    if (createInstitutions.length === 0 || createAssets.length === 0) loadCreateReference()
  }

  const resetCreateForAnother = () => {
    setCreatedAccount(null)
    setReadbackNote('')
    setCreateError('')
    setCreateOutcomeUnknown(false)
    setCreateAssetId('')
    setInitialBalanceMajor('0')
    createAttemptRef.current = null
  }

  const checkCreateOutcome = async () => {
    if (!createInstitutionId || !selectedCreateAsset || createBusy) return
    setCreateBusy(true)
    setCreateError('')
    try {
      const result = await fetchLedgerAccounts(
        { institutionId: createInstitutionId, currency: selectedCreateAsset.symbol },
        { page: 1, pageSize: 50 },
      )
      const existing = result.items.find(
        (row) => row.type === createType && row.currency === selectedCreateAsset.symbol,
      )
      if (existing) {
        setCreatedAccount(existing)
        setReadbackNote('Found by readback after the create outcome was unknown — no second create was sent.')
        setCreateOutcomeUnknown(false)
        createAttemptRef.current = null
        showSuccess(
          `${selectedCreateAsset.symbol} account found for ${selectedCreateInstitution?.name ?? 'institution'} — no duplicate was created.`,
        )
        load()
      } else {
        setCreateOutcomeUnknown(false)
        setCreateError(
          'No matching account was found in the ledger list, so it is safe to try creating again.',
        )
      }
    } catch (error) {
      setCreateError(
        `Readback is still unavailable (${createErrorMessage(error)}). Do not create again yet — check the account list first.`,
      )
    } finally {
      setCreateBusy(false)
    }
  }

  const submitCreate = async () => {
    if (createBusy) return
    setCreateError('')
    if (!createInstitutionId) {
      setCreateError('Pick an institution by name before creating the account.')
      return
    }
    if (!selectedCreateAsset) {
      setCreateError('Pick a currency by name before creating the account.')
      return
    }
    if (!createType) {
      setCreateError('Pick an account type before creating the account.')
      return
    }
    const decimals = assetDecimals(selectedCreateAsset)
    const parsed = parseMajorToMinor(initialBalanceMajor, decimals, { allowZero: true })
    if (!parsed.ok) {
      setCreateError(`Initial balance: ${parsed.error}`)
      return
    }
    const initialBalance = minorToWireNumber(parsed.minor)
    if (initialBalance === null) {
      setCreateError('Initial balance is too large to send exactly. Lower it and try again.')
      return
    }
    if (initialBalance !== 0) {
      setCreateError(
        'Opening balance must be 0. Registration never creates money — create the account at zero, then fund it with a journal from an already-funded account.',
      )
      return
    }

    const body = {
      institutionId: createInstitutionId,
      currency: selectedCreateAsset.symbol,
      type: createType,
      initialBalance,
    }
    const fingerprint = JSON.stringify(body)
    if (createAttemptRef.current?.fingerprint !== fingerprint) {
      createAttemptRef.current = { fingerprint, idempotencyKey: newIdempotencyKey() }
    }
    const institutionLabel = selectedCreateInstitution?.name ?? 'institution'
    setCreateBusy(true)
    showPending(`Creating ${body.currency} account for ${institutionLabel}…`)
    try {
      const created = await createLedgerAccount(body, {
        idempotencyKey: createAttemptRef.current.idempotencyKey,
      })
      let readback: LedgerAccount | null = null
      let note = ''
      try {
        const result = await fetchLedgerAccounts(
          { institutionId: body.institutionId, currency: body.currency },
          { page: 1, pageSize: 50 },
        )
        readback =
          result.items.find((row) => created.accountId && row.accountId === created.accountId) ??
          result.items.find((row) => row.type === body.type && row.currency === body.currency) ??
          null
        note = readback
          ? 'Read back from the ledger account list.'
          : 'Created, but the account was not found in the first readback page yet. Refresh the list to verify.'
      } catch {
        note = 'Created, but readback is unavailable right now. Refresh the list to verify.'
      }
      const verified = readback ?? created
      setCreatedAccount(verified)
      setReadbackNote(note)
      createAttemptRef.current = null
      showSuccess(
        `${body.currency} account created for ${institutionLabel} with a zero balance.`,
      )
      const next = new URLSearchParams(searchParams)
      next.set('institutionId', body.institutionId)
      next.set('currency', body.currency)
      next.delete('accountId')
      setSearch('')
      setPageNumber(1)
      setSearchParams(next)
      load()
    } catch (error) {
      const unknownOutcome = isApiError(error) && (error.status === 0 || error.status >= 500)
      if (unknownOutcome) {
        // Account creation is not replay-protected by the ledger, so a
        // network/5xx outcome may still have created the account. Block a
        // blind retry until a readback proves no matching account exists.
        setCreateOutcomeUnknown(true)
        const message =
          'The create outcome is unknown — the account may already exist. Check the account list before creating again so no duplicate is made.'
        setCreateError(message)
        showError(message)
      } else {
        const message = createErrorMessage(error)
        setCreateError(message)
        showError(message)
      }
    } finally {
      setCreateBusy(false)
    }
  }

  const visibleItems = items.filter((row) => {
    const needle = search.trim().toLowerCase()
    if (!needle) return true
    return [institutionName(row.institutionId), row.currency, row.type, row.status ?? '', row.accountId]
      .join(' ')
      .toLowerCase()
      .includes(needle)
  })
  const hasData = loaded && items.length > 0

  return (
    <>
      <PageHeader
        title="Ledger"
        actions={
          <span className="flex flex-wrap items-center gap-3">
            <Link className="text-sm font-semibold text-accent-text underline" to="/reconciliation">Breaks</Link>
            <Link className="text-sm font-semibold text-accent-text underline" to="/reconciliation/runs">Runs</Link>
            <Link className="text-sm font-semibold text-accent-text underline" to="/ledger/corrections">Corrections</Link>
            <RoleGate action="mutate">
              <Button variant="primary" size="sm" onPress={openCreate}>
                Create account
              </Button>
            </RoleGate>
          </span>
        }
      />
      {view === 'accounts' ? (
        <RefreshBar lastUpdated={lastUpdated} fetchMs={fetchMs} loading={loading} onRefresh={load} />
      ) : null}
      <PendingToast toast={toast} onDismiss={dismiss} />
      <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="Ledger view">
        <Button
          variant={view === 'accounts' ? 'primary' : 'secondary'}
          size="sm"
          aria-pressed={view === 'accounts'}
          onPress={() => setParam('view', '')}
        >
          Accounts &amp; balances
        </Button>
        <Button
          variant={view === 'journals' ? 'primary' : 'secondary'}
          size="sm"
          aria-pressed={view === 'journals'}
          onPress={() => setParam('view', 'journals')}
        >
          Journals
        </Button>
      </div>
      {view === 'journals' ? <JournalView /> : (<>
      <FilterBar>
        <FilterField label="Search accounts">
          <Input aria-label="Search accounts" placeholder="Institution, currency or type" value={search} onChange={(e) => setSearch(e.target.value)} />
        </FilterField>
        <FilterField label="Institution (by name)">
          {institutionOptions.length > 0 ? (
            <Select
              aria-label="Institution filter"
              selectedKey={institutionId || ''}
              onSelectionChange={(key) => setParam('institutionId', key == null ? '' : String(key))}
            >
              <Select.Trigger><Select.Value /><Select.Indicator /></Select.Trigger>
              <Select.Popover>
                <ListBox>
                  <ListBox.Item key="" id="">All institutions</ListBox.Item>
                  {institutionOptions.map((option) => (
                    <ListBox.Item key={option.id} id={option.id}>{option.label}</ListBox.Item>
                  ))}
                </ListBox>
              </Select.Popover>
            </Select>
          ) : (
            <Input aria-label="Institution ID filter" placeholder="Institution reference" value={institutionId} onChange={(e) => setParam('institutionId', e.target.value)} />
          )}
        </FilterField>
        <FilterField label="Currency">
          <Input aria-label="Currency filter" value={currency} onChange={(e) => setParam('currency', e.target.value)} placeholder="e.g. USD" />
        </FilterField>
        <FilterField label="Look up one account">
          <Input aria-label="Account ID lookup" value={accountId} onChange={(e) => setParam('accountId', e.target.value)} placeholder="Account ID" />
        </FilterField>
        <FilterField label=" ">
          <Button
            variant="secondary"
            size="sm"
            onPress={clearAllFilters}
          >
            Clear filters
          </Button>
        </FilterField>
      </FilterBar>
      {loaded && items.length > 0 ? (
        /* Every page-scoped count is taken from the rows the
           table actually shows (visibleItems), never the
           unsearched page: a no-match search used to leave
           non-zero currency/zero-balance counts above an
           empty table. The one wider count (Accounts
           matching) says its scope plainly when a search is
           narrowing the table below it. */
        <MetricsRow className="items-start">
          <MetricCard compact label="Accounts matching" value={accountId ? items.length : page.totalItems} hint={search.trim() ? 'All pages, before search' : 'All pages'} />
          <MetricCard compact label="On this page" value={visibleItems.length} hint={search ? 'After search on this page' : undefined} />
          <MetricCard compact label="Currencies on this page" value={new Set(visibleItems.map((r) => r.currency).filter(Boolean)).size} hint={search.trim() ? 'After search on this page' : undefined} />
          <MetricCard compact label="Zero balances on this page" value={visibleItems.filter((r) => r.availableMinor === 0).length} hint={search.trim() ? 'After search on this page' : 'Account exists, nothing in it'} />
        </MetricsRow>
      ) : null}
      {accountId ? (
        <div className="mb-4">
          <Button variant="secondary" size="sm" onPress={() => setParam('accountId', '')}>
            Clear single-account lookup
          </Button>
        </div>
      ) : null}

      {state.status === 'error' ||
      state.status === 'forbidden' ||
      state.status === 'not-found' ||
      state.status === 'unavailable' ||
      state.status === 'not-configured' ? (
        <DataStateView state={state} onRetry={load} />
      ) : !loaded && state.status === 'loading' ? (
        <SkeletonTable cols={6} />
      ) : !hasData ? (
        <DataStateView state={state} onRetry={load} />
      ) : null}

      {hasData && visibleItems.length === 0 ? (
        <div className="mb-4 flex flex-col items-start gap-3" role="status">
          <p className="text-sm text-fg">
            No accounts on this page match “{search.trim()}”.
          </p>
          <p className="text-sm text-fg-muted">
            Search covers the accounts on this page only. Clear the search to see them again,
            or clear all filters to widen the list.
          </p>
          <span className="flex flex-wrap gap-2">
            <Button variant="primary" size="sm" onPress={() => setSearch('')}>Clear search</Button>
            <Button variant="secondary" size="sm" onPress={clearAllFilters}>Clear all filters</Button>
          </span>
        </div>
      ) : null}
      {hasData && visibleItems.length > 0 ? (
        <>
          <div className="mb-4 grid min-w-0 items-start gap-4 lg:grid-cols-2 xl:grid-cols-3 [&>*]:min-w-0 [&_ul]:max-h-40 [&_ul]:overflow-y-auto">
            <BreakdownDonut title="By currency" rows={visibleItems} labelOf={(r) => currencyDisplayLabel(r.currency)} centreLabel="shown" />
            <BreakdownDonut title="By type" rows={visibleItems} labelOf={(r) => plainLedgerLabel(r.type)} centreLabel="shown" />
            <BreakdownDonut title="By status" rows={visibleItems} labelOf={(r) => plainLedgerLabel(r.status)} centreLabel="shown" />
          </div>
          <ExportShareBar filename="ledger-accounts.csv" headers={['account','institution','currency','type','available (minor)','status']} rows={visibleItems.map((r) => [r.accountId, institutionName(r.institutionId), r.currency, r.type, r.availableMinor ?? '', r.status ?? ''])} />
          <div >
          <LedgerTable label="Ledger accounts">
            <thead>
              <tr>
                <th scope="col">Account</th>
              <th scope="col">Institution</th>
              <th scope="col">Ledger currency</th>
              <th scope="col">Type</th>
              <th scope="col" className="num">Available balance</th>
              <th scope="col">Status</th>
              <th scope="col">Detail</th>
              </tr>
            </thead>
            <tbody>
              {visibleItems.map((row) => (
                <tr key={row.accountId}>
                  <td>
                    <span className="font-medium">
                      {/* One string: JSX fragments around the
                          expressions glued words together
                          ("NGNOperating account"). */}
                      {`${institutionName(row.institutionId)} · ${row.currency ? row.currency.trim().toUpperCase() : '—'} ${row.type ? plainLedgerLabel(row.type) : 'Account'} account`}
                    </span>
                    <span className="block font-mono text-xs text-fg-muted" title={row.accountId}>
                      ref {shortId(row.accountId)}
                    </span>
                  </td>
                  <td>{institutionName(row.institutionId)}</td>
                  <td>{currencyDisplayLabel(row.currency)}</td>
                  <td>{row.type ? plainLedgerLabel(row.type) : '—'}</td>
                  <td>
                    {row.availableMinor === null || row.availableMinor === undefined ? (
                      <span className="text-fg-muted">Amount not reported</span>
                    ) : row.availableMinor === 0 ? (
                      <span>
                        <Money amountMinor={0} currency={row.currency} />{' '}
                        <span className="text-xs text-fg-muted">(account exists, zero balance)</span>
                      </span>
                    ) : (
                      <Money amountMinor={row.availableMinor} currency={row.currency} />
                    )}
                  </td>
                  <td>
                    {row.status ? <StatusBadge status={row.status} /> : '—'}
                  </td>
                  <td>
                    <Button variant="secondary" size="sm" onPress={() => setSelectedAccount(row)}>
                      Details
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </LedgerTable>
          </div>
          {search.trim() ? (
            <p className="mt-2 text-sm text-fg-muted">
              Search covers this page only; the page count below covers every account matching
              the filters, not this search.
            </p>
          ) : null}
          {accountId ? null : (
            <PaginationControls
              page={page}
              onPageChange={(next) => setPageNumber(next)}
              onPageSizeChange={(size) => {
                setPageSize(size)
                setPageNumber(1)
              }}
            />
          )}
          <p className="mt-4 flex flex-wrap gap-4 text-sm">
            <Link className="font-semibold text-accent-text underline" to="/reconciliation">Reconciliation breaks</Link>
            <Link className="font-semibold text-accent-text underline" to="/reconciliation/runs">Reconciliation runs</Link>
            <Link className="font-semibold text-accent-text underline" to="/ledger/corrections">Corrections &amp; reversals</Link>
          </p>
        </>
      ) : null}
      </>)}
      <RoleGate action="mutate">
        <Modal
          open={createOpen}
          title="Create ledger account"
          eyebrow="Ledger"
          onClose={() => {
            if (!createBusy) setCreateOpen(false)
          }}
          footer={
            createdAccount ? (
              <>
                <Button variant="secondary" size="sm" onPress={resetCreateForAnother}>
                  Create another
                </Button>
                <Button variant="primary" size="sm" onPress={() => setCreateOpen(false)}>
                  Done
                </Button>
              </>
            ) : (
              <>
                <Button
                  variant="secondary"
                  size="sm"
                  isDisabled={createBusy}
                  onPress={() => setCreateOpen(false)}
                >
                  Cancel
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  isDisabled={createBusy || createReferenceLoading || createOutcomeUnknown || !createInstitutionId || !createAssetId || !createType}
                  onPress={() => void submitCreate()}
                >
                  {createBusy ? 'Creating…' : 'Create account'}
                </Button>
              </>
            )
          }
        >
          {createdAccount ? (
            <div className="flex flex-col gap-3" role="status">
              <p className="text-sm font-semibold text-fg">Account created and read back.</p>
              <LedgerDl
                rows={[
                  {
                    term: 'Institution',
                    value: selectedCreateInstitution?.name ?? institutionName(createdAccount.institutionId),
                  },
                  { term: 'Currency', value: currencyDisplayLabel(createdAccount.currency) },
                  { term: 'Type', value: plainLedgerLabel(createdAccount.type) },
                  {
                    term: 'Available balance',
                    value:
                      createdAccount.availableMinor === null ||
                      createdAccount.availableMinor === undefined ? (
                        'Amount not reported'
                      ) : (
                        <Money
                          amountMinor={createdAccount.availableMinor}
                          currency={createdAccount.currency}
                        />
                      ),
                  },
                  {
                    term: 'Status',
                    value: createdAccount.status ? (
                      <StatusBadge status={createdAccount.status} />
                    ) : (
                      '—'
                    ),
                  },
                  {
                    term: 'Reference',
                    value: (
                      <span className="font-mono text-xs">
                        {createdAccount.accountId ? `Ref ${shortId(createdAccount.accountId)}` : 'Not reported'}
                      </span>
                    ),
                  },
                ]}
              />
              {readbackNote ? <p className="text-sm text-fg-muted">{readbackNote}</p> : null}
            </div>
          ) : (
            <div className="flex flex-col gap-4">
              <p className="text-sm text-fg-muted">
                Pick the institution and currency by name. New accounts open at zero; fund them
                afterwards with a journal.
              </p>
              {createReferenceLoading ? (
                <p className="text-sm text-fg-muted" role="status">
                  Loading institutions and currencies…
                </p>
              ) : null}
              {createReferenceError ? (
                <div className="flex flex-col items-start gap-2" role="alert">
                  <p className="text-sm text-danger-text">{createReferenceError}</p>
                  <Button variant="secondary" size="sm" onPress={loadCreateReference}>
                    Retry loading options
                  </Button>
                </div>
              ) : null}
              <div className="grid gap-3 md:grid-cols-2">
                <div className="flex flex-col gap-1">
                  <NamePicker
                    label="Institution"
                    required
                    options={createInstitutionOptions}
                    value={createInstitutionId}
                    onChange={(id) => {
                      setCreateInstitutionId(id)
                      setCreateAssetId('')
                      setCreateError('')
                    }}
                    disabled={createBusy || createReferenceLoading}
                    placeholder="Search institution by name"
                  />
                  {createInstitutionId && createInstitutionId === sessionCreateInstitutionId ? (
                    <span className="text-xs text-fg-muted">
                      Your institution, preselected from your session — choose another if needed.
                    </span>
                  ) : null}
                </div>
                <NamePicker
                  label="Currency / asset"
                  required
                  options={createCurrencyOptions}
                  value={createAssetId}
                  onChange={(id) => {
                    setCreateAssetId(id)
                    setCreateError('')
                  }}
                  disabled={createBusy || createReferenceLoading || !createInstitutionId}
                  placeholder={
                    createInstitutionId
                      ? 'Search currency by name or code'
                      : 'Pick an institution first'
                  }
                  emptyText="No currency is available for this institution."
                />
                <SelectField
                  label="Account type"
                  required
                  value={createType}
                  onChange={(value) => {
                    setCreateType(value)
                    setCreateError('')
                  }}
                  options={[{ value: '', label: 'Choose account type…' }, ...ACCOUNT_TYPES]}
                  disabled={createBusy}
                />
                <MoneyInput
                  label="Initial balance"
                  required
                  value={initialBalanceMajor}
                  onChange={(value) => {
                    setInitialBalanceMajor(value)
                    setCreateError('')
                  }}
                  currency={selectedCreateAsset?.symbol ?? ''}
                  decimals={selectedCreateAsset ? assetDecimals(selectedCreateAsset) : 2}
                  disabled={createBusy || !selectedCreateAsset}
                  allowZero
                />
              </div>
              {selectedCreateAsset && assetDecimals(selectedCreateAsset) === 0 ? (
                <p className="text-xs text-fg-muted">
                  {selectedCreateAsset.symbol} is a zero-decimal currency — whole amounts only, no
                  fractions.
                </p>
              ) : null}
              {createBusy ? (
                <p className="text-sm text-fg-muted" role="status">
                  Creating the account — waiting for the ledger to answer…
                </p>
              ) : null}
              {createError ? (
                <div className="flex flex-col items-start gap-2">
                  <p className="text-sm text-danger-text" role="alert">
                    {createError}
                  </p>
                  {createOutcomeUnknown ? (
                    <Button
                      variant="secondary"
                      size="sm"
                      isDisabled={createBusy}
                      onPress={() => void checkCreateOutcome()}
                    >
                      {createBusy ? 'Checking…' : 'Check account list'}
                    </Button>
                  ) : null}
                </div>
              ) : null}
            </div>
          )}
        </Modal>
      </RoleGate>
      <Drawer
        open={selectedAccount !== null}
        title={selectedAccount ? `${institutionName(selectedAccount.institutionId)} · ${selectedAccount.currency ? selectedAccount.currency.trim().toUpperCase() : 'currency not reported'}` : 'Account'}
        eyebrow="Ledger account"
        onClose={() => setSelectedAccount(null)}
      >
        {selectedAccount ? (
          <>
          <div className="mb-3 flex flex-wrap gap-2">
            <CopyLinkButton label="Copy account link" />
            <Link className="text-sm font-semibold text-accent-text underline" to={`/ledger?accountId=${encodeURIComponent(selectedAccount.accountId)}`}>Open shareable view</Link>
          </div>
          <LedgerDl
            rows={[
              { term: 'Institution', value: institutionName(selectedAccount.institutionId) },
              { term: 'Currency', value: currencyDisplayLabel(selectedAccount.currency) },
              { term: 'Type', value: selectedAccount.type ? plainLedgerLabel(selectedAccount.type) : '—' },
              {
                term: 'Available balance',
                value:
                  selectedAccount.availableMinor === null || selectedAccount.availableMinor === undefined ? (
                    'Amount not reported'
                  ) : (
                    <Money amountMinor={selectedAccount.availableMinor} currency={selectedAccount.currency} />
                  ),
              },
              { term: 'Status', value: selectedAccount.status ? <StatusBadge status={selectedAccount.status} /> : '—' },
              { term: 'Reference', value: <span className="font-mono text-xs">Ref {shortId(selectedAccount.accountId)}</span> },
            ]}
          />
          </>
        ) : null}
      </Drawer>
    </>
  )
}

type CurrencyTotals = { currency: string; debitMinor: number; creditMinor: number; journals: number }

/** Debit/credit totals for one journal row, per currency, from lines when
 * reported, else from reported totals. Empty = not reported (unavailable). */
function journalTotals(row: JournalSummary): CurrencyTotals[] {
  const byCurrency = new Map<string, CurrencyTotals>()
  const add = (currency: string, side: 'debit' | 'credit', amount: number) => {
    const entry = byCurrency.get(currency) ?? { currency, debitMinor: 0, creditMinor: 0, journals: 1 }
    if (side === 'debit') entry.debitMinor += amount
    else entry.creditMinor += amount
    byCurrency.set(currency, entry)
  }
  if (row.lines && row.lines.length > 0) {
    for (const line of row.lines) {
      add(line.currency || row.currency || '—', line.side.toLowerCase() === 'debit' ? 'debit' : 'credit', line.amountMinor)
    }
    return [...byCurrency.values()]
  }
  const debit = row.debitMinor ?? row.totalDebitMinor
  const credit = row.creditMinor ?? row.totalCreditMinor
  if (typeof debit === 'number' || typeof credit === 'number') {
    add(row.currency || '—', 'debit', debit ?? 0)
    add(row.currency || '—', 'credit', credit ?? 0)
    return [...byCurrency.values()]
  }
  return []
}

/**
 * Journals view (E16 list): every journal links to its immutable detail.
 * Trial balance is computed only from debit/credit data the list actually
 * reports, per currency, for the journals on this page — when the list
 * reports neither lines nor totals it says unavailable, never balanced.
 */
function JournalView() {
  const [state, setState] = useState<DataState>({ status: 'loading' })
  const [items, setItems] = useState<JournalSummary[]>([])
  const [page, setPage] = useState<PageInfo>({ page: 1, pageSize: 25, totalItems: 0, totalPages: 0 })
  const [pageNumber, setPageNumber] = useState(1)
  const [pageSize, setPageSize] = useState(25)
  const [loaded, setLoaded] = useState(false)
  const [loading, setLoading] = useState(true)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [fetchMs, setFetchMs] = useState<number | null>(null)
  const [search, setSearch] = useState('')

  const load = useCallback(() => {
    const started = Date.now()
    setLoading(true)
    setState({ status: 'loading' })
    setLoaded(false)
    fetchJournals({ page: pageNumber, pageSize })
      .then((result) => {
        const seen = new Set<string>()
        setItems(result.items.filter((row) => !row.journalId || (!seen.has(row.journalId) && seen.add(row.journalId))))
        setPage(result.page)
        setLoaded(true)
        setLoading(false)
        setLastUpdated(new Date())
        setFetchMs(Date.now() - started)
        if (result.items.length === 0) {
          setState({
            status: 'empty',
            title: 'No journals',
            description: 'No journals were reported. That is different from journals with zero-value lines.',
          })
        }
      })
      .catch((error: unknown) => {
        setLoading(false)
        setState(stateForError(error))
      })
  }, [pageNumber, pageSize])

  useEffect(() => {
    load()
  }, [load])

  const visibleItems = items.filter((row) => {
    const needle = search.trim().toLowerCase()
    if (!needle) return true
    return [row.journalId, row.settlementId ?? '', row.status ?? '', row.currency ?? '']
      .join(' ')
      .toLowerCase()
      .includes(needle)
  })

  const trial = useMemo(() => {
    const byCurrency = new Map<string, CurrencyTotals>()
    let reported = 0
    for (const row of visibleItems) {
      const totals = journalTotals(row)
      if (totals.length > 0) reported += 1
      for (const total of totals) {
        const entry =
          byCurrency.get(total.currency) ??
          { currency: total.currency, debitMinor: 0, creditMinor: 0, journals: 0 }
        entry.debitMinor += total.debitMinor
        entry.creditMinor += total.creditMinor
        entry.journals += 1
        byCurrency.set(total.currency, entry)
      }
    }
    return { rows: [...byCurrency.values()].sort((a, b) => a.currency.localeCompare(b.currency)), reported }
  }, [visibleItems])

  const hasData = loaded && items.length > 0
  const isError =
    state.status === 'error' ||
    state.status === 'forbidden' ||
    state.status === 'not-found' ||
    state.status === 'unavailable' ||
    state.status === 'not-configured'

  return (
    <>
      <RefreshBar lastUpdated={lastUpdated} fetchMs={fetchMs} loading={loading} onRefresh={load} />
      <FilterBar>
        <FilterField label="Search journals on this page">
          <Input
            aria-label="Search journals"
            placeholder="Journal or settlement reference, status, currency"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </FilterField>
      </FilterBar>
      {isError ? (
        <DataStateView state={state} onRetry={load} />
      ) : !loaded && state.status === 'loading' ? (
        <SkeletonTable cols={6} />
      ) : !hasData ? (
        <DataStateView state={state} onRetry={load} />
      ) : null}
      {hasData && visibleItems.length === 0 ? (
        <div className="mb-4 flex flex-col items-start gap-3" role="status">
          <p className="text-sm text-fg">No journals on this page match “{search.trim()}”.</p>
          <p className="text-sm text-fg-muted">Search covers the journals on this page only.</p>
          <Button variant="primary" size="sm" onPress={() => setSearch('')}>Clear search</Button>
        </div>
      ) : null}
      {hasData ? (
        /* Summary stays up on a no-match search with scoped
           counts that agree with the empty table (0 on this
           page; the all-pages count labelled before-search),
           instead of vanishing or describing unsearched rows. */
        <MetricsRow className="items-start">
          <MetricCard compact label="Journals matching" value={page.totalItems} hint={search.trim() ? 'All pages, before search' : 'All pages'} />
          <MetricCard compact label="On this page" value={visibleItems.length} hint={search ? 'After search on this page' : undefined} />
          <MetricCard compact
            label="Trial balance (this page)"
            value={
              visibleItems.length === 0
                ? '—'
                : trial.rows.length === 0
                  ? 'Unavailable'
                  : trial.rows.every((r) => r.debitMinor === r.creditMinor)
                    ? 'Balanced'
                    : 'Not balanced'
            }
            hint={
              visibleItems.length === 0
                ? 'No journals match the search'
                : trial.rows.length === 0
                  ? 'List reports no lines or totals'
                  : `${trial.reported} of ${visibleItems.length} journals report totals`
            }
          />
        </MetricsRow>
      ) : null}
      {hasData && visibleItems.length > 0 ? (
        <>
          {trial.rows.length > 0 ? (
            <div className="mb-4">
              <LedgerTable label="Trial balance by currency for journals on this page">
                <thead>
                  <tr>
                    <th scope="col">Currency</th>
                    <th scope="col" className="num">Total debits</th>
                    <th scope="col" className="num">Total credits</th>
                    <th scope="col">Check</th>
                  </tr>
                </thead>
                <tbody>
                  {trial.rows.map((row) => (
                    <tr key={row.currency}>
                      <td>{currencyDisplayLabel(row.currency)}</td>
                      <td><Money amountMinor={row.debitMinor} currency={row.currency} /></td>
                      <td><Money amountMinor={row.creditMinor} currency={row.currency} /></td>
                      <td>
                        {row.debitMinor === row.creditMinor ? (
                          <StatusBadge status="balanced" />
                        ) : (
                          <span className="text-danger-text">
                            Out by <Money amountMinor={Math.abs(row.debitMinor - row.creditMinor)} currency={row.currency} />
                          </span>
                        )}
                        <span className="block text-xs text-fg-muted">
                          {`${row.journals} journal${row.journals === 1 ? '' : 's'} on this page`}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </LedgerTable>
              {trial.reported < visibleItems.length ? (
                <p className="mt-2 text-sm text-fg-muted">
                  {`${visibleItems.length - trial.reported} journal${visibleItems.length - trial.reported === 1 ? '' : 's'} on this page report${visibleItems.length - trial.reported === 1 ? 's' : ''} no lines or totals, so this check covers only the journals that do — open a journal for its lines.`}
                </p>
              ) : null}
            </div>
          ) : (
            <p className="mb-4 text-sm text-fg-muted" role="status">
              Trial balance not reported: the journal list reports neither lines nor debit/credit
              totals, so no balance check is claimed here. Open a journal to see its lines and check.
            </p>
          )}
          <LedgerTable label="Journals">
            <thead>
              <tr>
                <th scope="col">Journal</th>
                <th scope="col">Created</th>
                <th scope="col" className="num">Debits</th>
                <th scope="col" className="num">Credits</th>
                <th scope="col">Linked settlement</th>
                <th scope="col">Status</th>
              </tr>
            </thead>
            <tbody>
              {visibleItems.map((row) => {
                const totals = journalTotals(row)
                return (
                  <tr key={row.journalId}>
                    <td>
                      <Link
                        className="font-mono text-accent-text underline"
                        title={row.journalId}
                        to={`/ledger/journals/${encodeURIComponent(row.journalId)}`}
                      >
                        {shortId(row.journalId)}
                      </Link>
                      {row.lines ? (
                        <span className="block text-xs text-fg-muted">
                          {`${row.lines.length} line${row.lines.length === 1 ? '' : 's'}`}
                        </span>
                      ) : null}
                    </td>
                    <td>{formatLagosTime(row.createdAt) ?? '—'}</td>
                    <td>
                      {totals.length === 0 ? (
                        <span className="text-fg-muted">not reported</span>
                      ) : (
                        totals.map((t) => (
                          <span key={t.currency} className="block">
                            <Money amountMinor={t.debitMinor} currency={t.currency} />
                          </span>
                        ))
                      )}
                    </td>
                    <td>
                      {totals.length === 0 ? (
                        <span className="text-fg-muted">not reported</span>
                      ) : (
                        totals.map((t) => (
                          <span key={t.currency} className="block">
                            <Money amountMinor={t.creditMinor} currency={t.currency} />
                          </span>
                        ))
                      )}
                    </td>
                    <td>
                      {row.settlementId ? (
                        <Link
                          className="font-mono text-accent-text underline"
                          title={row.settlementId}
                          to={`/settlements/${encodeURIComponent(row.settlementId)}`}
                        >
                          {shortId(row.settlementId)}
                        </Link>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td>{row.status ? <StatusBadge status={row.status} /> : '—'}</td>
                  </tr>
                )
              })}
            </tbody>
          </LedgerTable>
          <PaginationControls
            page={page}
            onPageChange={(next) => setPageNumber(next)}
            onPageSizeChange={(size) => {
              setPageSize(size)
              setPageNumber(1)
            }}
          />
        </>
      ) : null}
    </>
  )
}
