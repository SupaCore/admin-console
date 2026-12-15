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
  const debitMinor = lines.filter((l) => l.side.toLowerCase() === 'debit').reduce((sum, l) => sum + l.amountMinor, 0)
  const creditMinor = lines.filter((l) => l.side.toLowerCase() === 'credit').reduce((sum, l) => sum + l.amountMinor, 0)
  const lineCurrency = lines[0]?.currency ?? 'NGN'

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
        <MetricCard label="Debits" value={<Money amountMinor={debitMinor} currency={lineCurrency} />} />
        <MetricCard label="Credits" value={<Money amountMinor={creditMinor} currency={lineCurrency} />} />
        <MetricCard label="Balanced" value={lines.length === 0 ? '—' : debitMinor === creditMinor ? 'Yes' : 'No'} hint={lines.length && debitMinor !== creditMinor ? 'Debits and credits differ' : undefined} />
      </MetricsRow>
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
                  <th scope="col" className="num">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {(journal.lines ?? []).map((line, index) => (
                    <tr key={`${line.accountId}-${line.side}-${index}`}>
                      <td>
                        <span className="font-mono">{line.accountId}</span>
                      </td>
                      <td>{line.side}</td>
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
