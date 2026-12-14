import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Alert, Table } from '@heroui/react'
import { Money, PageHeader, StatusBadge } from '../components/ui'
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

      <SectionCard
        title="Exchange rates"
        description="Rates with their source and expiry. An expired rate is marked stale and must not be used."
        section={fx}
        isEmpty={(fx.data ?? []).length === 0}
        emptyText="No exchange rates were returned. That means no rate is available — it is not a zero rate."
      >
        <Table aria-label="Exchange rates">
          <Table.Content>
            <Table.Header>
              <Table.Column isRowHeader>Pair</Table.Column>
              <Table.Column>Rate</Table.Column>
              <Table.Column>Source</Table.Column>
              <Table.Column>Quoted at</Table.Column>
              <Table.Column>Expires</Table.Column>
              <Table.Column>Freshness</Table.Column>
            </Table.Header>
            <Table.Body>
              {(fx.data ?? []).map((quote, index) => (
                <Table.Row key={quote.pair ?? `${quote.fromCurrency}-${quote.toCurrency}-${index}`}>
                  <Table.Cell>
                    {quote.pair ?? `${quote.fromCurrency ?? '—'} → ${quote.toCurrency ?? '—'}`}
                  </Table.Cell>
                  <Table.Cell>
                    <span className="font-mono">{quote.rate ?? 'unavailable'}</span>
                  </Table.Cell>
                  <Table.Cell>{quote.source ?? 'unavailable'}</Table.Cell>
                  <Table.Cell>{formatLagosTime(quote.quotedAt) ?? '—'}</Table.Cell>
                  <Table.Cell>{formatLagosTime(quote.expiresAt) ?? '—'}</Table.Cell>
                  <Table.Cell>
                    {isStale(quote) ? (
                      <StatusBadge status="expired" variant="danger">
                        expired — stale rate, do not use
                      </StatusBadge>
                    ) : (
                      <StatusBadge status="current" variant="success">
                        current
                      </StatusBadge>
                    )}
                  </Table.Cell>
                </Table.Row>
              ))}
            </Table.Body>
          </Table.Content>
        </Table>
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
          <Table aria-label="Fee schedules">
            <Table.Content>
              <Table.Header>
                <Table.Column isRowHeader>Fee</Table.Column>
                <Table.Column>Rate</Table.Column>
                <Table.Column>Lowest fee</Table.Column>
                <Table.Column>Highest fee</Table.Column>
                <Table.Column>Applies to</Table.Column>
              </Table.Header>
              <Table.Body>
                {(fees.data ?? []).map((row) => (
                  <Table.Row key={row.id ?? row.scheduleId}>
                    <Table.Cell>
                      {row.name ?? row.feeType ?? 'Fee'}
                      <span className="block text-xs text-fg-muted">
                        {row.currency ?? ''}
                        {row.id ?? row.scheduleId ? ` · ${row.id ?? row.scheduleId}` : ''}
                      </span>
                    </Table.Cell>
                    <Table.Cell>
                      {row.rateBps != null ? `${percentTextFromBps(row.rateBps)}%` : '—'}
                    </Table.Cell>
                    <Table.Cell>
                      {row.minFee != null ? (
                        <Money amountMinor={row.minFee} currency={row.currency ?? 'USD'} />
                      ) : (
                        '—'
                      )}
                    </Table.Cell>
                    <Table.Cell>
                      {row.capFee ? (
                        <Money amountMinor={row.capFee} currency={row.currency ?? 'USD'} />
                      ) : (
                        'No cap'
                      )}
                    </Table.Cell>
                    <Table.Cell>
                      {[row.corridor, row.asset].filter(Boolean).join(' · ') || 'Everywhere'}
                    </Table.Cell>
                  </Table.Row>
                ))}
              </Table.Body>
            </Table.Content>
          </Table>
        ) : null}
      </SectionCard>

      <SectionCard
        title="Routing"
        description="How payments choose a rail or provider, in priority order."
        section={routing}
        isEmpty={(routing.data ?? []).length === 0}
        emptyText="No routing rules were returned. You can file a routing change below; it takes effect only after checker approval."
      >
        <Table aria-label="Routing rules">
          <Table.Content>
            <Table.Header>
              <Table.Column isRowHeader>Route</Table.Column>
              <Table.Column>Corridor</Table.Column>
              <Table.Column>Rail / provider</Table.Column>
              <Table.Column>Priority</Table.Column>
              <Table.Column>When it applies</Table.Column>
              <Table.Column>What happens</Table.Column>
            </Table.Header>
            <Table.Body>
              {(routing.data ?? []).map((row, index) => (
                <Table.Row key={row.ruleId ?? row.id ?? row.name ?? index}>
                  <Table.Cell>{row.name ?? row.corridor ?? 'Route'}</Table.Cell>
                  <Table.Cell>{row.corridor ?? '—'}</Table.Cell>
                  <Table.Cell>{row.rail ?? row.provider ?? '—'}</Table.Cell>
                  <Table.Cell>{row.priority ?? '—'}</Table.Cell>
                  <Table.Cell>{row.condition ?? 'Always'}</Table.Cell>
                  <Table.Cell>{row.action ?? '—'}</Table.Cell>
                </Table.Row>
              ))}
            </Table.Body>
          </Table.Content>
        </Table>
      </SectionCard>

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
