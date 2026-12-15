import { useCallback, useEffect, useState } from 'react'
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
} from '../components/ui'
import RefreshBar from '../components/RefreshBar'
import { fetchLedgerAccounts, fetchLedgerBalance, type LedgerAccount, type PageInfo } from '../api'
import { shortId, useInstitutionNames, useInstitutionOptions } from './wave5-plain'
import { BreakdownDonut, CopyLinkButton, ExportShareBar } from './waveC'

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
  const institutionId = searchParams.get('institutionId') ?? ''
  const currency = searchParams.get('currency') ?? ''
  const accountId = searchParams.get('accountId') ?? ''

  const load = useCallback(() => {
    const started = Date.now()
    setLoading(true)
    setState({ status: 'loading' })
    setLoaded(false)
    if (accountId) {
      // Single-account lookup via the E14 fallback.
      fetchLedgerBalance(accountId)
        .then((balance) => {
          setItems([
            {
              accountId: balance.accountId,
              institutionId: balance.institutionId ?? '',
              currency: balance.currency ?? '',
              type: 'account',
              availableMinor: balance.availableMinor ?? null,
              status: 'looked up directly',
            },
          ])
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
        setItems(result.items)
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
  }, [accountId, institutionId, currency, pageNumber, pageSize])

  useEffect(() => {
    load()
  }, [load])

  const setParam = (key: string, value: string) => {
    const next = new URLSearchParams(searchParams)
    if (value) next.set(key, value)
    else next.delete(key)
    setSearchParams(next)
  }

  const visibleItems = items.filter((row) => {
    const needle = search.trim().toLowerCase()
    if (!needle) return true
    return [institutionName(row.institutionId), row.currency, row.type, row.status ?? '']
      .join(' ')
      .toLowerCase()
      .includes(needle)
  })
  const hasData = loaded && items.length > 0

  return (
    <>
      <PageHeader
        title="Ledger"
        actions={<span className="flex flex-wrap gap-2"><Link className="text-sm font-semibold text-accent-text underline" to="/reconciliation">Breaks</Link><Link className="text-sm font-semibold text-accent-text underline" to="/reconciliation/runs">Runs</Link><Link className="text-sm font-semibold text-accent-text underline" to="/ledger/corrections">Corrections</Link></span>}
      />
      <RefreshBar lastUpdated={lastUpdated} fetchMs={fetchMs} loading={loading} onRefresh={load} />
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
          <Input aria-label="Currency filter" value={currency} onChange={(e) => setParam('currency', e.target.value)} placeholder="NGN" />
        </FilterField>
        <FilterField label="Look up one account">
          <Input aria-label="Account ID lookup" value={accountId} onChange={(e) => setParam('accountId', e.target.value)} placeholder="Account ID" />
        </FilterField>
        <FilterField label=" ">
          <Button
            variant="secondary"
            size="sm"
            onPress={() => {
              setSearchParams(new URLSearchParams())
              setPageNumber(1)
            }}
          >
            Clear filters
          </Button>
        </FilterField>
      </FilterBar>
      {loaded ? (
        <MetricsRow>
          <MetricCard label="Accounts matching" value={accountId ? items.length : page.totalItems} />
          <MetricCard label="On this page" value={visibleItems.length} hint={search ? 'After search' : undefined} />
          <MetricCard label="Currencies on this page" value={new Set(items.map((r) => r.currency).filter(Boolean)).size} />
          <MetricCard label="Zero balances" value={items.filter((r) => r.availableMinor === 0).length} hint="Account exists, nothing in it" />
        </MetricsRow>
      ) : null}
      {loaded && !accountId ? (
        <p className="mb-3 text-sm text-fg-muted">
          {page.totalItems} account{page.totalItems === 1 ? '' : 's'} match these filters.
        </p>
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

      {hasData ? (
        <>
          <div className="mb-4 grid gap-4 lg:grid-cols-2">
            <BreakdownDonut title="Accounts shown by currency" rows={visibleItems} labelOf={(r) => r.currency || 'unknown'} centreLabel="shown" />
            <BreakdownDonut title="Accounts shown by type" rows={visibleItems} labelOf={(r) => (r.type || 'unknown').replace(/[-_]+/g, ' ')} centreLabel="shown" />
          </div>
          <ExportShareBar filename="ledger-accounts.csv" headers={['account','institution','currency','type','available (minor)','status']} rows={visibleItems.map((r) => [r.accountId, institutionName(r.institutionId), r.currency, r.type, r.availableMinor ?? '', r.status ?? ''])} />
          <div >
          <LedgerTable label="Ledger accounts">
            <thead>
              <tr>
                <th scope="col">Account</th>
              <th scope="col">Institution</th>
              <th scope="col">Currency</th>
              <th scope="col">Type</th>
              <th scope="col" className="num">Available balance</th>
              <th scope="col">Detail</th>
              <th scope="col">Status</th>
              </tr>
            </thead>
            <tbody>
              {visibleItems.map((row) => (
                <tr key={row.accountId}>
                  <td>
                    <span className="font-mono" title={row.accountId}>{shortId(row.accountId)}</span>
                  </td>
                  <td>{institutionName(row.institutionId)}</td>
                  <td>{row.currency}</td>
                  <td>{row.type ? row.type.replace(/[-_]+/g, ' ') : '—'}</td>
                  <td>
                    {row.availableMinor === null || row.availableMinor === undefined ? (
                      <span className="text-fg-muted">unavailable</span>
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
      <Drawer
        open={selectedAccount !== null}
        title={selectedAccount ? `${institutionName(selectedAccount.institutionId)} · ${selectedAccount.currency}` : 'Account'}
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
              { term: 'Currency', value: selectedAccount.currency || '—' },
              { term: 'Type', value: selectedAccount.type ? selectedAccount.type.replace(/[-_]+/g, ' ') : '—' },
              {
                term: 'Available balance',
                value:
                  selectedAccount.availableMinor === null || selectedAccount.availableMinor === undefined ? (
                    'unavailable'
                  ) : (
                    <Money amountMinor={selectedAccount.availableMinor} currency={selectedAccount.currency} />
                  ),
              },
              { term: 'Status', value: selectedAccount.status ? <StatusBadge status={selectedAccount.status} /> : '—' },
              { term: 'Reference', value: <span className="font-mono text-xs">{selectedAccount.accountId}</span> },
            ]}
          />
          </>
        ) : null}
      </Drawer>
    </>
  )
}
