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
import { formatFigureValue, plainActor, plainFigureLabel, shortId, useInstitutionNames, useInstitutionOptions } from './wave5-plain'
import { ListBox, Select } from '../components/ui/Select'

/**
 * Reports & month-end close (`/reports`) — Wave 5.
 *
 * Backend-computed figures only, in plain language: a figure the
 * backend could not read shows as "unavailable", never "undefined"
 * and never a fabricated zero. The daily breakdown is a table, not
 * a dumped object. Month-end close needs two sign-offs (admin +
 * compliance officer, two different people) in the approvals queue.
 */
function currentPeriod(): string {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
}

export default function Reports() {
  const institutionName = useInstitutionNames()
  const institutionOptions = useInstitutionOptions()
  const [period, setPeriod] = useState(currentPeriod())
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
          `Month-end close requested for ${closePeriod.trim()} (request ${shortId(created.approvalId)}, ${created.status.toLowerCase()}). An admin and a compliance officer must sign off in the approvals queue. Missing sign-off blocks formal closure only, not settlement operations.`,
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

  const figureEntries = report
    ? Object.entries(report.figures ?? {}).filter(([key]) => key !== 'daily')
    : []
  const daily = report?.figures?.daily ?? []

  const downloadCsv = () => {
    if (!report) return
    const lines = ['figure,value']
    for (const [key, value] of figureEntries) {
      lines.push(`${plainFigureLabel(key)},${formatFigureValue(value).replace(/,/g, '')}`)
    }
    lines.push('', 'date,volumeMinor,completed,failed')
    for (const day of daily) {
      lines.push(`${day.date},${day.volume ?? ''},${day.completedCount ?? ''},${day.failedCount ?? ''}`)
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/csv' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `supacore-report-${period || 'period'}.csv`
    anchor.click()
    URL.revokeObjectURL(url)
  }

  return (
    <>
      <PageHeader
        title="Reports"
        description="Period figures checked against the ledger, and month-end close. A figure that cannot be read shows as unavailable — never invented."
      />
      <RefreshBar lastUpdated={lastUpdated} fetchMs={fetchMs} loading={state.status === 'loading'} onRefresh={load} />

      <FilterBar>
        <FilterField label="Period (YYYY-MM)">
          <Input aria-label="Report period" value={period} onChange={(e) => setPeriod(e.target.value)} placeholder="2026-11" />
        </FilterField>
        <FilterField label="Institution (optional)">
          {institutionOptions.length > 0 ? (
            <Select
              aria-label="Report institution"
              selectedKey={institutionId || null}
              onSelectionChange={(key) => setInstitutionId(key == null ? '' : String(key))}
            >
              <Select.Trigger>
                <Select.Value />
                <Select.Indicator />
              </Select.Trigger>
              <Select.Popover>
                <ListBox>
                  {institutionOptions.map((option) => (
                    <ListBox.Item key={option.id} id={option.id}>
                      {option.label}
                    </ListBox.Item>
                  ))}
                </ListBox>
              </Select.Popover>
            </Select>
          ) : (
            <Input aria-label="Institution ID" value={institutionId} onChange={(e) => setInstitutionId(e.target.value)} placeholder="Institution ID" />
          )}
        </FilterField>
        <FilterField label=" ">
          <Button variant="secondary" size="sm" onPress={() => setInstitutionId('')}>
            All institutions
          </Button>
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
              {period || 'Period'} report
              {institutionId ? ` — ${institutionName(institutionId)}` : ' — all institutions'}
            </Card.Title>
            <Card.Description>
              {report.from && report.to ? `${report.from} to ${report.to}. ` : ''}
              {report.figureSource ? `Figures: ${report.figureSource}.` : 'Figure source not stated by the backend.'}
            </Card.Description>
          </Card.Header>
          <Card.Content className="flex flex-col gap-3">
            {figureEntries.length === 0 ? (
              <p className="text-sm text-fg-muted">
                No figures returned for this period. A source that cannot be read is unavailable —
                never a fabricated zero.
              </p>
            ) : (
              <>
                <Table aria-label="Period report figures">
                  <Table.Content>
                  <Table.Header>
                    <Table.Column isRowHeader>Figure</Table.Column>
                    <Table.Column>Value</Table.Column>
                  </Table.Header>
                  <Table.Body>
                    {figureEntries.map(([key, value]) => (
                      <Table.Row key={key}>
                        <Table.Cell>{plainFigureLabel(key)}</Table.Cell>
                        <Table.Cell>{formatFigureValue(value)}</Table.Cell>
                      </Table.Row>
                    ))}
                  </Table.Body>
                  </Table.Content>
                </Table>
                <div>
                  <Button variant="secondary" size="sm" onPress={downloadCsv}>
                    Download CSV
                  </Button>
                </div>
              </>
            )}
            {daily.length > 0 ? (
              <>
                <p className="text-sm font-medium">Day by day</p>
                <Table aria-label="Daily report breakdown">
                  <Table.Content>
                  <Table.Header>
                    <Table.Column isRowHeader>Date</Table.Column>
                    <Table.Column>Volume (minor units)</Table.Column>
                    <Table.Column>Completed</Table.Column>
                    <Table.Column>Failed</Table.Column>
                  </Table.Header>
                  <Table.Body>
                    {daily.map((day) => (
                      <Table.Row key={day.date}>
                        <Table.Cell>{day.date}</Table.Cell>
                        <Table.Cell>{formatFigureValue(day.volume)}</Table.Cell>
                        <Table.Cell>{formatFigureValue(day.completedCount)}</Table.Cell>
                        <Table.Cell>{formatFigureValue(day.failedCount)}</Table.Cell>
                      </Table.Row>
                    ))}
                  </Table.Body>
                  </Table.Content>
                </Table>
              </>
            ) : (
              <p className="text-sm text-fg-muted">No daily breakdown returned for this period.</p>
            )}
            <p className="text-sm text-fg-muted">
              Ledger check:{' '}
              {report.ledgerReconciliation
                ? 'figures were compared with the ledger (detail in the audit trail).'
                : 'unavailable for this period.'}{' '}
              Treasury:{' '}
              {report.treasuryReports
                ? 'returned for the chosen institution.'
                : institutionId
                  ? 'unavailable.'
                  : 'choose an institution above to include treasury figures.'}
            </p>
          </Card.Content>
        </Card>
      )}

      <Card className="mb-4 border border-line bg-canvas-elevated">
        <Card.Header>
          <Card.Title>Month-end close</Card.Title>
        </Card.Header>
        <Card.Content className="flex flex-col gap-3">
          <Alert>
            <Alert.Indicator />
            <Alert.Content>
              <Alert.Title>Two distinct sign-offs required</Alert.Title>
              <Alert.Description>
                An admin and a compliance officer must both sign off — two different people, one
                slot each. Your request goes to the approvals queue; nothing closes until both
                sign-offs arrive.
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
            . A closed month can only be reopened through a correction approval.
          </p>
        </Card.Content>
      </Card>

      <Card className="mb-4 border border-line bg-canvas-elevated">
        <Card.Header>
          <Card.Title>Closed periods</Card.Title>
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
                        {(row.signatories ?? []).map((s) => `${plainActor(s.by)} (${s.role})`).join(', ') || '—'}
                      </Table.Cell>
                      <Table.Cell>{row.reconciliationSignoff ?? '—'}</Table.Cell>
                      <Table.Cell>
                        <span className="font-mono">{row.approvalId ? shortId(row.approvalId) : '—'}</span>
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
