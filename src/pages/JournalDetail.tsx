import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import {Card, Table} from '@heroui/react'
import { DataStateView, Money, PageHeader, stateForError, type DataState } from '../components/ui'
import RefreshBar from '../components/RefreshBar'
import { fetchJournal, type JournalDetail as JournalDetailData } from '../api'
import { formatLagosTime } from '../lib/money'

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
    setJournal(null)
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
        <PageHeader title="Journal detail" description={`Journal ${id ?? ''}`} />
        <RefreshBar lastUpdated={lastUpdated} fetchMs={fetchMs} loading={loading} onRefresh={load} />
        <DataStateView state={state} onRetry={load} />
      </>
    )
  }

  return (
    <>
      <PageHeader title={`Journal ${journal.journalId}`} description="Immutable ledger record — no edit UI, no edit endpoint." />
      <RefreshBar lastUpdated={lastUpdated} fetchMs={fetchMs} loading={loading} onRefresh={load} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="border border-line bg-canvas-elevated">
          <Card.Header>
            <Card.Title>Record</Card.Title>
          </Card.Header>
          <Card.Content className="flex flex-col gap-1 text-sm">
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
            <p className="mt-2 text-fg-muted">
              Journals are immutable. If this journal is wrong, request a correction at{' '}
              <Link className="text-accent-text underline" to="/ledger/corrections">
                Corrections &amp; reversals
              </Link>
              .
            </p>
          </Card.Content>
        </Card>
        <Card className="border border-line bg-canvas-elevated">
          <Card.Header>
            <Card.Title>Lines</Card.Title>
          </Card.Header>
          <Card.Content>
            {(journal.lines ?? []).length === 0 ? (
              <p className="text-sm text-fg-muted">This journal has no lines reported.</p>
            ) : (
              <div className="overflow-hidden rounded-[var(--radius-panel)] border border-line">
              <Table aria-label="Journal lines">
              <Table.Content>
                <Table.Header>
                  <Table.Column isRowHeader>Account</Table.Column>
                  <Table.Column>Side</Table.Column>
                  <Table.Column>Amount</Table.Column>
                </Table.Header>
                <Table.Body>
                  {(journal.lines ?? []).map((line, index) => (
                    <Table.Row key={`${line.accountId}-${line.side}-${index}`}>
                      <Table.Cell>
                        <span className="font-mono">{line.accountId}</span>
                      </Table.Cell>
                      <Table.Cell>{line.side}</Table.Cell>
                      <Table.Cell>
                        <Money amountMinor={line.amountMinor} currency={line.currency} />
                      </Table.Cell>
                    </Table.Row>
                  ))}
                </Table.Body>
                </Table.Content>
              </Table>
              </div>
            )}
          </Card.Content>
        </Card>
      </div>
    </>
  )
}
