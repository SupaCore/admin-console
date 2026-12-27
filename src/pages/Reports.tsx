import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button, Input } from '@heroui/react'
import {
  DataStateView,
  FilterBar,
  FilterField,
  PageHeader,
  PaginationControls,
  SkeletonTable,
  stateForError,
  type DataState,
  LedgerSection,
  LedgerTable,
  MetricCard,
  MetricsRow,
} from '../components/ui'
import { RoleGate } from '../auth/session-context'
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
import { formatLagosTime, formatMinor } from '../lib/money'
import { collapseReportFigures, formatFigureValue, plainActor, plainFigureLabel, useInstitutionNames, useInstitutionOptions, cleanText } from './wave5-plain'
import { ListBox, Select } from '../components/ui/Select'
import { canonicalLabel } from '../lib/labels'

function plainPerson(value: string | null | undefined): string {
  const name = plainActor(value).replace(/ \(ref [^)]+\)$/, '')
  return /^[a-z]+(?:[-_][a-z0-9]+)+$/.test(name) ? canonicalLabel(name) : name
}
function plainRole(role: string): string {
  const key = role.trim().toLowerCase().replace(/^role[_:-]/, '')
  const known: Record<string,string> = { admin:'Admin', super_admin:'Super admin', compliance_officer:'Compliance officer', read_only:'Read-only', signatory:'Signatory' }
  return known[key] ?? canonicalLabel(key, 'Role not reported')
}
function plainFigureText(value: unknown): string {
  const text = formatFigureValue(value)
  if (text === 'unavailable') return 'Not reported'
  if (/^[a-z]+(?:[_-][a-z0-9]+)+$/i.test(text)) return canonicalLabel(text.toLowerCase())
  return text.replace(/\b[a-z]+(?:_[a-z]+)+\b/g, (t) => t.replace(/_/g, ' '))
}
function plainSource(value: string | null | undefined): string {
  const text = cleanText(value); if (!text) return ''
  const known: Record<string,string> = { ledger:'Ledger', analytics:'Analytics', analytics_service:'Analytics', settlement_engine:'Settlements' }
  return known[text.toLowerCase()] ?? canonicalLabel(text.toLowerCase())
}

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

function periodError(value: string, opts: { allowCurrent: boolean }): string | null {
  const v = value.trim()
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(v)) return 'Enter a period as YYYY-MM (month 01–12).'
  const now = currentPeriod()
  if (v > now) return 'That period is in the future — reports and month-end close only cover months that have started.'
  if (!opts.allowCurrent && v === now) return 'The current month has not ended yet — month-end close is for a finished month.'
  return null
}

type Signatory = { by: string; role: string; at?: string }

/** Signatories from details, legacy objects, legacy "id (role)"
 * strings, or signOffState — never "System (undefined)". */
function signatoriesOf(row: MonthEndClose): Signatory[] {
  if (row.signatoryDetails?.length) return row.signatoryDetails.map((s) => ({ by: cleanText(s.by) ?? 'Name not reported', role: cleanText(s.role) ?? 'role not reported', at: s.at }))
  const out: Signatory[] = []
  for (const s of row.signatories ?? []) {
    if (typeof s === 'string') {
      const m = s.match(/^(.*) \(([^)]+)\)$/)
      out.push(m ? { by: cleanText(m[1]) ?? 'Name not reported', role: cleanText(m[2]) ?? 'role not reported' } : { by: cleanText(s) ?? 'Name not reported', role: 'signatory' })
    } else if (s?.by) {
      out.push(s)
    }
  }
  if (out.length === 0 && row.signOffState) {
    for (const [role, v] of Object.entries(row.signOffState)) {
      if (v?.by) out.push({ by: v.by, role, at: v.at })
    }
  }
  return out
}

function reconciliationSignoffOf(row: MonthEndClose): string {
  const raw = cleanText(row.reconciliationSignoff)
  if (raw) return /^\S+$/.test(raw) ? canonicalLabel(raw) : raw.replace(/\b[a-z]+(?:_[a-z]+)+\b/g, (w) => w.replace(/_/g, ' '))
  const comp = signatoriesOf(row).find((s) => s.role.toLowerCase().includes('compliance'))
  return comp ? `${plainPerson(comp.by)} (${plainRole(comp.role)})` : 'Not recorded'
}

export default function Reports() {
  const rawInstitutionName = useInstitutionNames()
  const institutionName = (id: string | null | undefined) => rawInstitutionName(id).replace(/ \(ref [^)]+\)$/, '')
  const institutionOptions = useInstitutionOptions()
  const [period, setPeriod] = useState(currentPeriod())
  const [institutionId, setInstitutionId] = useState('')
  const [state, setState] = useState<DataState>({ status: 'loading' })
  const [report, setReport] = useState<PeriodReport | null>(null)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [fetchMs, setFetchMs] = useState<number | null>(null)

  const reportPeriodError = periodError(period, { allowCurrent: true })
  const load = useCallback(() => {
    if (periodError(period, { allowCurrent: true })) {
      setReport(null)
      setState({ status: 'empty', title: 'Choose a valid period', description: periodError(period, { allowCurrent: true }) ?? '' })
      return
    }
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

  const closePeriodError = closePeriod.trim() ? periodError(closePeriod, { allowCurrent: false }) : 'A period (YYYY-MM) is required.'
  const submitClose = () => {
    if (closePeriodError) {
      setCloseState({ status: 'error', message: closePeriodError })
      return
    }
    setCloseState({ status: 'loading' })
    requestMonthEndClose({ period: closePeriod.trim() }, { idempotencyKey: newIdempotencyKey() })
      .then((created) => {
        setCloseResult(
          `Month-end close requested for ${closePeriod.trim()} (${canonicalLabel(created.status.toLowerCase())}). An admin and a compliance officer must sign off.`,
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
        setClosed([...new Map(result.items.map((row) => [`${row.period}|${row.approvalId ?? ''}|${row.closedAt ?? ''}`, row])).values()])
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

  const rawFigureEntries = report
    ? Object.entries(report.figures ?? {}).filter(
        ([key, value]) =>
          ![
            'daily', 'currency', 'volumeByCurrency', 'generatedAt', 'period',
            'institutionId', 'figureSource', 'source', 'kpis', 'dailyTotals',
            'definitions', 'volumeByCurrencyDetail', 'dailySource',
            'currencyLabel', 'currencyKnown',
          ].includes(key) &&
          (typeof value === 'number' || typeof value === 'string'),
      )
    : []
  const allDaily = report?.figures?.daily ?? []
  const today = new Date().toISOString().slice(0, 10)
  const dailyInRange = allDaily.filter(
    (d) =>
      /^\d{4}-\d{2}-\d{2}$/.test(String(d.date)) &&
      String(d.date) <= today &&
      (!/^\d{4}-\d{2}$/.test(period) || String(d.date).startsWith(period)),
  )
  const droppedDaily = allDaily.length - dailyInRange.length
  // Duplicate dates are merged (summed) so a day never repeats.
  const daily = [...dailyInRange.reduce((byDate, day) => {
    const existing = byDate.get(day.date)
    if (!existing) { byDate.set(day.date, { ...day }); return byDate }
    // An exact repeat of the same day is a duplicate row, not
    // extra activity — drop it instead of doubling the day.
    const exact =
      (existing.volume ?? 0) === (day.volume ?? 0) &&
      (existing.completedCount ?? existing.success ?? 0) === (day.completedCount ?? day.success ?? 0) &&
      (existing.failedCount ?? existing.failed ?? 0) === (day.failedCount ?? day.failed ?? 0)
    if (exact) return byDate
    existing.volume = (existing.volume ?? 0) + (day.volume ?? 0)
    existing.completedCount = (existing.completedCount ?? existing.success ?? 0) + (day.completedCount ?? day.success ?? 0)
    existing.failedCount = (existing.failedCount ?? existing.failed ?? 0) + (day.failedCount ?? day.failed ?? 0)
    return byDate
  }, new Map<string, (typeof dailyInRange)[number]>()).values()].sort((a, b) => a.date.localeCompare(b.date))
  const mergedDaily = dailyInRange.length - daily.length
  // One row per plain figure: backend synonyms (settlements /
  // settlementCount, totalVolume / totalVolumeMinor, days /
  // daysWithActivity) must not repeat the same figure, and
  // "Days with activity" is the daily table's day count — the
  // same single figure as the metric card above.
  const num = (value: unknown): number =>
    typeof value === 'number' && Number.isFinite(value)
      ? value
      : typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))
        ? Number(value)
        : 0
  const dayCompleted = (day: (typeof daily)[number]) => num(day.completedCount ?? day.success)
  const dayFailed = (day: (typeof daily)[number]) => num(day.failedCount ?? day.failed)
  const dayOther = (day: (typeof daily)[number]) => {
    const other = (day as { other?: unknown }).other
    if (typeof other === 'number' && Number.isFinite(other)) return other
    // Derive from the day's own count when the backend sent one:
    // other = settlements that day - completed - failed.
    return Math.max(0, num(day.count) - dayCompleted(day) - dayFailed(day))
  }
  const daysWithActivity = daily.filter(
    (day) => num(day.count) > 0 || dayCompleted(day) > 0 || dayFailed(day) > 0 || num(day.volume) !== 0,
  ).length
  const dailyTotals = {
    volume: daily.reduce((sum, day) => sum + num(day.volume), 0),
    completed: daily.reduce((sum, day) => sum + dayCompleted(day), 0),
    failed: daily.reduce((sum, day) => sum + dayFailed(day), 0),
    other: daily.reduce((sum, day) => sum + dayOther(day), 0),
  }
  const figureEntries = collapseReportFigures(rawFigureEntries, daysWithActivity)
  const currency = report?.figures?.currency
  const volumeByCurrency = report?.figures?.volumeByCurrency ?? null
  const formatVolume = (minor: unknown): string => {
    if (typeof minor !== 'number') return formatFigureValue(minor)
    if (currency && currency !== 'MIXED') return formatMinor(minor, currency) ?? 'Not reported'
    if (volumeByCurrency && Object.keys(volumeByCurrency).length > 0) {
      return Object.entries(volumeByCurrency)
        .map(([cur, v]) => formatMinor(v, cur.toUpperCase()) ?? `${typeof v === 'number' ? v.toLocaleString('en-GB') : 'Amount'} smallest currency units · currency not reported`)
        .join(' · ')
    }
    return `${minor.toLocaleString('en-GB')} smallest currency units · currency not reported`
  }
  // A day's volume must be that day's — never the whole period's
  // currency split repeated on every row.
  const formatDayVolume = (day: (typeof daily)[number]): string => {
    if (day.volumeByCurrency && Object.keys(day.volumeByCurrency).length > 0) {
      return Object.entries(day.volumeByCurrency)
        .map(([cur, v]) => formatMinor(v, cur.toUpperCase()) ?? `${typeof v === 'number' ? v.toLocaleString('en-GB') : 'Amount'} smallest currency units · currency not reported`)
        .join(' · ')
    }
    if (day.currency && day.currency.toUpperCase() !== 'MIXED') {
      return formatMinor(day.volume, day.currency) ?? 'Not reported'
    }
    if (currency && currency !== 'MIXED') return formatMinor(day.volume, currency) ?? 'Not reported'
    if (typeof day.volume !== 'number') return 'Not reported'
    return `${day.volume.toLocaleString('en-GB')} smallest currency units · mixed currencies, split not reported for this day`
  }
  // Both volume keys are minor units: money-format either one
  // (the collapsed row may carry totalVolumeMinor alone).
  const figureValue = (key: string, value: unknown): string =>
    key === 'totalVolume' || key === 'totalVolumeMinor'
      ? formatVolume(value)
      : plainFigureText(value)

  const downloadCsv = () => {
    if (!report) return
    const lines = ['figure,value']
    for (const [key, value] of figureEntries) {
      lines.push(`${plainFigureLabel(key)},${figureValue(key, value).replace(/,/g, '')}`)
    }
    lines.push('', 'date,volume,completed,failed,other')
    for (const day of daily) {
      lines.push(`${day.date},${formatDayVolume(day).replace(/,/g, '')},${day.completedCount ?? day.success ?? ''},${day.failedCount ?? day.failed ?? ''},${dayOther(day)}`)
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
      />
      <RefreshBar lastUpdated={lastUpdated} fetchMs={fetchMs} loading={state.status === 'loading'} onRefresh={load} />
      <MetricsRow>
        <MetricCard label="Period" value={period || 'Not reported'} hint={`${period === currentPeriod() ? 'Month to date · ' : ''}${institutionId ? institutionName(institutionId) : 'All institutions'}`} />
        <MetricCard label="Figures shown" value={report ? figureEntries.length : '—'} />
        <MetricCard label="Days with activity" value={report ? daysWithActivity : '—'} hint={report ? `of ${daily.length} elapsed days shown` : undefined} />
        <MetricCard label="Closed periods" value={closedLoaded ? closedPage.totalItems : '—'} hint="All pages" />
      </MetricsRow>

      <FilterBar>
        <FilterField label="Period (YYYY-MM) *">
          <Input aria-label="Report period" type="month" max={currentPeriod()} value={period} onChange={(e) => setPeriod(e.target.value)} placeholder="YYYY-MM" />
          {reportPeriodError ? <span className="block text-sm text-danger-text">{reportPeriodError}</span> : null}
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
                    <ListBox.Item key={option.id} id={option.id} textValue={option.label}>
                      {option.label}
                    </ListBox.Item>
                  ))}
                </ListBox>
              </Select.Popover>
            </Select>
          ) : (
            <Input aria-label="Institution ID" value={institutionId} onChange={(e) => setInstitutionId(e.target.value)} placeholder="Institution reference" />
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
        <LedgerSection className="mb-4" title={<>{period || 'Period'} report
              {institutionId ? ` — ${institutionName(institutionId)}` : ' — all institutions'}</>}>
<p className="mb-3 text-sm text-fg-muted">
              {report.from && report.to ? `${report.from} to ${report.to}` : ''}
              {cleanText(report.figureSource) ? ` · Source: ${plainSource(report.figureSource)}` : ''}
              {(() => {
                const mismatch = (report.unavailable ?? []).some((u) => /mismatch|disagree/i.test(String(u)))
                const detail = typeof report.ledgerReconciliation?.detail === 'string' ? cleanText(report.ledgerReconciliation.detail) : null
                if (detail) return ` · Ledger check: ${detail}`
                if (mismatch) return ' · Ledger mismatch — the figures shown come from the ledger.'
                if ((report.unavailable ?? []).length > 0) return ' · Some figures could not be read.'
                return ''
              })()}
            </p>
<div className="grid items-start gap-4 grid-12 lg:grid-12-2">
            <div className="flex flex-col gap-3">
            {figureEntries.length === 0 ? (
              <p className="text-sm text-fg-muted">
No figures returned for this period.
              </p>
            ) : (
              <>
                <LedgerTable label="Period report figures" className="[&_td]:py-2 [&_th]:py-2">
                  <thead>
<tr>
                    <th scope="col">Figure</th>
                    <th scope="col">Value</th>
                  </tr>
</thead>
                  <tbody>
                    {figureEntries.map(([key, value]) => (
                      <tr key={key}>
                        <td>{plainFigureLabel(key)}</td>
                        <td>{figureValue(key, value)}</td>
                      </tr>
                    ))}
                  </tbody>
                </LedgerTable>
                {(() => {
                  const settlements = num(report?.figures?.settlements)
                  const succeeded = num(report?.figures?.succeeded)
                  const failed = num(report?.figures?.failed)
                  const other = num(report?.figures?.other)
                  if (!report?.figures || report.figures.settlements == null) return null
                  const parts = succeeded + failed + other
                  return (
                    <p className="text-sm text-fg-muted">
                      {settlements.toLocaleString('en-GB')} settlements = {succeeded.toLocaleString('en-GB')} succeeded +{' '}
                      {failed.toLocaleString('en-GB')} failed + {other.toLocaleString('en-GB')} other
                      {parts === settlements ? '.' : ` — the parts add to ${parts.toLocaleString('en-GB')}, so the backend figures do not reconcile.`}{' '}
                      These figures cover settlements created in {period}; Overview counts every settlement to
                      date, so the two totals match only when all settlements fall in this period.
                    </p>
                  )
                })()}
                <div>
                  <Button variant="secondary" size="sm" onPress={downloadCsv}>
                    Download CSV
                  </Button>
                </div>
              </>
            )}
            </div>
            <div className="flex flex-col gap-3">
            {droppedDaily > 0 ? <p className="text-sm text-fg-muted">{droppedDaily} future/invalid daily row{droppedDaily === 1 ? '' : 's'} not counted.</p> : null}
            {mergedDaily > 0 ? <p className="text-sm text-fg-muted">{mergedDaily} duplicate daily row{mergedDaily === 1 ? '' : 's'} merged.</p> : null}
            {daily.length > 0 ? (
              <>
                <p className="text-sm font-medium">Day by day</p>
                <LedgerTable label="Daily report breakdown" className="[&_td]:py-2 [&_th]:py-2">
                  <thead>
<tr>
                    <th scope="col">Date</th>
                    <th scope="col" className="num">Volume{currency && currency.toUpperCase() !== 'MIXED' ? ` (${currency.trim().toUpperCase()})` : ''}</th>
                    <th scope="col">Completed</th>
                    <th scope="col">Failed</th>
                    <th scope="col">Other</th>
                  </tr>
</thead>
                  <tbody>
                    {daily.map((day) => (
                      <tr key={day.date}>
                        <td>{day.date}</td>
                        <td>{formatDayVolume(day)}</td>
                        <td>{plainFigureText(day.completedCount ?? day.success)}</td>
                        <td>{plainFigureText(day.failedCount ?? day.failed)}</td>
                        <td>{dayOther(day).toLocaleString('en-GB')}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td>Total</td>
                      <td>{formatVolume(dailyTotals.volume)}</td>
                      <td>{dailyTotals.completed.toLocaleString('en-GB')}</td>
                      <td>{dailyTotals.failed.toLocaleString('en-GB')}</td>
                      <td>{dailyTotals.other.toLocaleString('en-GB')}</td>
                    </tr>
                  </tfoot>
                </LedgerTable>
              </>
            ) : (
              <p className="text-sm text-fg-muted">No daily breakdown returned for this period.</p>
            )}
            {institutionId ? (
              <p className="text-sm text-fg-muted">
                Treasury figures: {report.treasuryReports ? 'shown in the report' : 'not reported'}
              </p>
            ) : null}
            </div>
          </div>
        </LedgerSection>
      )}

      <RoleGate action="mutate">
      <LedgerSection className="mb-4" title={<>Month-end close</>}>
<div className="flex flex-col gap-3">
<p className="text-sm text-fg-muted">Needs two sign-offs — an admin and a compliance officer, two different people.</p>
          <label className="flex max-w-xs flex-col gap-1 text-sm text-fg-muted">
            Period (YYYY-MM) *
            <Input aria-label="Month-end close period" type="month" max={currentPeriod()} value={closePeriod} onChange={(e) => setClosePeriod(e.target.value)} placeholder="YYYY-MM" />
            {closePeriod.trim() && closePeriodError ? <span className="text-sm text-danger-text">{closePeriodError}</span> : null}
          </label>
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" size="sm" onPress={submitClose}>
              Request month-end close
            </Button>
            <Button variant="secondary" size="sm" onPress={() => { setClosePeriod(''); setCloseState(null) }}>Cancel</Button>
                      </div>
          {closeState ? <DataStateView state={closeState} /> : null}
          {closeResult ? <p className="text-sm text-fg">{closeResult}</p> : null}
          <p className="text-sm text-fg-muted">
            Sign off in the <Link className="text-accent underline" to="/approvals">approvals queue</Link>.
          </p>
        </div>
      </LedgerSection>
      </RoleGate>

      <LedgerSection className="mb-4" title={<>Closed periods</>}>
<div className="flex flex-col gap-3">
          {closedState.status === 'loading' || !closedLoaded ? (
            <DataStateView state={closedState} onRetry={loadMonthEnds} />
          ) : closed.length === 0 ? (
            <DataStateView state={closedState} onRetry={loadMonthEnds} />
          ) : (
            <>
              <LedgerTable label="Closed month-end periods" className="[&_td]:py-2 [&_th]:py-2">
                <thead>
<tr>
                  <th scope="col">Period</th>
                  <th scope="col">Signatories</th>
                  <th scope="col">Reconciliation sign-off</th>
                  <th scope="col">Approval</th>
                  <th scope="col">Closed</th>
                </tr>
</thead>
                <tbody>
                  {closed.map((row) => (
                    <tr key={`${row.period}-${row.approvalId ?? ''}`}>
                      <td>
{row.period}
                      </td>
                      <td>
                        {signatoriesOf(row)
                          .map((s) => `${plainPerson(s.by)} (${plainRole(s.role)})`)
                          .join(', ') || 'Not recorded'}
                      </td>
                      <td>{reconciliationSignoffOf(row)}</td>
                      <td>{row.approvalId ? 'Approved' : 'Not reported'}</td>
                      <td>{formatLagosTime(row.closedAt) ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </LedgerTable>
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
        </div>
      </LedgerSection>
    </>
  )
}
