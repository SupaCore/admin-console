import { useEffect, useState } from 'react'
import { FilterBar, FilterField, MetricCard, MetricsRow, Money, PageHeader, StatusBadge, LedgerTable } from '../components/ui'
import RefreshBar from '../components/RefreshBar'
import { Input } from '@heroui/react'
import {
  fetchFeeSchedules,
  fetchFxQuotes,
  fetchInstitutions,
  fetchRoutingRules,
  type FxQuote,
} from '../api'
import { formatLagosTime, percentTextFromBps } from '../lib/money'
import RuleChangeForm from './RuleChangeForm'
import { BreakdownDonut, ExportShareBar } from './waveC'
import { sessionInstitutionDefault, useSessionInstitutionId } from './wave5-plain'
import { ChangeRequestsCard, InstitutionPicker, SectionCard, useSection } from './ruleSections'

/**
 * Fees, exchange rates & routing (Wave 2).
 *
 * Each section loads on its own with a skeleton that always ends
 * (10s watchdog + plain error with Retry) — one failing call can no
 * longer hang the whole page. Fees load for the institution picked by
 * name, because the fee service requires an institution. Changes use
 * structured plain fields with a checker diff; nothing edits live.
 */
function isStale(quote: FxQuote): boolean {
  if (!quote.expiresAt) return false
  const expiry = new Date(quote.expiresAt)
  return !Number.isNaN(expiry.getTime()) && expiry.getTime() < Date.now()
}

export default function Pricing() {
  const [institutionId, setInstitutionId] = useState('')
  const [refreshKey, setRefreshKey] = useState(0)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [search, setSearch] = useState('')

  const institutions = useSection(() => fetchInstitutions(), [])
  const fx = useSection(() => fetchFxQuotes(), [refreshKey])
  const fees = useSection(
    institutionId ? () => fetchFeeSchedules(institutionId) : null,
    [institutionId, refreshKey],
  )
  const routing = useSection(() => fetchRoutingRules(), [refreshKey])

  const sectionsLoading = fx.loading || fees.loading || routing.loading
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
    institutions.data?.find((i) => (i.institutionId ?? i.id) === institutionId)?.name ??
    institutionId

  const needle = search.trim().toLowerCase()
  const visibleFx = (fx.data ?? []).filter((q) => !needle || [q.pair, q.fromCurrency, q.toCurrency, q.source].filter(Boolean).join(' ').toLowerCase().includes(needle))
  const visibleFees = (fees.data ?? []).filter((row) => !needle || [row.name, row.feeType, row.currency, row.corridor, row.asset].filter(Boolean).join(' ').toLowerCase().includes(needle))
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
      <MetricsRow>
        <MetricCard label="Exchange rates" value={fx.data?.length ?? '—'} hint={fx.data?.some(isStale) ? 'Some rates are stale' : undefined} />
        <MetricCard label="Fee schedules" value={fees.data?.length ?? '—'} hint={institutionName || undefined} />
        <MetricCard label="Routing rules" value={routing.data?.length ?? '—'} />
        <MetricCard label="Institutions" value={institutions.data?.length ?? '—'} />
      </MetricsRow>
      <FilterBar>
        <FilterField label="Search fees and routes by name">
          <Input aria-label="Search fees and routes" placeholder="Fee, corridor, rail or provider" value={search} onChange={(e) => setSearch(e.target.value)} />
        </FilterField>
      </FilterBar>

      <div className="mb-4 grid gap-4 lg:grid-cols-3">
        <BreakdownDonut title="Rates shown by freshness" rows={visibleFx} labelOf={(q) => isStale(q) ? 'expired' : 'current'} centreLabel="shown" />
        <BreakdownDonut title="Fees shown by currency" rows={visibleFees} labelOf={(r) => r.currency ?? 'unknown'} centreLabel="shown" />
        <BreakdownDonut title="Routes shown by rail" rows={visibleRouting} labelOf={(r) => r.rail ?? r.provider ?? 'unknown'} centreLabel="shown" />
      </div>
      <ExportShareBar filename="fees-and-routing.csv" headers={['kind','name','detail','rate/priority']} rows={[...visibleFees.map((r) => ['fee', r.name ?? r.feeType ?? '', r.currency ?? '', r.rateBps ?? '']), ...visibleRouting.map((r) => ['route', r.name ?? '', r.corridor ?? '', r.priority ?? ''])]} />
      <SectionCard
        title="Exchange rates"
        section={fx}
        isEmpty={(fx.data ?? []).length === 0}
        emptyText="No exchange rates were returned. That means no rate is available — it is not a zero rate."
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
                  <td>{quote.source ?? 'unavailable'}</td>
                  <td>{formatLagosTime(quote.quotedAt) ?? '—'}</td>
                  <td>{formatLagosTime(quote.expiresAt) ?? '—'}</td>
                  <td>
                    {isStale(quote) ? (
                      <StatusBadge status="expired" variant="danger">
                        expired — stale rate, do not use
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
        isEmpty={Boolean(institutionId) && (fees.data ?? []).length === 0}
        emptyText={`No fee schedules for ${institutionName || 'this institution'} yet. You can file the first one below.`}
      >
        <div className="mb-3 max-w-sm">
          <InstitutionPicker
            institutions={institutions.data ?? []}
            value={institutionId}
            onChange={setInstitutionId}
          />
          {institutions.state && !institutions.loading ? (
            <p className="mt-1 text-xs text-fg-muted">
              The institution list could not be loaded, so type the reference instead.
            </p>
          ) : null}
        </div>
        {!institutionId ? (
          <p className="text-sm text-fg-muted">Pick an institution to see its fees.</p>
        ) : (fees.data ?? []).length > 0 ? (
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
                      <span className="block text-xs text-fg-muted">
                        {row.currency ?? ''}
                        {row.id ?? row.scheduleId ? ` · ${row.id ?? row.scheduleId}` : ''}
                      </span>
                    </td>
                    <td>
                      {row.rateBps != null ? `${percentTextFromBps(row.rateBps)}%` : '—'}
                    </td>
                    <td>
                      {row.minFee != null ? (
                        <Money amountMinor={row.minFee} currency={row.currency ?? 'USD'} />
                      ) : (
                        '—'
                      )}
                    </td>
                    <td>
                      {row.capFee ? (
                        <Money amountMinor={row.capFee} currency={row.currency ?? 'USD'} />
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
        emptyText="No routing rules were returned. You can file a routing change below; it takes effect only after checker approval."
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
        triggerLabel="File a fee or routing change"
        kinds={['fee', 'routing']}
        defaultKind="fee"
        institutions={institutions.data ?? []}
        institutionId={institutionId}
        onInstitutionChange={setInstitutionId}
        fees={fees.data ?? []}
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
