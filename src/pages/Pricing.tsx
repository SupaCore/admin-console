import { useEffect, useState } from 'react'
import { FilterBar, FilterField, MetricCard, MetricsRow, Money, PageHeader, StatusBadge, LedgerTable } from '../components/ui'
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
    institutions.data?.find((i) => (i.institutionId ?? i.id) === institutionId)?.name ??
    (institutionId ? `Institution not reported (ref ${institutionId.slice(0, 8)}…)` : '')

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
      {institutions.state && !institutions.loading ? (
        <p className="mb-3 text-sm text-fg-muted" role="status">
          The institution list could not be read — exchange rates and routing below are
          platform-wide and still shown. Use Refresh to try again.
        </p>
      ) : null}
      <div className="mb-4 grid gap-3 md:grid-cols-2">
        {institutions.loading ? (
          <p className="text-sm text-fg-muted" role="status">Loading institutions…</p>
        ) : (
          <InstitutionPicker institutions={institutions.data ?? []} value={institutionId} onChange={setInstitutionId} label="Institution scope (fees)" />
        )}
        <p className="self-end text-sm text-fg-muted">
          {institutionId ? `Fees below are ${institutionName}'s only. Exchange rates and routing are platform-wide.` : 'Pick an institution to see its fees. Exchange rates and routing are platform-wide.'}
        </p>
      </div>
      <MetricsRow>
        <MetricCard label="Exchange rates (platform)" value={fx.state ? 'Unavailable' : fx.data?.length ?? '—'} hint={fx.state ? 'Could not be read — not zero' : fx.data?.length === 0 ? 'None configured' : fx.data?.some(isStale) ? 'Some rates are stale' : fx.data?.some((q) => freshness(q) === 'unknown') ? 'Some rates have no expiry reported — freshness unknown' : fx.data?.some((q) => freshness(q) === 'expiring-soon') ? 'Some rates expire within an hour' : 'Current'} />
        <MetricCard label="Fee schedules" value={fees.state ? 'Unavailable' : fees.data?.items.length ?? '—'} hint={fees.state ? 'Could not be read — not zero' : fees.data?.items.length === 0 ? `None configured for ${institutionName}` : institutionName} />
        <MetricCard label="Routing rules (platform)" value={routing.state ? 'Unavailable' : routing.data?.length ?? '—'} hint={routing.state ? 'Could not be read — not zero' : routing.data?.length === 0 ? 'None configured' : undefined} />
        <MetricCard label="Stale rates" value={fx.state ? 'Unavailable' : fx.data?.filter(isStale).length ?? '—'} hint="Expired — do not use" />
      </MetricsRow>
      <FilterBar>
        <FilterField label="Search fees and routes by name">
          <Input aria-label="Search fees and routes" placeholder="Fee, corridor, rail or provider" value={search} onChange={(e) => setSearch(e.target.value)} />
        </FilterField>
      </FilterBar>

      {(visibleFx.length > 0 || visibleFees.length > 0 || visibleRouting.length > 0) ? (
        <div className="mb-4 grid gap-4 lg:grid-cols-3">
          {visibleFx.length > 0 ? <BreakdownDonut title="Rates shown by freshness" rows={visibleFx} labelOf={(q) => freshness(q) === 'unknown' ? 'expiry not reported' : freshness(q)} centreLabel="shown" /> : null}
          {visibleFees.length > 0 ? <BreakdownDonut title="Fees shown by currency" rows={visibleFees} labelOf={(r) => (r.currency ? r.currency.toUpperCase() : 'currency not reported')} centreLabel="shown" /> : null}
          {visibleRouting.length > 0 ? <BreakdownDonut title="Routes shown by rail" rows={visibleRouting} labelOf={(r) => (r.rail ? railLabel(r.rail) : r.provider ?? 'rail not reported')} centreLabel="shown" /> : null}
        </div>
      ) : null}
      <ExportShareBar filename="fees-and-routing.csv" headers={['kind','name','detail','rate/priority']} rows={[...visibleFees.map((r) => ['fee', r.name ?? r.feeType ?? '', r.currency ?? '', r.rateBps ?? '']), ...visibleRouting.map((r) => ['route', r.name ?? '', r.corridor ?? '', r.priority ?? ''])]} />
      <SectionCard
        title="Exchange rates"
        section={fx}
        isEmpty={(fx.data ?? []).length === 0}
        emptyText="No exchange rates yet. Add a rate before settlements that need currency conversion can be priced."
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
        emptyText={fees.data?.state === 'empty' && fees.data.emptyLabel ? fees.data.emptyLabel : `No fee schedules yet for ${institutionName || 'this institution'}. Create the first one below; a checker must approve it.`}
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
                      <span className="block text-xs text-fg-muted">
                        {row.currency ?? ''}
                        {row.id ?? row.scheduleId ? ` · ref ${(row.id ?? row.scheduleId)!.slice(0, 8)}…` : ''}
                      </span>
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
        emptyText="No routing rules yet. Create one below; a checker must approve it before it takes effect."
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
