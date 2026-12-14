import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Alert, Button, Card, Input, Table } from '@heroui/react'
import {
  DataStateView,
  FilterBar,
  FilterField,
  PageHeader,
  PaginationControls,
  SkeletonTable,
  stateForError,
  type DataState,
} from '../components/ui'
import RefreshBar from '../components/RefreshBar'
import {
  fetchMonthEndList,
  fetchReport,
  newIdempotencyKey,
  requestMonthEndClose,
  type MonthEndClose,
  type PageInfo,
  type PeriodReport,
} from '../api'
import { formatLagosTime } from '../lib/money'

/**
 * A21 Reporting & statements (`/reports`) — Phase A4.
 *
 * Period reports + month-end close: backend-computed figures ONLY. A source
 * that cannot be read is null + `meta.unavailable` — figures are never
 * invented from a missing source. The treasury leg needs `institutionId`.
 *
 * Month-end close (E101) is dual control + compliance sign-off: it creates
 * a PENDING approval (E22, action `month-end.close`, 202). Sign-off needs
 * founder/CTO (admin) + Compliance Officer — two distinct sign-offs, one
 * user fills only one slot. Missing sign-off blocks formal closure only,
 * not unrelated settlement operations (D-14). Correction-after-close reopen
 * is a documented trailing hook — NOT implemented.
 */
export default function Reports() {
  const [period, setPeriod] = useState('')
  const [institutionId, setInstitutionId] = useState('')
  const [state, setState] = useState<DataState>({ status: 'loading' })
  const [report, setReport] = useState<PeriodReport | null>(null)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [fetchMs, setFetchMs] = useState<number | null>(null)

  const load = useCallback(() => {
    const started = Date.now()
    setState({ status: 'loading' })
    fetchReport({ period: period || undefined, institutionId: institutionId || undefined })
      .then((result) => {
        setReport(result)
        setLastUpdated(new Date())
        setFetchMs(Date.now() - started)
        setState({ status: 'empty', title: '', description: '' })
      })
      .catch((error: unknown) => {
        setState(stateForError(error))
      })
  }, [period, institutionId])

  useEffect(() => {
    load()
  }, [load])

  // Month-end close (E101) — dual control + compliance sign-off.
  const [closePeriod, setClosePeriod] = useState('')
  const [closeState, setCloseState] = useState<DataState | null>(null)
  const [closeResult, setCloseResult] = useState<string | null>(null)

  const submitClose = () => {
    if (!closePeriod.trim()) {
      setCloseState({ status: 'error', message: 'A period (YYYY-MM) is required.' })
      return
    }
    setCloseState({ status: 'loading' })
    requestMonthEndClose({ period: closePeriod.trim() }, { idempotencyKey: newIdempotencyKey() })
      .then((created) => {
        setCloseResult(
          `Month-end close requested for ${closePeriod.trim()} (approval ${created.approvalId}). Status: ${created.status} — needs founder/CTO (admin) + Compliance Officer sign-off from two different people in the approvals queue. Missing sign-off blocks formal closure only, not unrelated settlement operations.`,
        )
        setCloseState(null)
        setClosePeriod('')
        loadMonthEnds()
      })
      .catch((error: unknown) => {
        setCloseState(stateForError(error))
      })
  }

  // Closed periods (E102).
  const [closed, setClosed] = useState<MonthEndClose[]>([])
  const [closedPage, setClosedPage] = useState<PageInfo>({ page: 1, pageSize: 25, totalItems: 0, totalPages: 0 })
  const [closedPageNumber, setClosedPageNumber] = useState(1)
  const [closedPageSize, setClosedPageSize] = useState(25)
  const [closedState, setClosedState] = useState<DataState>({ status: 'loading' })
  const [closedLoaded, setClosedLoaded] = useState(false)

  const loadMonthEnds = useCallback(() => {
    setClosedState({ status: 'loading' })
    setClosedLoaded(false)
    fetchMonthEndList({ page: closedPageNumber, pageSize: closedPageSize })
      .then((result) => {
        setClosed(result.items)
        setClosedPage(result.page)
        setClosedLoaded(true)
        if (result.items.length === 0) {
          setClosedState({
            status: 'empty',
            title: 'No closed periods',
            description: 'No month-end close has been completed yet.',
          })
        } else {
          setClosedState({ status: 'empty', title: '', description: '' })
        }
      })
      .catch((error: unknown) => {
        setClosedState(stateForError(error))
      })
  }, [closedPageNumber, closedPageSize])

  useEffect(() => {
    loadMonthEnds()
  }, [loadMonthEnds])

  const figureEntries = report ? Object.entries(report.figures ?? {}) : []

  return (
    <>
      <PageHeader
        title="Reporting & statements"
        description="Period reports and month-end close: backend-computed figures only, reconciliation sign-off state, export. Figures are never invented from a missing source."
      />
      <RefreshBar lastUpdated={lastUpdated} fetchMs={fetchMs} loading={state.status === 'loading'} onRefresh={load} />

      <FilterBar>
        <FilterField label="Period (YYYY-MM)">
          <Input aria-label="Report period" value={period} onChange={(e) => setPeriod(e.target.value)} placeholder="2026-11" />
        </FilterField>
        <FilterField label="Institution ID">
          <Input aria-label="Institution ID" value={institutionId} onChange={(e) => setInstitutionId(e.target.value)} placeholder="institution id" />
        </FilterField>
      </FilterBar>

      {state.status === 'error' ||
      state.status === 'forbidden' ||
      state.status === 'not-found' ||
      state.status === 'unavailable' ||
      state.status === 'not-configured' ? (
        <DataStateView state={state} onRetry={load} />
      ) : state.status === 'loading' ? (
        <SkeletonTable cols={3} rows={6} />
      ) : report === null ? (
        <DataStateView state={state} onRetry={load} />
      ) : (
        <Card className="mb-4 border border-line bg-canvas-elevated">
          <Card.Header>
            <Card.Title>
              Period report {report.period ?? [report.from, report.to].filter(Boolean).join(' to ') ?? '—'}
            </Card.Title>
          </Card.Header>
          <Card.Content className="flex flex-col gap-3">
            {figureEntries.length === 0 ? (
              <p className="text-sm text-fg-muted">
                No figures returned for this period — a source that cannot be read is null, never a
                fabricated zero. Set a period above, or an institution ID for the treasury leg.
              </p>
            ) : (
              <Table aria-label="Period report figures">
                <Table.Content>
                <Table.Header>
                  <Table.Column isRowHeader>Figure</Table.Column>
                  <Table.Column>Value</Table.Column>
                  <Table.Column>Source</Table.Column>
                </Table.Header>
                <Table.Body>
                  {figureEntries.map(([key, value]) => (
                    <Table.Row key={key}>
                      <Table.Cell>
                        <span className="font-mono">{key}</span>
                      </Table.Cell>
                      <Table.Cell>{value === null || value === undefined ? 'unavailable' : String(value)}</Table.Cell>
                      <Table.Cell>{report.figureSources?.[key] ?? 'unavailable'}</Table.Cell>
                    </Table.Row>
                  ))}
                </Table.Body>
                </Table.Content>
              </Table>
            )}
            <p className="text-sm text-fg-muted">
              Reconciliation: {report.reconciliation ? 'returned (see audit trail for detail)' : 'unavailable'}.
              Treasury: {report.treasury ? 'returned' : 'unavailable — the treasury leg needs an institution ID'}.
            </p>
          </Card.Content>
        </Card>
      )}

      <Card className="mb-4 border border-line bg-canvas-elevated">
        <Card.Header>
          <Card.Title>Month-end close (dual control + compliance sign-off)</Card.Title>
        </Card.Header>
        <Card.Content className="flex flex-col gap-3">
          <Alert>
            <Alert.Indicator />
            <Alert.Content>
              <Alert.Title>Two distinct sign-offs required</Alert.Title>
              <Alert.Description>
                Founder/CTO (admin) + Compliance Officer, two different people — one user fills
                only one slot. This creates a pending approval (E22, action `month-end.close`).
                Figures are caller-supplied (prepared by finance) or computed from the analytics
                daily series + reconciliation summary for the period, with sources named in the
                record. A fresh Idempotency-Key is generated for each submission.
              </Alert.Description>
            </Alert.Content>
          </Alert>
          <label className="flex max-w-xs flex-col gap-1 text-sm text-fg-muted">
            Period (YYYY-MM)
            <Input aria-label="Month-end close period" value={closePeriod} onChange={(e) => setClosePeriod(e.target.value)} placeholder="2026-11" />
          </label>
          <div>
            <Button variant="primary" size="sm" onPress={submitClose}>
              Request month-end close
            </Button>
          </div>
          {closeState ? <DataStateView state={closeState} /> : null}
          {closeResult ? <p className="text-sm text-fg">{closeResult}</p> : null}
          <p className="text-sm text-fg-muted">
            Sign-off happens in the{' '}
            <Link className="text-accent underline" to="/approvals">
              approvals queue
            </Link>
            . Correction-after-close reopen is a documented trailing hook — not implemented.
          </p>
        </Card.Content>
      </Card>

      <Card className="mb-4 border border-line bg-canvas-elevated">
        <Card.Header>
          <Card.Title>Closed periods (E102 — newest first)</Card.Title>
        </Card.Header>
        <Card.Content className="flex flex-col gap-3">
          {closedState.status === 'loading' || !closedLoaded ? (
            <DataStateView state={closedState} onRetry={loadMonthEnds} />
          ) : closed.length === 0 ? (
            <DataStateView state={closedState} onRetry={loadMonthEnds} />
          ) : (
            <>
              <Table aria-label="Closed month-end periods">
                <Table.Content>
                <Table.Header>
                  <Table.Column isRowHeader>Period</Table.Column>
                  <Table.Column>Signatories</Table.Column>
                  <Table.Column>Reconciliation sign-off</Table.Column>
                  <Table.Column>Approval</Table.Column>
                  <Table.Column>Closed</Table.Column>
                </Table.Header>
                <Table.Body>
                  {closed.map((row) => (
                    <Table.Row key={row.period}>
                      <Table.Cell>
                        <span className="font-mono">{row.period}</span>
                      </Table.Cell>
                      <Table.Cell>
                        {(row.signatories ?? []).map((s) => `${s.by} (${s.role})`).join(', ') || '—'}
                      </Table.Cell>
                      <Table.Cell>{row.reconciliationSignoff ?? '—'}</Table.Cell>
                      <Table.Cell>
                        <span className="font-mono">{row.approvalId ?? '—'}</span>
                      </Table.Cell>
                      <Table.Cell>{formatLagosTime(row.closedAt) ?? '—'}</Table.Cell>
                    </Table.Row>
                  ))}
                </Table.Body>
                </Table.Content>
              </Table>
              <PaginationControls
                page={closedPage}
                onPageChange={(next) => setClosedPageNumber(next)}
                onPageSizeChange={(size) => {
                  setClosedPageSize(size)
                  setClosedPageNumber(1)
                }}
              />
            </>
          )}
        </Card.Content>
      </Card>
    </>
  )
}
