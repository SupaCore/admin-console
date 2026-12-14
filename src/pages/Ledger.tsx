import { useCallback, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Button, Input, Table } from '@heroui/react'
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
} from '../components/ui'
import RefreshBar from '../components/RefreshBar'
import { fetchLedgerAccounts, fetchLedgerBalance, type LedgerAccount, type PageInfo } from '../api'

/**
 * A4 Ledger — accounts & balances (`/ledger`) — Phase A1.
 *
 * Calls E13 `GET /api/v1/admin/ledger/accounts` (filter by institution +
 * currency, paginated). Missing account vs zero balance are different and
 * are shown as different text:
 * - an account with `availableMinor: 0` is a real account with a zero balance;
 * - an account that does not exist never appears in the list, and a direct
 *   `?accountId=` lookup that 404s renders "No account — this account does
 *   not exist", never a zero row.
 *
 * `?accountId=` uses the E14 single-balance fallback (`GET
 * /api/v1/ledgers/{accountId}/balances`) — the only place E14 is called, and
 * only for a specific account the operator asked for.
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
              status: 'single-account lookup (E14)',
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

  const hasData = loaded && items.length > 0

  return (
    <>
      <PageHeader
        title="Ledger — accounts & balances"
        description="Accounts by institution and currency, available balance. A zero balance is an account that exists with nothing in it; a missing account is a different state and is shown as such."
      />
      <RefreshBar lastUpdated={lastUpdated} fetchMs={fetchMs} loading={loading} onRefresh={load} />
      <FilterBar>
        <FilterField label="Institution ID">
          <Input aria-label="Institution ID filter" value={institutionId} onChange={(e) => setParam('institutionId', e.target.value)} />
        </FilterField>
        <FilterField label="Currency">
          <Input aria-label="Currency filter" value={currency} onChange={(e) => setParam('currency', e.target.value)} placeholder="NGN" />
        </FilterField>
        <FilterField label="Account ID (E14 lookup)">
          <Input aria-label="Account ID lookup" value={accountId} onChange={(e) => setParam('accountId', e.target.value)} placeholder="acct_…" />
        </FilterField>
      </FilterBar>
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
          <div className="overflow-hidden rounded-[var(--radius-panel)] border border-line bg-canvas-elevated">
          <Table aria-label="Ledger accounts">
            <Table.Content>
            <Table.Header>
              <Table.Column isRowHeader>Account</Table.Column>
              <Table.Column>Institution</Table.Column>
              <Table.Column>Currency</Table.Column>
              <Table.Column>Type</Table.Column>
              <Table.Column>Available balance</Table.Column>
              <Table.Column>Status</Table.Column>
            </Table.Header>
            <Table.Body>
              {items.map((row) => (
                <Table.Row key={row.accountId}>
                  <Table.Cell>
                    <span className="font-mono">{row.accountId}</span>
                  </Table.Cell>
                  <Table.Cell>{row.institutionId}</Table.Cell>
                  <Table.Cell>{row.currency}</Table.Cell>
                  <Table.Cell>{row.type}</Table.Cell>
                  <Table.Cell>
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
                  </Table.Cell>
                  <Table.Cell>
                    {row.status ? <StatusBadge status={row.status} /> : '—'}
                  </Table.Cell>
                </Table.Row>
              ))}
            </Table.Body>
            </Table.Content>
          </Table>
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
          <p className="mt-4 text-sm text-fg-muted">
            <Link className="text-accent-text underline" to="/ledger/corrections">
              Corrections &amp; reversals
            </Link>{' '}
            — journals are immutable; a wrong journal is fixed by a controlled correction request, never by editing.
          </p>
        </>
      ) : null}
    </>
  )
}
