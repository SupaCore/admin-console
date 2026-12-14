import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Alert } from '@heroui/react'
import { FilterBar, FilterField, MetricCard, MetricsRow, Money, PageHeader, PlannedNote, StatusBadge, LedgerTable } from '../components/ui'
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

  useEffect(() => {
    const first = institutions.data?.[0]
    if (first && !institutionId) setInstitutionId(first.institutionId ?? first.id)
  }, [institutions.data, institutionId])

  const institutionName =
    institutions.data?.find((i) => (i.institutionId ?? i.id) === institutionId)?.name ??
    institutionId

  return (
    <>
      <PageHeader
        title="Fees, exchange rates & routing"
        description="See current exchange rates, the fees each institution pays, and how payments are routed. File a change below — a different person checks and approves it before anything changes live."
      />
      <RefreshBar
        lastUpdated={lastUpdated}
        loading={fx.loading || fees.loading || routing.loading}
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

      <SectionCard
        title="Exchange rates"
        description="Rates with their source and expiry. An expired rate is marked stale and must not be used."
        section={fx}
        isEmpty={(fx.data ?? []).length === 0}
        emptyText="No exchange rates were returned. That means no rate is available — it is not a zero rate."
      >
        <LedgerTable label="Exchange rates">
            <thead>
              <th scope="col">Pair</th>
              <th scope="col">Rate</th>
              <th scope="col">Source</th>
              <th scope="col">Quoted at</th>
              <th scope="col">Expires</th>
              <th scope="col">Freshness</th>
            </thead>
            <tbody>
              {(fx.data ?? []).map((quote, index) => (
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
        description="Fees are set per institution. Pick an institution by name to see its fee schedules."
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
                <th scope="col">Fee</th>
                <th scope="col">Rate</th>
                <th scope="col">Lowest fee</th>
                <th scope="col">Highest fee</th>
                <th scope="col">Applies to</th>
              </thead>
              <tbody>
                {(fees.data ?? []).filter((row) => !search.trim() || [row.name, row.feeType, row.currency, row.corridor, row.asset].filter(Boolean).join(' ').toLowerCase().includes(search.trim().toLowerCase())).map((row) => (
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
        description="How payments choose a rail or provider, in priority order."
        section={routing}
        isEmpty={(routing.data ?? []).length === 0}
        emptyText="No routing rules were returned. You can file a routing change below; it takes effect only after checker approval."
      >
        <LedgerTable label="Routing rules">
            <thead>
              <th scope="col">Route</th>
              <th scope="col">Corridor</th>
              <th scope="col">Rail / provider</th>
              <th scope="col">Priority</th>
              <th scope="col">When it applies</th>
              <th scope="col">What happens</th>
            </thead>
            <tbody>
              {(routing.data ?? []).filter((row) => !search.trim() || [row.name, row.corridor, row.rail, row.provider, row.condition, row.action].filter(Boolean).join(' ').toLowerCase().includes(search.trim().toLowerCase())).map((row, index) => (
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

      <PlannedNote title="Direct routing-rule editing">
        Routing changes are filed below for a checker; there is no direct create/edit/delete
        of a live routing rule in the console, and nothing here edits one in place.
      </PlannedNote>
      <RuleChangeForm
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

      <Alert className="mb-4 max-w-2xl">
        <Alert.Indicator />
        <Alert.Content>
          <Alert.Title>Fee or exchange-rate dispute?</Alert.Title>
          <Alert.Description>
            A dispute must name the settlement and the rate or fee that produced
            it. Find the settlement under{' '}
            <Link className="text-accent underline" to="/settlements">
              Settlements
            </Link>{' '}
            first, then file the correction above with that reference in the reason.
          </Alert.Description>
        </Alert.Content>
      </Alert>
    </>
  )
}
