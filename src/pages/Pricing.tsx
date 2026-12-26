import { useEffect, useState } from 'react'
import { FilterBar, FilterField, MetricCard, MetricsRow, Money, PageHeader, Skeleton, StatusBadge, LedgerTable } from '../components/ui'
import RefreshBar from '../components/RefreshBar'
import { Input } from '@heroui/react'
import {
  fetchFeeSchedulesPage,
  fetchFxQuotes,
  fetchInstitutions,
  fetchRoutingRules,
  type FxQuote,
} from '../api'
import { formatLagosTime, percentTextFromBps } from '../lib/money'
import { railLabel } from '../lib/labels'
import RuleChangeForm from './RuleChangeForm'
import { BreakdownDonut, ExportShareBar } from './waveC'
import { sessionInstitutionDefault, useSessionInstitutionId } from './wave5-plain'
import { ChangeRequestsCard, InstitutionPicker, SectionCard, useSection, type Section } from './ruleSections'

/**
 * Fees, exchange rates & routing (Wave 2).
 *
 * Each section loads on its own with a skeleton that always ends
 * (10s watchdog + plain error with Retry) — one failing call can no
 * longer hang the whole page. Fees load for the institution picked by
 * name, because the fee service requires an institution. Changes use
 * structured plain fields with a checker diff; nothing edits live.
 */
function freshness(quote: FxQuote): 'expired' | 'expiring-soon' | 'unknown' | 'current' {
  if (!quote.expiresAt) return 'unknown'
  const expiry = new Date(quote.expiresAt)
  if (Number.isNaN(expiry.getTime())) return 'unknown'
  const ms = expiry.getTime() - Date.now()
  if (ms < 0) return 'expired'
  if (ms < 60 * 60 * 1000) return 'expiring-soon'
  return 'current'
}
function isStale(quote: FxQuote): boolean {
  return freshness(quote) === 'expired'
}

/**
 * Metric value for one section: a skeleton until the section has
 * settled, "Unavailable" only for a settled failure, the real count
 * (including a real 0) once read. A loading section must never flash
 * Unavailable or 0 beside a table that has not landed yet.
 */
function sectionMetric<T>(
  section: Section<T>,
  count: number | null | undefined,
  waiting = false,
  idle = false,
) {
  if (idle && !waiting) return '—'
  const loading =
    waiting ||
    section.loading ||
    section.state?.status === 'loading' ||
    (section.data === null && section.state === null)
  if (loading) return <Skeleton className="h-7 w-16" />
  if (section.state) return 'Unavailable'
  return count ?? '—'
}

export default function Pricing() {
  const [institutionId, setInstitutionId] = useState('')
  const [refreshKey, setRefreshKey] = useState(0)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [search, setSearch] = useState('')

  const institutions = useSection(() => fetchInstitutions(), [])
  const fx = useSection(() => fetchFxQuotes(), [refreshKey])
  const fees = useSection(
    institutionId ? () => fetchFeeSchedulesPage(institutionId) : null,
    [institutionId, refreshKey],
  )
  const routing = useSection(() => fetchRoutingRules(), [refreshKey])

  const sectionsLoading = institutions.loading || fx.loading || fees.loading || routing.loading
  useEffect(() => {
    if (!sectionsLoading && (fx.data || fees.data || routing.data)) setLastUpdated(new Date())
    // Stamp when a load cycle settles, including the first load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sectionsLoading])

  const sessionInstitutionId = useSessionInstitutionId()
  useEffect(() => {
    if (!institutionId) {
      // Session institution only — never default to the first directory
      // row (live: a TEST institution while the session was another).
      // No matching session institution: picker stays unselected.
      const fallback = sessionInstitutionDefault(institutions.data, sessionInstitutionId)
      if (fallback) setInstitutionId(fallback)
    }
  }, [institutions.data, institutionId, sessionInstitutionId])

  const institutionName =
    institutions.data?.find((i) => (i.institutionId ?? i.id) === institutionId)?.name?.trim() ??
    (institutionId ? 'Institution not reported' : '')

  const needle = search.trim().toLowerCase()
  const visibleFx = (fx.data ?? []).filter((q) => !needle || [q.pair, q.fromCurrency, q.toCurrency, q.source].filter(Boolean).join(' ').toLowerCase().includes(needle))
  const visibleFees = (fees.data?.items ?? []).filter((row) => !needle || [row.name, row.feeType, row.currency, row.corridor, row.asset].filter(Boolean).join(' ').toLowerCase().includes(needle))
  const visibleRouting = (routing.data ?? []).filter((row) => !needle || [row.name, row.corridor, row.rail, row.provider, row.condition, row.action].filter(Boolean).join(' ').toLowerCase().includes(needle))
  return (
    <>
      <PageHeader
        title="Fees, exchange rates & routing"
      />
      <RefreshBar
        lastUpdated={lastUpdated}
        loading={sectionsLoading}
        onRefresh={() => {
          setLastUpdated(new Date())
          setRefreshKey((k) => k + 1)
        }}
      />
      <div className="mb-4 max-w-md">
        {institutions.loading || institutions.state?.status === 'loading' ? (
          <div role="status" aria-label="Institution" className="flex min-h-10 items-center">
            <Skeleton className="h-4 w-40" />
          </div>
        ) : (
          <InstitutionPicker
            institutions={institutions.data ?? []}
            value={institutionId}
            onChange={setInstitutionId}
            label="Institution"
            hint={
              institutionId &&
              institutionId === sessionInstitutionDefault(institutions.data, sessionInstitutionId)
                ? 'Your institution, preselected from your session — choose another if needed.'
                : undefined
            }
          />
        )}
      </div>
      <MetricsRow className="items-start">
        <MetricCard compact label="Exchange rates" value={sectionMetric(fx, fx.data?.length)} />
        <MetricCard
          compact
          label="Fee schedules"
          value={sectionMetric(
            fees,
            institutionId ? fees.data?.items.length : null,
            institutions.loading ||
              institutions.state?.status === 'loading' ||
              Boolean(institutionId && fees.data === null && !fees.state),
            !institutionId,
          )}
        />
        <MetricCard compact label="Routing rules" value={sectionMetric(routing, routing.data?.length)} />
        <MetricCard compact label="Stale rates" value={sectionMetric(fx, fx.data?.filter(isStale).length)} />
      </MetricsRow>
      <FilterBar>
        <FilterField label="Search">
          <Input aria-label="Search fees and routes" placeholder="Fee, corridor, rail or provider" value={search} onChange={(e) => setSearch(e.target.value)} />
        </FilterField>
      </FilterBar>

      {!sectionsLoading && (visibleFx.length > 0 || visibleFees.length > 0 || visibleRouting.length > 0) ? (
        <div className="mb-4 grid gap-4 lg:grid-cols-3">
          {visibleFx.length > 0 ? <BreakdownDonut title="Rates shown by freshness" rows={visibleFx} labelOf={(q) => freshness(q) === 'unknown' ? 'expiry not reported' : freshness(q)} centreLabel="shown" /> : null}
          {visibleFees.length > 0 ? <BreakdownDonut title="Fees shown by currency" rows={visibleFees} labelOf={(r) => (r.currency ? r.currency.toUpperCase() : 'currency not reported')} centreLabel="shown" /> : null}
          {visibleRouting.length > 0 ? <BreakdownDonut title="Routes shown by rail" rows={visibleRouting} labelOf={(r) => (r.rail ? railLabel(r.rail) : r.provider ?? 'rail not reported')} centreLabel="shown" /> : null}
        </div>
      ) : null}
      {!sectionsLoading ? (
        /* Export works on exactly the fee/route rows shown.
           With zero rows the button is disabled (ExportCsvButton
           disables on an empty row set) and must LOOK disabled:
           the shared disabled wash (subtle bg, muted text) is
           near-identical to an enabled secondary button, so
           this bar adds a dashed border and reduced opacity
           for its disabled button, plus the reason as a title. */
        <div
          title={visibleFees.length + visibleRouting.length === 0 ? 'Nothing to export — no fee or routing rows are shown' : undefined}
          className="[&_button:disabled]:border-dashed [&_button:disabled]:opacity-60! [&_button:disabled]:cursor-not-allowed!"
        >
          <ExportShareBar filename="fees-and-routing.csv" headers={['kind','name','detail','rate/priority']} rows={[...visibleFees.map((r) => ['fee', r.name ?? r.feeType ?? '', r.currency ?? '', r.rateBps ?? '']), ...visibleRouting.map((r) => ['route', r.name ?? '', r.corridor ?? '', r.priority ?? ''])]} />
        </div>
      ) : null}
      <SectionCard
        title="Exchange rates"
        section={fx}
        isEmpty={(fx.data ?? []).length === 0}
        emptyText="No exchange rates yet."
      >
        <LedgerTable label="Exchange rates">
            <thead>
              <tr>
                <th scope="col">Pair</th>
              <th scope="col">Rate</th>
              <th scope="col">Source</th>
              <th scope="col">Quoted at</th>
              <th scope="col">Expires</th>
              <th scope="col">Freshness</th>
              </tr>
            </thead>
            <tbody>
              {visibleFx.map((quote, index) => (
                <tr key={quote.pair ?? `${quote.fromCurrency}-${quote.toCurrency}-${index}`}>
                  <td>
                    {quote.pair ?? `${quote.fromCurrency ?? '—'} → ${quote.toCurrency ?? '—'}`}
                  </td>
                  <td>
                    <span className="font-mono">{quote.rate ?? 'unavailable'}</span>
                  </td>
                  <td>{quote.source ?? 'Source not reported'}</td>
                  <td>{formatLagosTime(quote.quotedAt) ?? 'Not reported'}</td>
                  <td>{formatLagosTime(quote.expiresAt) ?? 'Expiry not reported'}</td>
                  <td>
                    {freshness(quote) === 'expired' ? (
                      <StatusBadge status="expired" variant="danger">
                        expired — stale rate, do not use
                      </StatusBadge>
                    ) : freshness(quote) === 'unknown' ? (
                      <StatusBadge status="unknown" variant="warning">
                        expiry not reported — freshness unknown
                      </StatusBadge>
                    ) : freshness(quote) === 'expiring-soon' ? (
                      <StatusBadge status="expiring" variant="warning">
                        expires within an hour — stale soon
                      </StatusBadge>
                    ) : (
                      <StatusBadge status="current" variant="success">
                        current
                      </StatusBadge>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
        </LedgerTable>
      </SectionCard>

      <SectionCard
        title="Fees"
        section={fees}
        isEmpty={Boolean(institutionId) && ((fees.data?.items ?? []).length === 0 || fees.data?.state === 'empty')}
        emptyText={fees.data?.state === 'empty' && fees.data.emptyLabel ? fees.data.emptyLabel : `No fee schedules yet for ${institutionName || 'this institution'}.`}
      >
        {!institutionId ? (
          <p className="text-sm text-fg-muted">Pick an institution to see its fees.</p>
        ) : (fees.data?.items ?? []).length > 0 ? (
          <LedgerTable label="Fee schedules">
              <thead>
                <tr>
                  <th scope="col">Fee</th>
                <th scope="col">Rate</th>
                <th scope="col">Lowest fee</th>
                <th scope="col">Highest fee</th>
                <th scope="col">Applies to</th>
                </tr>
              </thead>
              <tbody>
                {visibleFees.map((row) => (
                  <tr key={row.id ?? row.scheduleId}>
                    <td>
                      {row.name ?? row.feeType ?? 'Fee'}
                      {row.currency ? (
                        <span className="block text-xs text-fg-muted">{row.currency}</span>
                      ) : null}
                    </td>
                    <td>
                      {row.rateBps != null ? `${percentTextFromBps(row.rateBps)}%` : '—'}
                    </td>
                    <td>
                      {row.minFee != null ? (
                        <Money amountMinor={row.minFee} currency={row.currency} />
                      ) : (
                        '—'
                      )}
                    </td>
                    <td>
                      {row.capFee ? (
                        <Money amountMinor={row.capFee} currency={row.currency} />
                      ) : (
                        'No cap'
                      )}
                    </td>
                    <td>
                      {[row.corridor, row.asset].filter(Boolean).join(' · ') || 'Everywhere'}
                    </td>
                  </tr>
                ))}
              </tbody>
          </LedgerTable>
        ) : null}
      </SectionCard>

      <SectionCard
        title="Routing"
        section={routing}
        isEmpty={(routing.data ?? []).length === 0}
        emptyText="No routing rules yet."
      >
        <LedgerTable label="Routing rules">
            <thead>
              <tr>
                <th scope="col">Route</th>
              <th scope="col">Corridor</th>
              <th scope="col">Rail / provider</th>
              <th scope="col">Priority</th>
              <th scope="col">When it applies</th>
              <th scope="col">What happens</th>
              </tr>
            </thead>
            <tbody>
              {visibleRouting.map((row, index) => (
                <tr key={row.ruleId ?? row.id ?? row.name ?? index}>
                  <td>{row.name ?? row.corridor ?? 'Route'}</td>
                  <td>{row.corridor ?? '—'}</td>
                  <td>{row.rail ?? row.provider ?? '—'}</td>
                  <td>{row.priority ?? '—'}</td>
                  <td>{row.condition ?? 'Always'}</td>
                  <td>{row.action ?? '—'}</td>
                </tr>
              ))}
            </tbody>
        </LedgerTable>
      </SectionCard>

      <RuleChangeForm
        presentation="modal"
        triggerLabel="Create fee or routing rule"
        kinds={['fee', 'routing']}
        defaultKind="fee"
        institutions={institutions.data ?? []}
        institutionId={institutionId}
        onInstitutionChange={setInstitutionId}
        fees={fees.data?.items ?? []}
        routing={routing.data ?? []}
        onSubmitted={() => setRefreshKey((k) => k + 1)}
      />

      <ChangeRequestsCard
        title="Fee & routing changes waiting for a checker"
        kinds={['fx', 'fee', 'routing']}
        refreshKey={refreshKey}
      />

    </>
  )
}
