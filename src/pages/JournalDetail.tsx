import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { DataStateView, MetricCard, MetricsRow, Money, PageHeader, SkeletonTable, stateForError, type DataState, LedgerSection, LedgerTable } from '../components/ui'
import RefreshBar from '../components/RefreshBar'
import { fetchJournal, type JournalDetail as JournalDetailData } from '../api'
import { formatLagosTime } from '../lib/money'
import { BreakdownDonut, CopyLinkButton, ExportCsvButton } from './waveC'
import { Button } from '@heroui/react'

/**
 * A5 Journal detail (`/ledger/journals/:id`) — Phase A1.
 *
 * Calls E17 `GET /api/v1/admin/ledger/journals/{id}`: journal lines, hash,
 * linked settlement, reversal/correction record. Immutable — there is no
 * edit UI on this page and no edit endpoint is called anywhere in this
 * phase. A correction goes through `/ledger/corrections` (E19/E21).
 */
export default function JournalDetail() {
  const { id } = useParams<{ id: string }>()
  const [state, setState] = useState<DataState>({ status: 'loading' })
  const [journal, setJournal] = useState<JournalDetailData | null>(null)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [fetchMs, setFetchMs] = useState<number | null>(null)
  const [loading, setLoading] = useState(true)

  const load = useCallback(() => {
    if (!id) {
      setState({ status: 'not-found', message: 'No journal ID in the URL.' })
      return
    }
    const started = Date.now()
    setLoading(true)
    setState({ status: 'loading' })
    fetchJournal(id)
      .then((data) => {
        setJournal(data)
        setLastUpdated(new Date())
        setFetchMs(Date.now() - started)
        setLoading(false)
        setState({ status: 'empty', title: '', description: '' })
      })
      .catch((error: unknown) => {
        setLoading(false)
        setState(stateForError(error))
      })
  }, [id])

  useEffect(() => {
    load()
  }, [load])

  if (!journal) {
    return (
      <>
        <PageHeader title="Journal detail" breadcrumbs={[{ label: 'Ledger', href: '/ledger' }, { label: id ?? 'Journal' }]} />
        <RefreshBar lastUpdated={lastUpdated} fetchMs={fetchMs} loading={loading} onRefresh={load} />
        {state.status === 'loading' ? <SkeletonTable cols={3} /> : <DataStateView state={state} onRetry={load} />}
      </>
    )
  }

  const lines = journal.lines ?? []
  // Totals are per currency: summing across currencies under the first
  // line's code would invent a number the journal never reported.
  const totalsByCurrency = [...lines.reduce((map, line) => {
    const entry = map.get(line.currency) ?? { currency: line.currency, debitMinor: 0, creditMinor: 0 }
    if (line.side.toLowerCase() === 'debit') entry.debitMinor += line.amountMinor
    else entry.creditMinor += line.amountMinor
    map.set(line.currency, entry)
    return map
  }, new Map<string, { currency: string; debitMinor: number; creditMinor: number }>()).values()]
    .sort((a, b) => a.currency.localeCompare(b.currency))
  const single = totalsByCurrency.length === 1 ? totalsByCurrency[0] : null
  const balanced = lines.length > 0 && totalsByCurrency.every((t) => t.debitMinor === t.creditMinor)

  return (
    <>
      <PageHeader
        title={`Journal ${journal.journalId}`}
        breadcrumbs={[{ label: 'Ledger', href: '/ledger' }, { label: 'Journal' }]}
        actions={
          <span className="flex flex-wrap items-center gap-2">
            <ExportCsvButton filename={`journal-${journal.journalId}.csv`} headers={['journal','account','side','amount (minor)','currency','hash','settlement','created']} rows={lines.map((l) => [journal.journalId, l.accountId, l.side, l.amountMinor, l.currency, journal.hash ?? '', journal.settlementId ?? '', journal.createdAt ?? ''])} label="Export CSV" />
            <Button variant="secondary" size="sm" onPress={() => {
              const blob = new Blob([JSON.stringify(journal, null, 2)], { type: 'application/json' })
              const url = URL.createObjectURL(blob)
              const a = document.createElement('a')
              a.href = url
              a.download = `journal-${journal.journalId}.json`
              a.click()
              window.setTimeout(() => URL.revokeObjectURL(url), 0)
            }}>Export JSON</Button>
            <CopyLinkButton />
          </span>
        }
      />
      <RefreshBar lastUpdated={lastUpdated} fetchMs={fetchMs} loading={loading} onRefresh={load} />
      <MetricsRow>
        <MetricCard label="Lines" value={lines.length} />
        <MetricCard
          label="Debits"
          value={single ? <Money amountMinor={single.debitMinor} currency={single.currency} /> : totalsByCurrency.length === 0 ? '—' : `${totalsByCurrency.length} currencies`}
          hint={single ? undefined : totalsByCurrency.length > 1 ? 'Per-currency totals below' : undefined}
        />
        <MetricCard
          label="Credits"
          value={single ? <Money amountMinor={single.creditMinor} currency={single.currency} /> : totalsByCurrency.length === 0 ? '—' : `${totalsByCurrency.length} currencies`}
          hint={single ? undefined : totalsByCurrency.length > 1 ? 'Per-currency totals below' : undefined}
        />
        <MetricCard label="Balanced" value={lines.length === 0 ? '—' : balanced ? 'Yes' : 'No'} hint={lines.length && !balanced ? 'Debits and credits differ in at least one currency' : undefined} />
      </MetricsRow>
      {totalsByCurrency.length > 1 || (lines.length > 0 && !balanced) ? (
        <div className="mb-4">
          <LedgerTable label="Debit and credit totals by currency">
            <thead>
              <tr>
                <th scope="col">Currency</th>
                <th scope="col" className="num">Total debits</th>
                <th scope="col" className="num">Total credits</th>
                <th scope="col">Check</th>
              </tr>
            </thead>
            <tbody>
              {totalsByCurrency.map((t) => (
                <tr key={t.currency}>
                  <td>{t.currency}</td>
                  <td><Money amountMinor={t.debitMinor} currency={t.currency} /></td>
                  <td><Money amountMinor={t.creditMinor} currency={t.currency} /></td>
                  <td>
                    {t.debitMinor === t.creditMinor ? (
                      'Balanced'
                    ) : (
                      <span className="text-danger-text">
                        Out by <Money amountMinor={Math.abs(t.debitMinor - t.creditMinor)} currency={t.currency} />
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </LedgerTable>
        </div>
      ) : null}
      <div className="mb-4 grid gap-4 lg:grid-cols-2">
        <BreakdownDonut title="Lines by side" rows={lines} labelOf={(l) => l.side.toLowerCase()} centreLabel="lines" />
        <BreakdownDonut title="Lines by currency" rows={lines} labelOf={(l) => l.currency} centreLabel="lines" />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <LedgerSection title={<>Record</>}>
<div className="flex flex-col gap-1 text-sm">
            <p>
              Hash: {journal.hash ? <span className="font-mono break-all">{journal.hash}</span> : 'not reported'}
            </p>
            <p>Created: {formatLagosTime(journal.createdAt) ?? '—'}</p>
            <p>
              Linked settlement:{' '}
              {journal.settlementId ? (
                <Link className="font-mono text-accent-text underline" to={`/settlements/${encodeURIComponent(journal.settlementId)}`}>
                  {journal.settlementId}
                </Link>
              ) : (
                'not reported'
              )}
            </p>
            <p>
              Reversal of journal:{' '}
              {journal.reversalOfJournalId ? (
                <Link className="font-mono text-accent-text underline" to={`/ledger/journals/${encodeURIComponent(journal.reversalOfJournalId)}`}>
                  {journal.reversalOfJournalId}
                </Link>
              ) : (
                '—'
              )}
            </p>
            <p>
              Compensating journal:{' '}
              {journal.compensatingJournalId ? (
                <Link className="font-mono text-accent-text underline" to={`/ledger/journals/${encodeURIComponent(journal.compensatingJournalId)}`}>
                  {journal.compensatingJournalId}
                </Link>
              ) : (
                '—'
              )}
            </p>
            <p className="mt-2">
              <Link className="font-semibold text-accent-text underline" to="/ledger/corrections">Request a correction</Link>
              {' · '}
              <Link className="font-semibold text-accent-text underline" to="/reconciliation">Reconciliation breaks</Link>
            </p>
          </div>
        </LedgerSection>
        <LedgerSection title={<>Lines</>}>
<div>
            {(journal.lines ?? []).length === 0 ? (
              <p className="text-sm text-fg-muted">This journal has no lines reported.</p>
            ) : (
              <div>
              <LedgerTable label="Journal lines">
                <thead>
                  <tr>
                    <th scope="col">Account</th>
                  <th scope="col">Side</th>
                  <th scope="col">Ledger currency</th>
                  <th scope="col" className="num">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {(journal.lines ?? []).map((line, index) => (
                    <tr key={`${line.accountId}-${line.side}-${index}`}>
                      <td>
                        <Link
                          className="font-mono text-accent-text underline"
                          title={line.accountId}
                          to={`/ledger?accountId=${encodeURIComponent(line.accountId)}`}
                        >
                          {line.accountId.length > 12 ? `${line.accountId.slice(0, 8)}…` : line.accountId}
                        </Link>
                      </td>
                      <td>{line.side.toLowerCase() === 'debit' ? 'Debit' : line.side.toLowerCase() === 'credit' ? 'Credit' : line.side}</td>
                      <td>{line.currency}</td>
                      <td>
                        <Money amountMinor={line.amountMinor} currency={line.currency} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </LedgerTable>
              </div>
            )}
          </div>
        </LedgerSection>
      </div>
    </>
  )
}
