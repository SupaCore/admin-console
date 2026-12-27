import { useCallback, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Button, Input } from '@heroui/react'
import { ListBox, Select } from '../components/ui/Select'
import { useSessionInstitutionId } from './wave5-plain'
import {
  DataStateView,
  FilterBar,
  Money,
  FilterField,
  MetricsRow,
  MetricCard,
  PageHeader,
  PaginationControls,
  SkeletonMetrics,
  StatusBadge,
  stateForError,
  type DataState,
  LedgerSection,
  LedgerTable,
  CopyableRef,
} from '../components/ui'
import RefreshBar from '../components/RefreshBar'
import {
  fetchComplianceApprovals,
  fetchComplianceHolds,
  fetchComplianceCases,
  complianceCaseId,
  complianceCaseOpenedAt,
  fetchComplianceSummary,
  fetchInstitutionsPage,
  fetchScreeningResults,
  fetchTravelRuleRecords,
  fetchWatchlist,
  type ComplianceApproval,
  type ComplianceHold,
  type ComplianceCase,
  type ComplianceSummary,
  type InstitutionSummary,
  type ListSummary,
  type PageInfo,
  type ScreeningResult,
  type TravelRuleRecord,
  type WatchlistInfo,
} from '../api'
import { formatLagosTime } from '../lib/money'
import { groupCount, scopedCount, summaryCount } from '../lib/summaryCounts'
import {
  cleanDisplayName,
  institutionDisplayName,
  resolveKybDisplay,
} from './kybShared'
import {
  complianceCaseSubjectName,
  complianceCaseTitleText,
  plainComplianceLabel as plainLabel,
} from './complianceShared'

/**
 * A15 Compliance oversight (`/compliance`) — Phase A3.
 *
 * Calls E64 summary, E65 holds, E66 screening list, E67 Travel Rule,
 * E68 watchlist version/date. Every number links to its list on this
 * page; case detail lives in Compliance Console (roadmap §2.5).
 *
 * CORRECTED screening shape (B-19, W6 `feat/backend-a3-a4`): sanctions
 * matches and KYB failures are SEPARATE numbers. A sanctions match is
 * rendered as a sanctions match — never as a KYB failure. Field names
 * are verified against W6's persisted `ComplianceDecision` (E66) and
 * the E64 summary: flat counts, reason "sanctions match" (risk 100) /
 * "KYB not completed" (risk 90), `sanctionsListStatus` /
 * `sanctionsWarning` / `vendor` passed through unchanged.
 *
 * Institution-scoped: E64/E66/E67 all require `?institutionId=` (the
 * BFF and the compliance engine both 400 without it), so the page
 * takes it from the URL like Ledger/Corridors do and prompts for one
 * instead of firing requests that cannot succeed. E68 (watchlist) is
 * not institution-scoped and loads regardless.
 *
 * NO case actions in Admin: no clearing/rejecting/escalating a case, no
 * editing a sanctions list, no reviewing KYB documents, no releasing a
 * hold, and no approving/rejecting a compliance decision waiting in the
 * queue — for anyone, including a compliance role signed in here.
 * Decisions live in the Compliance Console; this page only reads the
 * queue, with Approve/Reject disabled. An `admin` token attempting a
 * case mutation gets 403 `requires Compliance Console`.
 */

/** Plain label for a raw token; real names/phrases pass through. */
export function plainComplianceText(value?: string | null, fallback = '—'): string {
  const text = value?.trim()
  if (!text) return fallback
  if (/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(text)) return `Name not reported (ref ${text.slice(0, 8)}…)`
  const acronyms: Record<string, string> = { lseg: 'LSEG', trisa: 'TRISA', notabene: 'Notabene', kyb: 'KYB', kyc: 'KYC', aml: 'AML' }
  if (acronyms[text.toLowerCase()]) return acronyms[text.toLowerCase()]
  if (/^[A-Za-z0-9]+(?:[._-][A-Za-z0-9]+)+$/.test(text) || /^[A-Z0-9_]+$/.test(text)) {
    const words = text.toLowerCase().replace(/[._-]+/g, ' ').trim()
    return words ? words.charAt(0).toUpperCase() + words.slice(1) : fallback
  }
  if (/^[a-z][a-z ]*$/.test(text)) return text.charAt(0).toUpperCase() + text.slice(1)
  return text
}
export function shortRef(value?: string | null): string {
  const text = value?.trim()
  if (!text) return '—'
  return text.length > 12 ? `Ref ${text.slice(0, 8)}…` : `Ref ${text}`
}
export function plainPerson(value?: string | null): string {
  const text = value?.trim()
  if (!text) return '—'
  if (text.includes('@')) {
    const local = text.split('@')[0].replace(/[._-]+/g, ' ').trim()
    return local ? local.replace(/\b\w/g, (c) => c.toUpperCase()) : text
  }
  if (/^[A-Za-z0-9]+(?:[-_][A-Za-z0-9]+)+$/.test(text)) return `Name not reported (ref ${text.length > 12 ? `${text.slice(0, 8)}…` : text})`
  return plainComplianceText(text)
}

function countOf(value: number | { count?: number } | null | undefined): string {
  if (value === undefined || value === null) return 'Not reported'
  if (typeof value === 'number') return String(value)
  return value.count === undefined || value.count === null ? 'Not reported' : String(value.count)
}

const NO_INSTITUTION: DataState = {
  status: 'empty',
  title: 'Choose an institution',
  description:
    'Choose an institution by name above to see its compliance oversight.',
}

export default function Compliance() {
  const [searchParams, setSearchParams] = useSearchParams()
  const institutionId = searchParams.get('institutionId') ?? ''
  const [state, setState] = useState<DataState>({ status: 'loading' })
  const [summary, setSummary] = useState<ComplianceSummary | null>(null)
  const [watchlist, setWatchlist] = useState<WatchlistInfo | null>(null)

  const [holds, setHolds] = useState<ComplianceHold[]>([])
  const [holdsPage, setHoldsPage] = useState<PageInfo>({ page: 1, pageSize: 25, totalItems: 0, totalPages: 0 })
  const [holdsPageNumber, setHoldsPageNumber] = useState(1)
  const [holdsState, setHoldsState] = useState<DataState | null>(null)

  const [screening, setScreening] = useState<ScreeningResult[]>([])
  const [screeningPage, setScreeningPage] = useState<PageInfo>({ page: 1, pageSize: 25, totalItems: 0, totalPages: 0 })
  const [screeningPageNumber, setScreeningPageNumber] = useState(1)
  const [screeningState, setScreeningState] = useState<DataState | null>(null)

  const [travelRule, setTravelRule] = useState<TravelRuleRecord[]>([])
  const [travelPage, setTravelPage] = useState<PageInfo>({ page: 1, pageSize: 25, totalItems: 0, totalPages: 0 })
  const [travelPageNumber, setTravelPageNumber] = useState(1)
  const [travelState, setTravelState] = useState<DataState | null>(null)

  const [cases, setCases] = useState<ComplianceCase[]>([])
  const [casesPage, setCasesPage] = useState<PageInfo>({ page: 1, pageSize: 25, totalItems: 0, totalPages: 0 })
  const [casesPageNumber, setCasesPageNumber] = useState(1)
  const [casesState, setCasesState] = useState<DataState | null>(null)
  const [institutions, setInstitutions] = useState<InstitutionSummary[] | null>(null)
  const [institutionsSummary, setInstitutionsSummary] = useState<ListSummary | undefined>(undefined)
  const [institutionsError, setInstitutionsError] = useState(false)
  const sessionInstitutionId = useSessionInstitutionId()
  // A bound admin may VIEW every institution's KYB/compliance data.
  // Reads load for any selected institution; KYB and compliance
  // decisions are never made here (Compliance Console), so another
  // institution's page is labelled view-only below.
  const decisionConfined = Boolean(
    institutionId && sessionInstitutionId && sessionInstitutionId !== institutionId,
  )
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [fetchMs, setFetchMs] = useState<number | null>(null)
  const [loading, setLoading] = useState(true)

  const setParam = (key: string, value: string) => {
    const next = new URLSearchParams(searchParams)
    if (value) next.set(key, value)
    else next.delete(key)
    setSearchParams(next)
  }

  const load = useCallback(() => {
    const started = Date.now()
    setLoading(true)
    setState({ status: 'loading' })
    Promise.all([
      institutionId ? fetchComplianceSummary(institutionId) : Promise.resolve(null),
      fetchWatchlist(),
      fetchInstitutionsPage().then(
        (result) => ({ rows: result.items, summary: result.meta?.summary, failed: false }),
        () => ({ rows: null as InstitutionSummary[] | null, summary: undefined, failed: true }),
      ),
    ])
      .then(([summaryResult, watchlistResult, directory]) => {
        setSummary(summaryResult)
        setWatchlist(watchlistResult)
        setInstitutions(directory.rows)
        setInstitutionsSummary(directory.summary)
        setInstitutionsError(directory.failed)
        setLastUpdated(new Date())
        setFetchMs(Date.now() - started)
        setLoading(false)
        if (!institutionId) setState(NO_INSTITUTION)
        else setState({ status: 'empty', title: '', description: '' })
      })
      .catch((error: unknown) => {
        setLoading(false)
        setState(stateForError(error))
      })
  }, [institutionId])

  const loadHolds = useCallback(() => {
    if (!institutionId) {
      setHoldsState(NO_INSTITUTION)
      return
    }
    setHoldsState({ status: 'loading' })
    fetchComplianceHolds({ page: holdsPageNumber, pageSize: 25 }, { institutionId })
      .then((result) => {
        setHolds(result.items)
        setHoldsPage(result.page)
        setHoldsState(null)
      })
      .catch((error: unknown) => {
        setHoldsState(stateForError(error))
      })
  }, [holdsPageNumber, institutionId])

  const loadScreening = useCallback(() => {
    if (!institutionId) {
      setScreeningState(NO_INSTITUTION)
      return
    }
    setScreeningState({ status: 'loading' })
    fetchScreeningResults({ page: screeningPageNumber, pageSize: 25 }, institutionId)
      .then((result) => {
        setScreening(result.items)
        setScreeningPage(result.page)
        setScreeningState(null)
      })
      .catch((error: unknown) => {
        setScreeningState(stateForError(error))
      })
  }, [screeningPageNumber, institutionId])

  const loadTravelRule = useCallback(() => {
    if (!institutionId) {
      setTravelState(NO_INSTITUTION)
      return
    }
    setTravelState({ status: 'loading' })
    fetchTravelRuleRecords({ page: travelPageNumber, pageSize: 25 }, institutionId)
      .then((result) => {
        setTravelRule(result.items)
        setTravelPage(result.page)
        setTravelState(null)
      })
      .catch((error: unknown) => {
        setTravelState(stateForError(error))
      })
  }, [travelPageNumber, institutionId])

  const loadCases = useCallback(() => {
    if (!institutionId) {
      setCasesState(NO_INSTITUTION)
      return
    }
    setCasesState({ status: 'loading' })
    fetchComplianceCases(institutionId, { page: casesPageNumber, pageSize: 25 })
      .then((result) => {
        setCases(result.items)
        setCasesPage(result.page)
        setCasesState(null)
      })
      .catch((error: unknown) => {
        setCasesState(stateForError(error))
      })
  }, [casesPageNumber, institutionId])

  useEffect(() => {
    load()
    loadHolds()
    loadScreening()
    loadTravelRule()
    loadCases()
  }, [load, loadHolds, loadScreening, loadTravelRule, loadCases])

  // Decisions waiting (Wave 4): the compliance approvals queue is
  // READ here only. Approving/rejecting lives in the Compliance
  // Console for everyone — there is deliberately no decide handler
  // or live button on this page, whatever role is signed in.
  const [compApprovals, setCompApprovals] = useState<ComplianceApproval[]>([])
  const [compApprovalsState, setCompApprovalsState] = useState<DataState>({ status: 'loading' })
  const loadCompApprovals = useCallback(() => {
    setCompApprovalsState({ status: 'loading' })
    fetchComplianceApprovals()
      .then((items) => {
        setCompApprovals(items)
        setCompApprovalsState(
          items.length === 0
            ? { status: 'empty', title: 'Nothing waiting', description: 'No compliance approvals are waiting for a decision.' }
            : { status: 'loading' },
        )
      })
      .catch((error: unknown) => setCompApprovalsState(stateForError(error)))
  }, [])
  useEffect(() => {
    loadCompApprovals()
  }, [loadCompApprovals])
  const [screeningSearch, setScreeningSearch] = useState('')
  const institutionOptions = (institutions ?? [])
    .map((row) => {
      const id = row.institutionId ?? row.id
      // Never a blank or UUID label: legal name, else plainly unnamed.
      return id ? { id, label: institutionDisplayName(row) } : null
    })
    .filter((row): row is { id: string; label: string } => row !== null)
    .sort((a, b) => a.label.localeCompare(b.label))
  const institutionNameById = new Map(
    (institutions ?? []).map((row) => [
      row.institutionId ?? row.id,
      institutionDisplayName(row),
    ]),
  )
  const caseSubject = (row: ComplianceCase): string =>
    complianceCaseSubjectName(row, institutionNameById)
  const caseTitle = (row: ComplianceCase): string =>
    complianceCaseTitleText(row, institutionNameById)
  // One resolved KYB state everywhere (23 Dec defect 3): an
  // ACTIVE institution is never shown as "KYB waiting" beside a
  // KYB expiry date — resolveKybDisplay derives the honest state
  // (approved / expired / record missing) and names the backend
  // contradiction where the fields disagree.
  const kybResolvedOf = (row: InstitutionSummary) => resolveKybDisplay(row)
  const kybApprovedUnexpired = (row: InstitutionSummary) =>
    kybResolvedOf(row).approvedUnexpired
  const queue = (institutions ?? []).filter((row) => !kybApprovedUnexpired(row))
  const approvedCount = (institutions ?? []).filter(kybApprovedUnexpired).length

  // Full-set KYB counts from the institutions summary; the returned
  // page (queue/approvedCount) is only a labelled fallback. The
  // all-clear below may only be claimed from the full-set figure —
  // an empty returned page proves nothing about institutions beyond it.
  const institutionsTotal = scopedCount(
    summaryCount(institutionsSummary, 'total'),
    institutions?.length ?? 0,
  )
  const kybUnavailable = institutionsSummary?.kybScope === 'unavailable-over-200'
  // When the returned page is the whole set, KPI counts come from
  // the rows themselves: the summary approved group does not split
  // out expired approvals, so total-minus-approved could claim an
  // all-clear above an expired row in the queue (defect 10).
  const fullSetReturned =
    institutions !== null &&
    institutionsTotal.scope === 'full' &&
    institutionsTotal.value <= institutions.length
  const kybApproved = kybUnavailable
    ? null
    : fullSetReturned
      ? { value: approvedCount, scope: 'full' as const }
      : scopedCount(
          groupCount(institutionsSummary?.kybByStatus, 'approved', 'kyb_approved'),
          approvedCount,
        )
  const kybNeedsAttention = fullSetReturned
    ? { value: queue.length, scope: 'full' as const }
    : kybApproved?.scope === 'full' && institutionsTotal.scope === 'full'
      ? { value: Math.max(institutionsTotal.value - kybApproved.value, 0), scope: 'full' as const }
      : { value: queue.length, scope: 'page' as const }
  const kybAllClear =
    kybNeedsAttention.scope === 'full' && kybNeedsAttention.value === 0

  // Screening/case/hold KPIs reconciled with the lists below them
  // (rewalk23 defect 10): when a list has loaded in full (its
  // reported total equals the rows returned), the rows are the
  // evidence and the KPI counts them; a partial page keeps the
  // summary figure, which covers more than the visible rows.
  const screeningFull =
    screeningState === null &&
    screening.length > 0 &&
    screeningPage.totalItems === screening.length
  const screeningVolume = screeningFull
    ? String(screening.length)
    : summary?.screeningVolume === undefined || summary.screeningVolume === null
      ? 'Not reported'
      : String(summary.screeningVolume)
  const sanctionsMatchesKpi = screeningFull
    ? String(screening.filter((row) => row.reason === 'sanctions match').length)
    : countOf(summary?.sanctionsMatches)
  const kybFailuresKpi = screeningFull
    ? String(screening.filter((row) => row.reason === 'KYB not completed').length)
    : countOf(summary?.kybFailures)
  const casesFull =
    casesState === null && cases.length > 0 && casesPage.totalItems === cases.length
  const openCasesKpi =
    casesFull && cases.every((row) => typeof row.isOpen === 'boolean')
      ? String(cases.filter((row) => row.isOpen).length)
      : countOf(summary?.openCases)
  const holdsKpi =
    holdsState === null && holds.length > 0
      ? String(Math.max(holdsPage.totalItems, holds.length))
      : countOf(summary?.holdsCount)

  return (
    <>
      <PageHeader
        title="Compliance"
      />
      <RefreshBar lastUpdated={lastUpdated} fetchMs={fetchMs} loading={loading} onRefresh={() => { load(); loadCases(); loadHolds(); loadScreening(); loadTravelRule() }} />
      <FilterBar>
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
                  <ListBox.Item key="" id="">Choose an institution</ListBox.Item>
                  {institutionOptions.map((option) => (
                    <ListBox.Item key={option.id} id={option.id}>{option.label}</ListBox.Item>
                  ))}
                </ListBox>
              </Select.Popover>
            </Select>
          ) : (
            <Input
              aria-label="Institution ID filter"
              value={institutionId}
              onChange={(e) => setParam('institutionId', e.target.value)}
              placeholder="Institution reference"
            />
          )}
        </FilterField>
      </FilterBar>

      <LedgerSection className="mb-4" title={<>Needs attention — all institutions</>}>
        <div className="flex flex-col gap-3">
          {institutionsError ? (
            <p className="text-sm text-fg-muted">
              The institution list could not be loaded, so the queue is unknown — it is not empty.{' '}
              <Button variant="secondary" size="sm" onPress={load}>Retry</Button>
            </p>
          ) : institutions === null ? (
            <SkeletonMetrics count={4} />
          ) : (
            <>
              <MetricsRow>
                <MetricCard compact label="Institutions" value={institutionsTotal.value} hint={institutionsTotal.scope === 'full' ? 'All institutions' : 'Returned page only'} />
                <MetricCard compact label="KYB needs attention" value={kybNeedsAttention.value} hint={kybNeedsAttention.scope === 'full' ? 'All institutions' : 'Returned page only'} />
                <MetricCard compact label="KYB approved" value={kybApproved === null ? 'Unavailable' : kybApproved.value} hint={kybApproved === null ? 'Over 200 institutions' : kybApproved.scope === 'full' ? 'All institutions' : 'Returned page only'} />
                <MetricCard compact
                  label="Decisions waiting"
                  value={
                    compApprovalsState.status === 'loading' && compApprovals.length === 0
                      ? '…'
                      : compApprovalsState.status !== 'loading' &&
                          compApprovalsState.status !== 'empty' &&
                          compApprovals.length === 0
                        ? 'Unavailable'
                        : compApprovals.length
                  }
                  hint={
                    institutionId && summary
                      ? 'Returned queue'
                      : 'Returned queue — choose an institution to review'
                  }
                />
              </MetricsRow>
              {queue.length === 0 ? (
                kybAllClear ? (
                  <p className="text-sm text-fg-muted">Every institution has approved, unexpired KYB.</p>
                ) : kybNeedsAttention.scope === 'full' ? (
                  <p className="text-sm text-fg-muted">
                    {kybNeedsAttention.value} institution{kybNeedsAttention.value === 1 ? '' : 's'} need
                    {kybNeedsAttention.value === 1 ? 's' : ''} KYB attention across all institutions, but
                    none {kybNeedsAttention.value === 1 ? 'is' : 'are'} on the returned page below.
                  </p>
                ) : (
                  <p className="text-sm text-fg-muted">
                    No institution on the returned page needs KYB attention. The full-set count is
                    unavailable, so this is not an all-clear for every institution.
                  </p>
                )
              ) : (
                <LedgerTable label="Institutions needing KYB attention">
                  <thead><tr>
                    <th scope="col">Institution</th><th scope="col">Status</th>
                    <th scope="col">KYB</th><th scope="col">KYB expiry</th><th scope="col">Open</th>
                  </tr></thead>
                  <tbody>
                    {queue.map((row) => {
                      const id = row.institutionId ?? row.id
                      const kyb = kybResolvedOf(row)
                      return (
                        <tr key={id}>
                          <td>{institutionDisplayName(row)}</td>
                          <td>{row.status ? <StatusBadge status={row.status} /> : '—'}</td>
                          <td>
                            {kyb.label}
                            {kyb.contradiction ? (
                              <span className="block text-xs text-fg-muted">{kyb.contradiction}</span>
                            ) : null}
                          </td>
                          <td>{formatLagosTime(row.kybExpiresAt) ?? '—'}</td>
                          <td>
                            <Link
                              className="text-sm font-semibold text-accent-text underline"
                              aria-label={`View ${institutionDisplayName(row)}`}
                              to={`/compliance/institutions/${encodeURIComponent(id)}`}
                            >
                              View
                            </Link>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </LedgerTable>
              )}
            </>
          )}
        </div>
      </LedgerSection>

      {decisionConfined ? (
        <LedgerSection className="mb-4" title={<>View only</>}>
          <p className="text-sm text-fg-muted">
            You can view this institution&apos;s KYB and compliance data.
            KYB decisions are made in the Compliance Console.
          </p>
        </LedgerSection>
      ) : null}

      {state.status === 'error' ||
      state.status === 'forbidden' ||
      state.status === 'not-found' ||
      state.status === 'unavailable' ||
      state.status === 'not-configured' ? (
        <DataStateView state={state} onRetry={load} />
      ) : loading && summary === null && institutionId ? (
        <SkeletonMetrics count={4} />
      ) : state.status === 'empty' && summary === null && institutionId === '' ? (
        <DataStateView state={state} onRetry={load} />
      ) : null}

      {institutionId && summary ? (
        <LedgerSection className="mb-4" title={<>Compliance decisions</>}>
<div className="flex flex-col gap-4">
            <div className="flex flex-col gap-2">
              <p className="text-sm font-medium">KYB decision</p>
              <p className="text-sm text-fg-muted">
                KYB is decided in the Compliance Console — evidence, maker
                submit, then a second compliance approver with step-up
                sign-in. Approval there makes the institution ready to
                activate; it does not activate it. Admin activates from
                the institution page after KYB approval.
              </p>
            </div>
            <div className="flex flex-col gap-2">
              <p className="text-sm font-medium">Decisions waiting</p>
              <p className="text-sm text-fg-muted">
                Decisions are made in the Compliance Console. This queue is
                view only in the Admin Console — Approve and Reject are
                disabled here for everyone.
              </p>
              {compApprovals.length === 0 ? (
                compApprovalsState.status === 'empty' ? (
                  <p className="text-sm text-fg-muted">{compApprovalsState.description}</p>
                ) : compApprovalsState.status === 'loading' ? (
                  <SkeletonMetrics count={2} />
                ) : (
                  <p className="text-sm text-fg-muted">
                    Decisions waiting could not be loaded
                    {'message' in compApprovalsState && compApprovalsState.message
                      ? `: ${compApprovalsState.message}`
                      : 'detail' in compApprovalsState && compApprovalsState.detail
                        ? `: ${compApprovalsState.detail}`
                        : '.'}{' '}
                    <Button variant="secondary" size="sm" onPress={loadCompApprovals}>Retry</Button>
                  </p>
                )
              ) : (
                <LedgerTable label="Compliance approvals waiting">
                    <thead>
<tr>
                      <th scope="col">What</th>
                      <th scope="col">Asked by</th>
                      <th scope="col">When</th>
                      <th scope="col">Decision</th>
                    </tr>
</thead>
                    <tbody>
                      {compApprovals.map((row) => (
                        <tr key={row.id}>
                          <td>{plainComplianceText(row.action ?? row.kind, 'Compliance approval')}</td>
                          <td>{plainPerson(row.maker)}</td>
                          <td>{formatLagosTime(row.createdAt) ?? '—'}</td>
                          <td>
                            <div className="flex gap-2">
                              <Button variant="primary" size="sm" isDisabled>Approve</Button>
                              <Button variant="secondary" size="sm" isDisabled>Reject</Button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                </LedgerTable>
              )}
            </div>
          </div>
        </LedgerSection>
      ) : null}

      {summary ? (
        <>
          <LedgerSection className="mb-4" title={<>Screening summary</>}>
<div className="flex flex-col gap-4">
              <MetricsRow>
                <MetricCard compact label="Screening volume" value={screeningVolume} />
                <MetricCard compact
                  label="Sanctions matches"
                  value={
                    <Link className="text-accent underline" to="#screening">
                      {sanctionsMatchesKpi}
                    </Link>
                  }
                />
                <MetricCard compact
                  label="KYB failures"
                  value={
                    <Link className="text-accent underline" to="#screening">
                      {kybFailuresKpi}
                    </Link>
                  }
                />
                <MetricCard compact label="Open cases" value={openCasesKpi} />
              </MetricsRow>
              <p className="text-sm text-fg-muted">
                Sanctions matches and KYB failures are separate findings. A
                sanctions match is the most serious finding and is never
                hidden under a KYB label (B-19 corrected shape).
              </p>
              <dl className="grid gap-3 text-sm grid-12 md:grid-12-4">
                <div>
                  <dt className="text-fg-muted">Open holds</dt>
                  <dd>
                    <Link className="text-accent underline" to="#holds">
                      {holdsKpi}
                    </Link>
                  </dd>
                </div>
                <div>
                  <dt className="text-fg-muted">Travel Rule — records</dt>
                  <dd>{summary.travelRuleStatus?.records ?? 'unavailable'}</dd>
                </div>
                <div>
                  <dt className="text-fg-muted">Travel Rule — vendors</dt>
                  <dd>
                    {summary.travelRuleStatus?.vendors?.length
                      ? summary.travelRuleStatus.vendors.map((v) => plainComplianceText(v)).join(', ')
                      : 'unavailable'}
                  </dd>
                </div>
                <div>
                  <dt className="text-fg-muted">Travel Rule — latest</dt>
                  <dd>{formatLagosTime(summary.travelRuleStatus?.latestAt) ?? 'unavailable'}</dd>
                </div>
                <div>
                  <dt className="text-fg-muted">Sanctions list entries</dt>
                  <dd>{countOf(summary.sanctionsListEntries)}</dd>
                </div>
                <div>
                  <dt className="text-fg-muted">AML alerts open</dt>
                  <dd>{countOf(summary.amlAlertsOpen)}</dd>
                </div>
              </dl>
              <p className="text-sm text-fg-muted">
                Watchlist status: {plainComplianceText(watchlist?.listStatus, 'unavailable')}
                {' '}· last sync:{' '}
                {formatLagosTime(watchlist?.lastSyncAt) ?? 'unavailable'}
                {watchlist?.localCount !== undefined ? ` · local entries: ${watchlist.localCount}` : ''}
                {watchlist?.vendor ? ` · vendor: ${plainComplianceText(watchlist.vendor)}` : ''}
              </p>
            </div>
          </LedgerSection>

          <LedgerSection id="cases" className="mb-4" title={<>Compliance cases</>}>
            <div className="flex flex-col gap-3">
              <p className="text-sm text-fg-muted">View only — case decisions are made in the Compliance Console.</p>
              {casesState ? (
                <DataStateView state={casesState} onRetry={loadCases} />
              ) : cases.length === 0 ? (
                <p className="text-sm text-fg-muted">No compliance cases returned for this institution.</p>
              ) : (
                <>
                  <LedgerTable label="Compliance cases">
                    <thead><tr><th scope="col">Case</th><th scope="col">Source</th><th scope="col">Subject</th><th scope="col">Status</th><th scope="col">Assignee</th><th scope="col">SLA due</th><th scope="col">Opened</th><th scope="col">View</th></tr></thead>
                    <tbody>
                      {cases.map((row) => {
                        const cid = complianceCaseId(row)
                        const statusText = plainLabel(row.statusLabel, row.status)
                        return (
                          <tr key={cid}>
                            <td>{caseTitle(row)}</td>
                            <td>{plainLabel(row.sourceLabel, row.source) ?? '—'}</td>
                            <td>{caseSubject(row)}</td>
                            <td>{statusText ? <StatusBadge status={row.status ?? statusText}>{statusText}</StatusBadge> : '—'}</td>
                            <td>{row.assignee ? plainPerson(row.assignee) : 'Unassigned'}</td>
                            <td>{formatLagosTime(row.slaDueAt) ?? '—'}</td>
                            <td>{formatLagosTime(complianceCaseOpenedAt(row)) ?? '—'}</td>
                            <td><Link className="text-sm font-semibold text-accent-text underline" aria-label={`View case ${caseTitle(row)}`} to={`/compliance/cases/${encodeURIComponent(cid)}?institutionId=${encodeURIComponent(institutionId)}`}>View</Link></td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </LedgerTable>
                  <PaginationControls
                    page={casesPage}
                    onPageChange={(next) => setCasesPageNumber(next)}
                    onPageSizeChange={() => setCasesPageNumber(1)}
                  />
                </>
              )}
            </div>
          </LedgerSection>
          <LedgerSection id="holds" className="mb-4" title={<>Holds on money</>}>
<div>
              {holdsState ? (
                <DataStateView state={holdsState} />
              ) : holds.length === 0 ? (
                <p className="text-sm text-fg-muted">No holds returned for this institution.</p>
              ) : (
                <>
                  <LedgerTable label="Compliance holds">
                      <thead>
<tr>
                        <th scope="col">Reason</th>
                        <th scope="col">Amount</th>
                        <th scope="col">Account</th>
                        <th scope="col">Placed by</th>
                        <th scope="col">Placed</th>
                        <th scope="col">Status</th>
                      </tr>
</thead>
                      <tbody>
                        {holds.map((row) => (
                          <tr key={row.id ?? row.holdId}>
                            <td>
                              {plainComplianceText(row.reason, 'Hold')}
                              <span className="block text-xs text-fg-muted">{shortRef(row.reference ?? row.settlementId ?? row.caseId ?? row.id ?? row.holdId)}</span>
                            </td>
                            <td><Money amountMinor={row.amountMinor} currency={row.currency} /></td>
                            <td>{row.accountId || row.paymentId ? shortRef(row.accountId ?? row.paymentId) : '—'}</td>
                            <td>{plainPerson(row.placedBy)}</td>
                            <td>{formatLagosTime(row.createdAt) ?? (row.ageDays !== undefined ? `${row.ageDays} days ago` : '—')}</td>
                            <td>
                              {row.status ? <StatusBadge status={row.status} /> : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                  </LedgerTable>
                  <PaginationControls
                    page={holdsPage}
                    onPageChange={(next) => setHoldsPageNumber(next)}
                    onPageSizeChange={() => setHoldsPageNumber(1)}
                  />
                </>
              )}
              <p className="mt-4 text-sm text-fg-muted">
                Holds are read-only here. Releasing a hold is a Compliance
                Console action — Admin cannot release its own compliance block.
              </p>
            </div>
          </LedgerSection>

          <LedgerSection id="screening" className="mb-4" title={<>Screening results</>}>
<div>
              <div className="mb-3 max-w-sm">
                <label className="flex flex-col gap-1 text-sm text-fg-muted">
                  Search screening results
                  <Input aria-label="Search screening results" value={screeningSearch} onChange={(e) => setScreeningSearch(e.target.value)} placeholder="Reason, vendor or reference" />
                </label>
              </div>
              {screeningState ? (
                <DataStateView state={screeningState} />
              ) : screening.length === 0 ? (
                <p className="text-sm text-fg-muted">No screening results returned.</p>
              ) : (
                <>
                  <LedgerTable label="Screening results">
                      <thead>
<tr>
                        <th scope="col">Screening</th>
                        <th scope="col">Institution</th>
                        <th scope="col">Reason</th>
                        <th scope="col">Risk score</th>
                        <th scope="col">Approved</th>
                        <th scope="col">Sanctions list status</th>
                        <th scope="col">Sanctions warning</th>
                        <th scope="col">Vendor</th>
                        <th scope="col">Screened at</th>
                      </tr>
</thead>
                      <tbody>
                        {screening.filter((row) => !screeningSearch.trim() || `${row.id} ${row.reason ?? ''} ${row.vendor ?? ''} ${row.institutionId ?? ''} ${(row.institutionId && institutionNameById.get(row.institutionId)) ?? ''}`.toLowerCase().includes(screeningSearch.trim().toLowerCase())).length === 0 ? (
                          <tr><td colSpan={9}>
                            <span className="flex flex-col items-start gap-2" role="status">
                              <span>No screening results on this page match “{screeningSearch.trim()}”.</span>
                              <Button variant="primary" size="sm" onPress={() => setScreeningSearch('')}>Clear search</Button>
                            </span>
                          </td></tr>
                        ) : null}
                        {screening.filter((row) => !screeningSearch.trim() || `${row.id} ${row.reason ?? ''} ${row.vendor ?? ''} ${row.institutionId ?? ''} ${(row.institutionId && institutionNameById.get(row.institutionId)) ?? ''}`.toLowerCase().includes(screeningSearch.trim().toLowerCase())).map((row) => (
                          <tr key={row.id}>
                            <td>
                              <CopyableRef id={row.id} label="screening reference" />
                            </td>
                            <td>
                              {row.institutionId
                                ? (institutionNameById.get(row.institutionId) ??
                                  'Unnamed institution')
                                : '—'}
                            </td>
                            <td>
                              {row.reason === 'sanctions match' ? (
                                <span className="text-fg">Sanctions match</span>
                              ) : (
                                plainComplianceText(row.reason)
                              )}
                            </td>
                            <td>{row.riskScore ?? '—'}</td>
                            <td>
                              {row.approved === undefined ? '—' : row.approved ? 'Yes' : 'No'}
                            </td>
                            <td>{plainComplianceText(row.sanctionsListStatus)}</td>
                            <td>{plainComplianceText(row.sanctionsWarning)}</td>
                            <td>{row.vendor ? plainComplianceText(row.vendor) : 'None'}</td>
                            <td>{formatLagosTime(row.createdAt) ?? '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                  </LedgerTable>
                  <PaginationControls
                    page={screeningPage}
                    onPageChange={(next) => setScreeningPageNumber(next)}
                    onPageSizeChange={() => setScreeningPageNumber(1)}
                  />
                </>
              )}
            </div>
          </LedgerSection>

          <LedgerSection id="travel-rule" className="mb-4" title={<>Travel Rule status</>}>
<div>
              {travelState ? (
                <DataStateView state={travelState} />
              ) : travelRule.length === 0 ? (
                <p className="text-sm text-fg-muted">No Travel Rule records returned.</p>
              ) : (
                <>
                  <LedgerTable label="Travel Rule records">
                      <thead>
<tr>
                        <th scope="col">Exchange</th>
                        <th scope="col">Originator</th>
                        <th scope="col">Beneficiary</th>
                        <th scope="col">Asset</th>
                        <th scope="col">Amount</th>
                        <th scope="col">Vendor actually used</th>
                        <th scope="col">Protocol</th>
                        <th scope="col">Status</th>
                        <th scope="col">Created at</th>
                      </tr>
</thead>
                      <tbody>
                        {travelRule.map((row) => (
                          <tr key={row.id}>
                            <td>
                              <CopyableRef id={row.exchangeId ?? row.id} label="exchange reference" />
                            </td>
                            <td>{cleanDisplayName(row.originator) ?? (row.originator ? 'Name not reported' : '—')}</td>
                            <td>{cleanDisplayName(row.beneficiary) ?? (row.beneficiary ? 'Name not reported' : '—')}</td>
                            <td>{row.asset ? row.asset.trim().toUpperCase() : '—'}</td>
                            <td>{row.amount ?? '—'}</td>
                            <td>{plainComplianceText(row.vendor, 'Unavailable')}</td>
                            <td>{plainComplianceText(row.protocol)}</td>
                            <td>
                              {row.status ? <StatusBadge status={row.status} /> : '—'}
                            </td>
                            <td>{formatLagosTime(row.createdAt) ?? '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                  </LedgerTable>
                  <PaginationControls
                    page={travelPage}
                    onPageChange={(next) => setTravelPageNumber(next)}
                    onPageSizeChange={() => setTravelPageNumber(1)}
                  />
                </>
              )}
              <p className="mt-4 text-sm text-fg-muted">
                The vendor shown is the vendor actually used. No vendor is
                assumed — Notabene/TRISA selection is deferred (RX-002).
              </p>
            </div>
          </LedgerSection>
        </>
      ) : null}
    </>
  )
}
