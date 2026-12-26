import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import {
  CopyableRef,
  DataStateView,
  LedgerDl,
  LedgerSection,
  LedgerTable,
  MetricCard,
  MetricsRow,
  Money,
  PageHeader,
  SkeletonMetrics,
  SkeletonTable,
  StatusBadge,
  stateForError,
  type DataState,
} from '../components/ui'
import RefreshBar from '../components/RefreshBar'
import {
  complianceCaseId,
  complianceCaseOpenedAt,
  fetchComplianceCases,
  fetchComplianceHolds,
  fetchComplianceSummary,
  fetchInstitutionDetail,
  fetchScreeningResults,
  fetchTravelRuleRecords,
  fetchWatchlist,
  type ComplianceCase,
  type ComplianceHold,
  type ComplianceSummary,
  type InstitutionDetail,
  type ScreeningResult,
  type TravelRuleRecord,
  type WatchlistInfo,
} from '../api'
import { formatLagosTime } from '../lib/money'
import { institutionTypeLabel, jurisdictionLabel } from './institutionShared'
import {
  cleanDisplayName,
  institutionDisplayName,
  lifecycleLabel,
  resolveKybDisplay,
} from './kybShared'
import {
  complianceCaseTitleText,
  plainComplianceLabel,
} from './complianceShared'

/**
 * Compliance institution detail (`/compliance/institutions/:id`) —
 * the dedicated page behind Compliance → View (23 Dec defect 1).
 * Full compliance picture for one institution: identity and KYB
 * state, screening summary, cases, holds, screening results and
 * Travel Rule records. View only — decisions stay in the
 * Compliance Console. Each section loads on its own, so one
 * failing section never blanks the rest.
 */
type Section<T> = { rows: T[]; state: DataState | null }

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


export default function ComplianceInstitutionDetail() {
  const { institutionId = '' } = useParams()
  const [detail, setDetail] = useState<InstitutionDetail | null>(null)
  const [detailState, setDetailState] = useState<DataState>({ status: 'loading' })
  const [summary, setSummary] = useState<ComplianceSummary | null>(null)
  const [summaryState, setSummaryState] = useState<DataState | null>(null)
  const [watchlist, setWatchlist] = useState<WatchlistInfo | null>(null)
  const [cases, setCases] = useState<Section<ComplianceCase>>({ rows: [], state: { status: 'loading' } })
  const [holds, setHolds] = useState<Section<ComplianceHold>>({ rows: [], state: { status: 'loading' } })
  const [screening, setScreening] = useState<Section<ScreeningResult>>({ rows: [], state: { status: 'loading' } })
  const [travel, setTravel] = useState<Section<TravelRuleRecord>>({ rows: [], state: { status: 'loading' } })
  const [loading, setLoading] = useState(true)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)

  const load = useCallback(() => {
    setLoading(true)
    const settle = <T,>(
      promise: Promise<{ items: T[] }>,
      set: (section: Section<T>) => void,
    ) =>
      promise.then(
        (result) => set({ rows: result.items, state: null }),
        (error: unknown) => set({ rows: [], state: stateForError(error) }),
      )
    Promise.allSettled([
      fetchInstitutionDetail(institutionId).then(
        (row) => {
          setDetail(row)
          setDetailState({ status: 'empty', title: '', description: '' })
        },
        (error: unknown) => setDetailState(stateForError(error)),
      ),
      fetchComplianceSummary(institutionId).then(
        (row) => {
          setSummary(row)
          setSummaryState(null)
        },
        (error: unknown) => setSummaryState(stateForError(error)),
      ),
      fetchWatchlist().then(setWatchlist, () => setWatchlist(null)),
      settle(fetchComplianceCases(institutionId, { page: 1, pageSize: 25 }), setCases),
      settle(fetchComplianceHolds({ page: 1, pageSize: 25 }, { institutionId }), setHolds),
      settle(fetchScreeningResults({ page: 1, pageSize: 25 }, institutionId), setScreening),
      settle(fetchTravelRuleRecords({ page: 1, pageSize: 25 }, institutionId), setTravel),
    ]).then(() => {
      setLoading(false)
      setLastUpdated(new Date())
    })
  }, [institutionId])

  useEffect(() => {
    load()
  }, [load])

  const name = detail ? institutionDisplayName(detail) : 'Institution'
  const kyb = detail ? resolveKybDisplay(detail) : null
  const count = (value: number | null | undefined) =>
    value === undefined || value === null ? 'Unavailable' : value

  const sectionBody = <T,>(
    section: Section<T>,
    emptyText: string,
    render: (rows: T[]) => React.ReactNode,
  ) =>
    section.state?.status === 'loading' ? (
      <SkeletonTable cols={4} />
    ) : section.state ? (
      <DataStateView state={section.state} onRetry={load} />
    ) : section.rows.length === 0 ? (
      <p className="text-sm text-fg-muted">{emptyText}</p>
    ) : (
      render(section.rows)
    )

  return (
    <>
      <PageHeader
        title={name}
        breadcrumbs={[
          { label: 'Compliance', href: '/compliance' },
          { label: name },
        ]}
        actions={
          detail?.status ? (
            <StatusBadge status={detail.status}>{lifecycleLabel(detail.status)}</StatusBadge>
          ) : undefined
        }
      />
      <p className="mb-4">
        <Link className="text-sm font-semibold text-accent-text underline" to="/compliance">
          ← Back to Compliance
        </Link>
      </p>
      <RefreshBar lastUpdated={lastUpdated} fetchMs={null} loading={loading} onRefresh={load} />

      {detailState.status === 'loading' && !detail ? (
        <SkeletonTable cols={2} />
      ) : detailState.status !== 'loading' && detailState.status !== 'empty' ? (
        <DataStateView state={detailState} onRetry={load} />
      ) : null}

      {detail && kyb ? (
        <LedgerSection className="mb-4" title={<>Institution and KYB</>}>
          <LedgerDl
            rows={[
              { term: 'Name', value: name },
              {
                term: 'Legal name',
                value: cleanDisplayName(detail.legalName, [detail.id, institutionId]) ?? '—',
              },
              { term: 'Type', value: institutionTypeLabel(detail.institutionType) },
              { term: 'Jurisdiction', value: jurisdictionLabel(detail.jurisdiction) },
              { term: 'Registration number', value: detail.registrationNumber ?? '—' },
              {
                term: 'Status',
                value: detail.status ? (
                  <StatusBadge status={detail.status}>{lifecycleLabel(detail.status)}</StatusBadge>
                ) : (
                  '—'
                ),
              },
              {
                term: 'KYB',
                value: (
                  <>
                    {kyb.label}
                    {kyb.contradiction ? (
                      <span className="block text-xs text-fg-muted">{kyb.contradiction}</span>
                    ) : null}
                  </>
                ),
              },
              { term: 'KYB expiry', value: formatLagosTime(detail.kybExpiresAt) ?? '—' },
              {
                term: 'Onboarding',
                value: detail.onboardingStatus ? (
                  <StatusBadge status={detail.onboardingStatus}>
                    {lifecycleLabel(detail.onboardingStatus)}
                  </StatusBadge>
                ) : (
                  '—'
                ),
              },
              { term: 'Contact', value: cleanDisplayName(detail.contactName ?? detail.contact) ?? (detail.contactName || detail.contact ? 'Name not reported' : '—') },
              { term: 'Contact email', value: detail.contactEmail ?? '—' },
              { term: 'Created', value: formatLagosTime(detail.createdAt) ?? '—' },
              {
                term: 'More',
                value: (
                  <span className="flex flex-wrap gap-3">
                    <Link
                      className="font-semibold text-accent-text underline"
                      to={`/institutions/${encodeURIComponent(institutionId)}`}
                    >
                      Institution page
                    </Link>
                    <Link
                      className="font-semibold text-accent-text underline"
                      to={`/kyb/${encodeURIComponent(institutionId)}`}
                    >
                      KYB submission
                    </Link>
                  </span>
                ),
              },
            ]}
          />
          <p className="mt-3 text-sm text-fg-muted">
            View only — KYB decisions are made in the Compliance Console.
          </p>
        </LedgerSection>
      ) : null}

      <LedgerSection className="mb-4" title={<>Screening summary</>}>
        {summaryState ? (
          <DataStateView state={summaryState} onRetry={load} />
        ) : !summary ? (
          <SkeletonMetrics count={4} />
        ) : (
          <div className="flex flex-col gap-4">
            <MetricsRow>
              <MetricCard compact label="Screening volume" value={count(summary.screeningVolume)} />
              <MetricCard compact label="Sanctions matches" value={count(summary.sanctionsMatches)} />
              <MetricCard compact label="KYB failures" value={count(summary.kybFailures)} />
              <MetricCard compact label="Open cases" value={count(summary.openCases)} />
            </MetricsRow>
            <LedgerDl
              rows={[
                { term: 'Open holds', value: count(summary.holdsCount) },
                { term: 'Sanctions list entries', value: count(summary.sanctionsListEntries) },
                { term: 'AML alerts open', value: count(summary.amlAlertsOpen) },
                {
                  term: 'Travel Rule records',
                  value: count(summary.travelRuleStatus?.records),
                },
                {
                  term: 'Travel Rule vendors',
                  value: summary.travelRuleStatus?.vendors?.length
                    ? summary.travelRuleStatus.vendors.map((v) => plainComplianceText(v)).join(', ')
                    : 'Unavailable',
                },
                {
                  term: 'Watchlist status',
                  value: watchlist?.listStatus ?? 'Unavailable',
                },
                {
                  term: 'Watchlist last sync',
                  value: formatLagosTime(watchlist?.lastSyncAt) ?? 'Unavailable',
                },
              ]}
            />
          </div>
        )}
      </LedgerSection>

      <LedgerSection className="mb-4" title={<>Compliance cases</>}>
        {sectionBody(cases, 'No compliance cases for this institution.', (rows) => (
          <LedgerTable label="Compliance cases">
            <thead>
              <tr>
                <th scope="col">Case</th>
                <th scope="col">Status</th>
                <th scope="col">Assignee</th>
                <th scope="col">SLA due</th>
                <th scope="col">Opened</th>
                <th scope="col">View</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const cid = complianceCaseId(row)
                const statusText = plainComplianceLabel(row.statusLabel, row.status)
                return (
                  <tr key={cid}>
                    <td>{complianceCaseTitleText(row)}</td>
                    <td>
                      {statusText ? (
                        <StatusBadge status={row.status ?? statusText}>{statusText}</StatusBadge>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td>{row.assignee ? plainPerson(row.assignee) : 'Unassigned'}</td>
                    <td>{formatLagosTime(row.slaDueAt) ?? '—'}</td>
                    <td>{formatLagosTime(complianceCaseOpenedAt(row)) ?? '—'}</td>
                    <td>
                      <Link
                        className="text-sm font-semibold text-accent-text underline"
                        aria-label={`View case ${complianceCaseTitleText(row)}`}
                        to={`/compliance/cases/${encodeURIComponent(cid)}?institutionId=${encodeURIComponent(institutionId)}`}
                      >
                        View
                      </Link>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </LedgerTable>
        ))}
      </LedgerSection>

      <LedgerSection className="mb-4" title={<>Holds on money</>}>
        {sectionBody(holds, 'No holds for this institution.', (rows) => (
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
              {rows.map((row) => (
                <tr key={row.id ?? row.holdId}>
                  <td>{plainComplianceText(row.reason, 'Hold')}</td>
                  <td>
                    <Money amountMinor={row.amountMinor} currency={row.currency} />
                  </td>
                  <td>{row.accountId || row.paymentId ? shortRef(row.accountId ?? row.paymentId) : '—'}</td>
                  <td>{plainPerson(row.placedBy)}</td>
                  <td>{formatLagosTime(row.createdAt) ?? '—'}</td>
                  <td>{row.status ? <StatusBadge status={row.status} /> : '—'}</td>
                </tr>
              ))}
            </tbody>
          </LedgerTable>
        ))}
      </LedgerSection>

      <LedgerSection className="mb-4" title={<>Screening results</>}>
        {sectionBody(screening, 'No screening results for this institution.', (rows) => (
          <LedgerTable label="Screening results">
            <thead>
              <tr>
                <th scope="col">Screening</th>
                <th scope="col">Reason</th>
                <th scope="col">Risk score</th>
                <th scope="col">Approved</th>
                <th scope="col">Sanctions list</th>
                <th scope="col">Vendor</th>
                <th scope="col">Screened</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td>
                    <CopyableRef id={row.id} label="screening reference" />
                  </td>
                  <td>{plainComplianceText(row.reason, 'Hold')}</td>
                  <td>{row.riskScore ?? '—'}</td>
                  <td>{row.approved === undefined ? '—' : row.approved ? 'Yes' : 'No'}</td>
                  <td>{plainComplianceText(row.sanctionsListStatus)}</td>
                  <td>{row.vendor ? plainComplianceText(row.vendor) : 'None'}</td>
                  <td>{formatLagosTime(row.createdAt) ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </LedgerTable>
        ))}
      </LedgerSection>

      <LedgerSection className="mb-4" title={<>Travel Rule records</>}>
        {sectionBody(travel, 'No Travel Rule records for this institution.', (rows) => (
          <LedgerTable label="Travel Rule records">
            <thead>
              <tr>
                <th scope="col">Exchange</th>
                <th scope="col">Originator</th>
                <th scope="col">Beneficiary</th>
                <th scope="col">Asset</th>
                <th scope="col">Amount</th>
                <th scope="col">Vendor</th>
                <th scope="col">Status</th>
                <th scope="col">Created</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td>
                    <CopyableRef id={row.exchangeId ?? row.id} label="exchange reference" />
                  </td>
                  <td>{cleanDisplayName(row.originator) ?? (row.originator ? 'Name not reported' : '—')}</td>
                  <td>{cleanDisplayName(row.beneficiary) ?? (row.beneficiary ? 'Name not reported' : '—')}</td>
                  <td>{row.asset ? row.asset.trim().toUpperCase() : '—'}</td>
                  <td>{row.amount ?? '—'}</td>
                  <td>{plainComplianceText(row.vendor, 'Unavailable')}</td>
                  <td>{row.status ? <StatusBadge status={row.status} /> : '—'}</td>
                  <td>{formatLagosTime(row.createdAt) ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </LedgerTable>
        ))}
      </LedgerSection>
    </>
  )
}
