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
import { shortId, useInstitutionNames } from './wave5-plain'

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

  const hasData = loaded && items.length > 0

  return (
    <>
      <PageHeader
        title="Ledger"
        description="Accounts and available balances by institution and currency. A zero balance means the account exists with nothing in it — different from an account that does not exist."
      />
      <RefreshBar lastUpdated={lastUpdated} fetchMs={fetchMs} loading={loading} onRefresh={load} />
      <FilterBar>
        <FilterField label="Institution">
          <Input aria-label="Institution ID filter" placeholder="Institution ID" value={institutionId} onChange={(e) => setParam('institutionId', e.target.value)} />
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
                    <span className="font-mono" title={row.accountId}>{shortId(row.accountId)}</span>
                  </Table.Cell>
                  <Table.Cell>{institutionName(row.institutionId)}</Table.Cell>
                  <Table.Cell>{row.currency}</Table.Cell>
                  <Table.Cell>{row.type ? row.type.replace(/[-_]+/g, ' ') : '—'}</Table.Cell>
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
