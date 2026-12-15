import { useEffect, useState } from 'react'
import { Input } from '@heroui/react'
import { FilterBar, FilterField, MetricCard, MetricsRow, Money, PageHeader, StatusBadge, LedgerTable } from '../components/ui'
import RefreshBar from '../components/RefreshBar'
import { fetchInstitutions, fetchPolicy, fetchRiskLimits } from '../api'
import { formatLagosTime } from '../lib/money'
import RuleChangeForm from './RuleChangeForm'
import { BreakdownDonut, ExportShareBar } from './waveC'
import { sessionInstitutionDefault, useSessionInstitutionId } from './wave5-plain'
import { ChangeRequestsCard, InstitutionPicker, SectionCard, useSection } from './ruleSections'

/**
 * Policies & risk limits (Wave 2).
 *
 * Policies load for a region (the backend requires one — calling
 * without it hung this page) and risk limits load for the institution
 * picked by name. Each section loads independently with a skeleton
 * that always ends. Changes use structured plain fields, normal
 * amounts, and a checker diff; nothing edits live.
 */
export default function Policy() {
  const [region, setRegion] = useState('NG')
  const [regionInput, setRegionInput] = useState('NG')
  const [institutionId, setInstitutionId] = useState('')
  const [refreshKey, setRefreshKey] = useState(0)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [search, setSearch] = useState('')

  const institutions = useSection(() => fetchInstitutions(), [])
  const policies = useSection(() => fetchPolicy(region), [region, refreshKey])
  const risk = useSection(
    institutionId ? () => fetchRiskLimits(institutionId) : null,
    [institutionId, refreshKey],
  )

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

  const visiblePolicies = (policies.data ?? []).filter((row) => !search.trim() || [row.name, row.description, row.region, row.status].filter(Boolean).join(' ').toLowerCase().includes(search.trim().toLowerCase()))
  return (
    <>
      <PageHeader
        title="Policies & risk limits"
      />
      <RefreshBar
        lastUpdated={lastUpdated}
        loading={policies.loading || risk.loading}
        onRefresh={() => {
          setLastUpdated(new Date())
          setRefreshKey((k) => k + 1)
        }}
      />
      <MetricsRow>
        <MetricCard label="Policies" value={policies.data?.length ?? '—'} hint={`Region ${region}`} />
        <MetricCard label="Risk limits" value={risk.data?.length ?? '—'} hint={institutionName || undefined} />
        <MetricCard label="Institutions" value={institutions.data?.length ?? '—'} />
        <MetricCard label="Active policies" value={policies.data?.filter((p) => (p.status ?? '').toLowerCase() === 'active').length ?? '—'} />
      </MetricsRow>
      <FilterBar>
        <FilterField label="Search policies by name">
          <Input aria-label="Search policies" placeholder="Policy name or description" value={search} onChange={(e) => setSearch(e.target.value)} />
        </FilterField>
      </FilterBar>

      <div className="mb-4 grid gap-4 lg:grid-cols-2">
        <BreakdownDonut title="Policies shown by status" rows={visiblePolicies} labelOf={(r) => (r.status ?? 'unknown').toLowerCase()} centreLabel="shown" />
        <BreakdownDonut title="Risk limits by currency" rows={risk.data ?? []} labelOf={(r) => r.currency ?? 'unknown'} centreLabel="limits" />
      </div>
      <ExportShareBar filename="policies.csv" headers={['policy','status','region','version']} rows={visiblePolicies.map((r) => [r.name, r.status ?? '', r.region ?? region, r.currentVersion ?? r.version ?? ''])} />
      <SectionCard
        title="Policies"
        section={policies}
        isEmpty={(policies.data ?? []).length === 0}
        emptyText={`No policies for region ${region} yet. That does not mean there are no limits — it means none were returned for this region.`}
      >
        <label className="mb-3 flex max-w-xs flex-col gap-1 text-sm text-fg-muted">
          Region
          <Input
            aria-label="Region"
            value={regionInput}
            onChange={(e) => setRegionInput(e.target.value.toUpperCase())}
            onBlur={() => {
              const next = regionInput.trim().toUpperCase()
              if (next && next !== region) setRegion(next)
            }}
            placeholder="NG"
          />
        </label>
        {(policies.data ?? []).length > 0 ? (
          <LedgerTable label="Policies">
              <thead>
                <tr>
                  <th scope="col">Policy</th>
                <th scope="col">Status</th>
                <th scope="col">Version</th>
                <th scope="col">Limits</th>
                <th scope="col">Last updated</th>
                </tr>
              </thead>
              <tbody>
                {visiblePolicies.map((row) => (
                  <tr key={row.id ?? row.policyId ?? row.ruleId ?? row.name}>
                    <td>
                      {row.name}
                      <span className="block text-xs text-fg-muted">
                        {row.region ?? region}
                        {row.description ? ` · ${row.description}` : ''}
                      </span>
                    </td>
                    <td>
                      {row.status ? <StatusBadge status={row.status.toLowerCase()} /> : '—'}
                    </td>
                    <td>
                      {row.currentVersion != null ? `v${row.currentVersion}` : (row.version ?? '—')}
                    </td>
                    <td>
                      {(row.limits ?? []).length === 0
                        ? '—'
                        : (row.limits ?? []).map((limit, index) => (
                            <span key={index} className="block text-sm">
                              {limit.scope ?? limit.corridor ?? 'Limit'}
                              {limit.minAmountMinor != null ? (
                                <>
                                  {' · from '}
                                  <Money
                                    amountMinor={limit.minAmountMinor}
                                    currency={limit.currency ?? 'USD'}
                                  />
                                </>
                              ) : null}
                              {limit.maxAmountMinor != null ? (
                                <>
                                  {' · up to '}
                                  <Money
                                    amountMinor={limit.maxAmountMinor}
                                    currency={limit.currency ?? 'USD'}
                                  />
                                </>
                              ) : null}
                            </span>
                          ))}
                    </td>
                    <td>
                      {formatLagosTime(row.updatedAt ?? row.effectiveFrom ?? row.effectiveAt) ?? '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
          </LedgerTable>
        ) : null}
      </SectionCard>

      <SectionCard
        title="Risk limits"
        section={risk}
        isEmpty={Boolean(institutionId) && (risk.data ?? []).length === 0}
        emptyText={`No risk limit set for ${institutionName || 'this institution'} yet. File one below.`}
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
          <p className="text-sm text-fg-muted">Pick an institution to see its risk limits.</p>
        ) : (risk.data ?? []).length > 0 ? (
          <LedgerTable label="Risk limits">
              <thead>
                <tr>
                  <th scope="col">Institution</th>
                <th scope="col">Currency</th>
                <th scope="col">Highest exposure</th>
                <th scope="col">Last updated</th>
                </tr>
              </thead>
              <tbody>
                {(risk.data ?? []).map((row, index) => {
                  const max = row.maxExposure ?? row.maxAmountMinor
                  return (
                    <tr key={row.limitId ?? `${row.institutionId}-${row.currency}-${index}`}>
                      <td>{institutionName || row.institutionId || '—'}</td>
                      <td>{row.currency ?? '—'}</td>
                      <td>
                        {max === null || max === undefined ? (
                          <span className="text-fg-muted">unavailable</span>
                        ) : (
                          <Money amountMinor={max} currency={row.currency ?? 'USD'} />
                        )}
                      </td>
                      <td>{formatLagosTime(row.updatedAt) ?? '—'}</td>
                    </tr>
                  )
                })}
              </tbody>
          </LedgerTable>
        ) : null}
      </SectionCard>

      <RuleChangeForm
        presentation="modal"
        triggerLabel="File a policy or limit change"
        kinds={['policy', 'limit']}
        defaultKind="policy"
        institutions={institutions.data ?? []}
        institutionId={institutionId}
        onInstitutionChange={setInstitutionId}
        policies={policies.data ?? []}
        riskLimits={risk.data ?? []}
        onSubmitted={() => setRefreshKey((k) => k + 1)}
      />

      <ChangeRequestsCard
        title="Policy & risk changes waiting for a checker"
        kinds={['policy', 'limit']}
        refreshKey={refreshKey}
      />
    </>
  )
}
