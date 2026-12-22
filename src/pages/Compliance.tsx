import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Button, Input } from '@heroui/react'
import { ListBox, Select } from '../components/ui/Select'
import { RoleGate } from '../auth/session-context'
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
  LedgerDl,
  LedgerTable,
  Modal,
  CopyableRef,
} from '../components/ui'
import RefreshBar from '../components/RefreshBar'
import {
  decideComplianceApproval,
  fetchComplianceApprovals,
  fetchComplianceHolds,
  fetchComplianceCase,
  fetchComplianceCases,
  complianceCaseId,
  complianceCaseLabel,
  complianceCaseOpenedAt,
  fetchComplianceSummary,
  fetchInstitutionsPage,
  fetchScreeningResults,
  fetchTravelRuleRecords,
  fetchWatchlist,
  newIdempotencyKey,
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
  deriveKybStatus,
  institutionDisplayName,
  isApprovedKyb,
  kybExpiryState,
  lifecycleLabel,
} from './kybShared'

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
 * hold. An `admin` token attempting a case mutation gets 403 `requires
 * Compliance Console`.
 */
function countOf(value: number | { count?: number } | null | undefined): string {
  if (value === undefined || value === null) return 'unavailable'
  if (typeof value === 'number') return String(value)
  return value.count === undefined || value.count === null ? 'unavailable' : String(value.count)
}

/** Plain wording for a backend label/token: raw codes never reach the page. */
function plainLabel(
  label: string | null | undefined,
  raw: string | null | undefined,
): string | undefined {
  const value = complianceCaseLabel(label, raw)
  if (!value) return undefined
  if (!/^[A-Za-z0-9]+(?:[._-][A-Za-z0-9]+)+$/.test(value) && !/^[A-Z0-9_]+$/.test(value)) {
    return value
  }
  const known = lifecycleLabel(value)
  if (known !== 'Status unknown') return known
  return value
    .split(/[._-]+/)
    .filter(Boolean)
    .map((word, index) =>
      ['KYB', 'KYC', 'AML', 'EDD'].includes(word.toUpperCase())
        ? word.toUpperCase()
        : index === 0
          ? word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()
          : word.toLowerCase(),
    )
    .join(' ')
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
  // A bound admin may VIEW every institution's KYB/compliance data,
  // but may only approve/decide for their own institution. Reads load
  // for any selected institution; the approve form is hidden (and the
  // backend refuses the write) when the selection is another
  // institution. An unbound admin may approve any institution.
  const decisionConfined = Boolean(
    institutionId && sessionInstitutionId && sessionInstitutionId !== institutionId,
  )
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [fetchMs, setFetchMs] = useState<number | null>(null)
  const [loading, setLoading] = useState(true)

  const detailRef = useRef<HTMLDivElement>(null)
  const viewInstitution = (id: string) => {
    setParam('institutionId', id)
    window.setTimeout(() => detailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50)
  }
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

  // Compliance actions (Wave 4): KYB approval for the scoped
  // institution and the compliance approvals queue. Casework beyond
  // these real endpoints (clearing a screening, releasing a hold)
  // is deliberately not offered here.
  const [actionState, setActionState] = useState<DataState | null>(null)
  const [actionResult, setActionResult] = useState<string | null>(null)
  const [compApprovals, setCompApprovals] = useState<ComplianceApproval[]>([])
  const [compApprovalsState, setCompApprovalsState] = useState<DataState>({ status: 'loading' })
  const [deciding, setDeciding] = useState<string | null>(null)
  const loadCompApprovals = useCallback(() => {
    setCompApprovalsState({ status: 'loading' })
    fetchComplianceApprovals('PENDING')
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
  const decide = (row: ComplianceApproval, decision: 'approve' | 'reject') => {
    setDeciding(row.id)
    decideComplianceApproval(row.id, decision, { idempotencyKey: newIdempotencyKey() })
      .then(() => {
        setActionResult(`${decision === 'approve' ? 'Approved' : 'Rejected'}: ${row.action ?? row.kind ?? 'compliance approval'}.`)
        loadCompApprovals()
      })
      .catch((error: unknown) => setActionState(stateForError(error)))
      .finally(() => setDeciding(null))
  }
  const [screeningSearch, setScreeningSearch] = useState('')
  const [caseDetail, setCaseDetail] = useState<ComplianceCase | null>(null)
  const [caseState, setCaseState] = useState<DataState | null>(null)
  const openCase = (id: string) => {
    setCaseState({ status: 'loading' })
    fetchComplianceCase(id)
      .then((row) => { setCaseDetail(row); setCaseState(null) })
      .catch((error: unknown) => setCaseState(stateForError(error)))
  }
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
  // Case subject/title from real names only (rewalk23 defect 3):
  // a UUID subjectRef is an identifier, not a name — resolve it
  // through the institution directory, else say it is unnamed.
  // A non-UUID subject (a person/alert subject) stands as sent.
  const caseSubject = (row: ComplianceCase): string => {
    const verified = cleanDisplayName(row.institutionName, [
      row.institutionId,
      row.subjectRef,
    ])
    if (verified) return verified
    const byId =
      (row.institutionId && institutionNameById.get(row.institutionId)) ||
      (row.subjectRef && institutionNameById.get(row.subjectRef))
    if (byId) return byId
    return cleanDisplayName(row.subjectRef, [row.institutionId]) ?? 'Subject not named'
  }
  const caseTitle = (row: ComplianceCase): string => {
    const source = plainLabel(row.sourceLabel, row.source)
    const subject = caseSubject(row)
    return source ? `${source} — ${subject}` : subject
  }
  // One KYB derivation everywhere (rewalk23 defect 4): the same
  // deriveKybStatus Institutions/KYB use, so PENDING_KYB,
  // KYB_APPROVED and ACTIVE stay distinct and this queue/KPI can
  // never contradict those pages. The old local derivation called
  // a KYB_APPROVED institution with no explicit KYB field
  // "NOT RECORDED" and queued it as needing attention.
  const kybStateOf = (row: InstitutionSummary) => deriveKybStatus(row)
  const kybApprovedUnexpired = (row: InstitutionSummary) =>
    isApprovedKyb(kybStateOf(row)) &&
    kybExpiryState(row.kybExpiresAt, row.kybExpired) !== 'expired'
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
      ? 'unavailable'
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
                <MetricCard label="Institutions" value={institutionsTotal.value} hint={institutionsTotal.scope === 'full' ? 'All institutions' : 'Returned page only'} />
                <MetricCard label="KYB needs attention" value={kybNeedsAttention.value} hint={kybNeedsAttention.scope === 'full' ? 'All institutions' : 'Returned page only'} />
                <MetricCard label="KYB approved" value={kybApproved === null ? 'Unavailable' : kybApproved.value} hint={kybApproved === null ? 'Over 200 institutions' : kybApproved.scope === 'full' ? 'All institutions' : 'Returned page only'} />
                <MetricCard
                  label="Decisions waiting"
                  value={
                    compApprovalsState.status === 'loading' && compApprovals.length === 0
                      ? 'Unavailable'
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
                      const kyb = kybStateOf(row)
                      const expired =
                        kybExpiryState(row.kybExpiresAt, row.kybExpired) === 'expired'
                      return (
                        <tr key={id}>
                          <td>{institutionDisplayName(row)}</td>
                          <td>{row.status ? <StatusBadge status={row.status} /> : '—'}</td>
                          <td>
                            {expired && isApprovedKyb(kyb)
                              ? 'Expired'
                              : kyb
                                ? lifecycleLabel(kyb, row.status)
                                : 'KYB status not reported'}
                          </td>
                          <td>{formatLagosTime(row.kybExpiresAt) ?? '—'}</td>
                          <td><Button variant="secondary" size="sm" aria-label={`View ${institutionDisplayName(row)}`} onPress={() => viewInstitution(id)}>{institutionId === id ? 'Viewing' : 'View'}</Button></td>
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

      <div ref={detailRef} className="scroll-mt-6" />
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
        <RoleGate action="decideApproval">
        <LedgerSection className="mb-4" title={<>Compliance actions</>}>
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
              {compApprovals.length === 0 ? (
                compApprovalsState.status === 'empty' ? (
                  <p className="text-sm text-fg-muted">{compApprovalsState.description}</p>
                ) : compApprovalsState.status === 'loading' ? (
                  <SkeletonMetrics count={2} />
                ) : (
                  <p className="text-sm text-fg-muted">
                    Decisions waiting could not be loaded.{' '}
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
                          <td>{row.action ?? row.kind ?? 'Compliance approval'}</td>
                          <td>{row.maker ?? '—'}</td>
                          <td>{formatLagosTime(row.createdAt) ?? '—'}</td>
                          <td>
                            <div className="flex gap-2">
                              <Button variant="primary" size="sm" isDisabled={deciding === row.id} onPress={() => decide(row, 'approve')}>Approve</Button>
                              <Button variant="secondary" size="sm" isDisabled={deciding === row.id} onPress={() => decide(row, 'reject')}>Reject</Button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                </LedgerTable>
              )}
              <p className="text-sm text-fg-muted">You cannot decide something you filed yourself — the backend refuses it.</p>
            </div>
            {actionState ? <DataStateView state={actionState} /> : null}
            {actionResult ? <p className="text-sm text-fg">{actionResult}</p> : null}
          </div>
        </LedgerSection>
        </RoleGate>
      ) : null}

      {summary ? (
        <>
          <LedgerSection className="mb-4" title={<>Screening summary</>}>
<div className="flex flex-col gap-4">
              <MetricsRow>
                <MetricCard label="Screening volume" value={screeningVolume} />
                <MetricCard
                  label="Sanctions matches"
                  value={
                    <Link className="text-accent underline" to="#screening">
                      {sanctionsMatchesKpi}
                    </Link>
                  }
                />
                <MetricCard
                  label="KYB failures"
                  value={
                    <Link className="text-accent underline" to="#screening">
                      {kybFailuresKpi}
                    </Link>
                  }
                />
                <MetricCard label="Open cases" value={openCasesKpi} />
              </MetricsRow>
              <p className="text-sm text-fg-muted">
                Sanctions matches and KYB failures are separate findings. A
                sanctions match is the most serious finding and is never
                hidden under a KYB label (B-19 corrected shape).
              </p>
              <dl className="grid gap-3 text-sm md:grid-cols-4">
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
                      ? summary.travelRuleStatus.vendors.join(', ')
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
                Watchlist status:{' '}
                <span className="font-mono">{watchlist?.listStatus ?? 'unavailable'}</span>
                {' '}· last sync:{' '}
                {formatLagosTime(watchlist?.lastSyncAt) ?? 'unavailable'}
                {watchlist?.localCount !== undefined ? ` · local entries: ${watchlist.localCount}` : ''}
                {watchlist?.vendor ? ` · vendor: ${watchlist.vendor}` : ''}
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
                            <td>{row.assignee ?? 'Unassigned'}</td>
                            <td>{formatLagosTime(row.slaDueAt) ?? '—'}</td>
                            <td>{formatLagosTime(complianceCaseOpenedAt(row)) ?? '—'}</td>
                            <td><Button variant="secondary" size="sm" aria-label={`View case ${caseTitle(row)}`} onPress={() => openCase(cid)}>View</Button></td>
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
              {caseState ? <DataStateView state={caseState} /> : null}
            </div>
          </LedgerSection>
          {caseDetail ? (
            <Modal open title={caseTitle(caseDetail)} eyebrow="View only" onClose={() => setCaseDetail(null)}>
              <div className="flex flex-col gap-4">
              <LedgerDl rows={[
                { term: 'Status', value: plainLabel(caseDetail.statusLabel, caseDetail.status) ? <StatusBadge status={caseDetail.status ?? plainLabel(caseDetail.statusLabel, caseDetail.status)}>{plainLabel(caseDetail.statusLabel, caseDetail.status)}</StatusBadge> : '—' },
                { term: 'Source', value: plainLabel(caseDetail.sourceLabel, caseDetail.source) ?? '—' },
                { term: 'Subject', value: caseSubject(caseDetail) },
                ...(caseDetail.institutionVerified &&
                cleanDisplayName(caseDetail.institutionName, [caseDetail.institutionId])
                  ? [{ term: 'Institution', value: cleanDisplayName(caseDetail.institutionName, [caseDetail.institutionId]) }]
                  : []),
                ...(plainLabel(caseDetail.priorityLabel, caseDetail.priority) ? [{ term: 'Priority', value: plainLabel(caseDetail.priorityLabel, caseDetail.priority) }] : []),
                { term: 'Assignee', value: caseDetail.assignee ?? 'Unassigned' },
                ...(caseDetail.openedBy ? [{ term: 'Opened by', value: caseDetail.openedBy }] : []),
                { term: 'Opened', value: formatLagosTime(complianceCaseOpenedAt(caseDetail)) ?? '—' },
                { term: 'SLA due', value: formatLagosTime(caseDetail.slaDueAt) ?? '—' },
                ...(caseDetail.escalationLevel ? [{ term: 'Escalation level', value: String(caseDetail.escalationLevel) }] : []),
                { term: 'Disposition', value: caseDetail.disposition ?? 'No disposition yet' },
                ...(caseDetail.dispositionBy ? [{ term: 'Disposition by', value: caseDetail.dispositionBy }] : []),
                ...(caseDetail.dispositionNote ? [{ term: 'Disposition note', value: caseDetail.dispositionNote }] : []),
                ...(caseDetail.approvedBy ? [{ term: 'Approved by', value: caseDetail.approvedBy }] : []),
                ...(caseDetail.screeningRef ? [{ term: 'Screening reference', value: <span className="font-mono text-xs">{caseDetail.screeningRef}</span> }] : []),
                ...(caseDetail.screeningOutcome ? [{ term: 'Screening outcome', value: caseDetail.screeningOutcome }] : []),
                ...(caseDetail.alertRef ? [{ term: 'Alert reference', value: <span className="font-mono text-xs">{caseDetail.alertRef}</span> }] : []),
                { term: 'Reference', value: <span className="font-mono text-xs">{complianceCaseId(caseDetail) || '—'}</span> },
              ]} />
              <div className="flex flex-col gap-2">
                <p className="text-sm font-medium">Notes{caseDetail.notesCount != null ? ` (${caseDetail.notesCount})` : ''}</p>
                {caseDetail.notes === undefined ? (
                  <p className="text-sm text-fg-muted">Notes were not reported for this case.</p>
                ) : caseDetail.notes.length === 0 ? (
                  <p className="text-sm text-fg-muted">No notes recorded.</p>
                ) : (
                  <ul className="flex flex-col gap-2">
                    {caseDetail.notes.map((note, index) => (
                      <li key={note.id ?? index} className="text-sm">
                        <span className="block">{note.body ?? '—'}</span>
                        <span className="block text-xs text-fg-muted">
                          {note.author ?? 'Author not reported'}
                          {formatLagosTime(note.at) ? ` · ${formatLagosTime(note.at)}` : ''}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              {caseDetail.attachments && caseDetail.attachments.length > 0 ? (
                <div className="flex flex-col gap-2">
                  <p className="text-sm font-medium">Attachments ({caseDetail.attachmentsCount ?? caseDetail.attachments.length})</p>
                  <ul className="flex flex-col gap-1 text-sm">
                    {caseDetail.attachments.map((attachment, index) => (
                      <li key={attachment.id ?? index}>
                        {attachment.name ?? 'Unnamed attachment'}
                        <span className="block text-xs text-fg-muted">
                          {[attachment.mimeType, attachment.uploadedBy, formatLagosTime(attachment.at)].filter(Boolean).join(' · ')}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              <div className="flex flex-col gap-2">
                <p className="text-sm font-medium">History</p>
                {caseDetail.history === undefined ? (
                  <p className="text-sm text-fg-muted">History was not reported for this case.</p>
                ) : caseDetail.history.length === 0 ? (
                  <p className="text-sm text-fg-muted">No history recorded.</p>
                ) : (
                  <ul className="flex flex-col gap-2">
                    {caseDetail.history.map((entry, index) => (
                      <li key={index} className="text-sm">
                        <span className="block">
                          {entry.action ?? 'Case updated'}
                          {entry.from || entry.to ? ` — ${entry.from ?? '—'} → ${entry.to ?? '—'}` : ''}
                        </span>
                        <span className="block text-xs text-fg-muted">
                          {entry.actor ?? 'Actor not reported'}
                          {formatLagosTime(entry.at) ? ` · ${formatLagosTime(entry.at)}` : ''}
                          {entry.reason ? ` · ${entry.reason}` : ''}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              {caseDetail.actionsNote ? <p className="text-sm text-fg-muted">{caseDetail.actionsNote}</p> : null}
              </div>
            </Modal>
          ) : null}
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
                              {row.reason ?? '—'}
                              <span className="block text-xs text-fg-muted">{row.reference ?? row.settlementId ?? row.caseId ?? row.id ?? row.holdId ?? ''}</span>
                            </td>
                            <td><Money amountMinor={row.amountMinor} currency={row.currency} /></td>
                            <td>{row.accountId ?? row.paymentId ?? '—'}</td>
                            <td>{row.placedBy ?? '—'}</td>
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
                                <span className="text-fg">sanctions match</span>
                              ) : (
                                (row.reason ?? '—')
                              )}
                            </td>
                            <td>{row.riskScore ?? '—'}</td>
                            <td>
                              {row.approved === undefined ? '—' : row.approved ? 'yes' : 'no'}
                            </td>
                            <td>{row.sanctionsListStatus ?? '—'}</td>
                            <td>{row.sanctionsWarning ?? '—'}</td>
                            <td>{row.vendor ? row.vendor : 'none'}</td>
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
                            <td>{row.asset ?? '—'}</td>
                            <td>{row.amount ?? '—'}</td>
                            <td>{row.vendor ?? 'unavailable'}</td>
                            <td>{row.protocol ?? '—'}</td>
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
