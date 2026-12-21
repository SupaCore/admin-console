import { useEffect, useState } from 'react'
import { Input, ListBox, Select } from '@heroui/react'
import { FilterBar, FilterField, MetricCard, MetricsRow, Money, PageHeader, StatusBadge, LedgerTable } from '../components/ui'
import RefreshBar from '../components/RefreshBar'
import { fetchInstitutionsPage, fetchPolicyPage, fetchRiskLimits } from '../api'
import { groupCount, scopedCount, summaryCount } from '../lib/summaryCounts'
import { formatLagosTime } from '../lib/money'
import RuleChangeForm from './RuleChangeForm'
import { BreakdownDonut, CountsDonut, ExportShareBar } from './waveC'
import { policyNameLabel, sessionInstitutionDefault, useSessionInstitutionId } from './wave5-plain'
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
  const [institutionId, setInstitutionId] = useState('')
  const [refreshKey, setRefreshKey] = useState(0)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [search, setSearch] = useState('')

  const institutionsPage = useSection(() => fetchInstitutionsPage(), [])
  const institutions = { ...institutionsPage, data: institutionsPage.data?.items ?? null }
  const policiesPage = useSection(() => fetchPolicyPage(region), [region, refreshKey])
  const policies = { ...policiesPage, data: policiesPage.data?.items ?? null }
  const risk = useSection(
    institutionId ? () => fetchRiskLimits(institutionId) : null,
    [institutionId, refreshKey],
  )

  useEffect(() => {
    if (!policies.loading && !risk.loading && (policies.data || policies.state)) {
      setLastUpdated(new Date())
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [policies.loading, risk.loading, policies.data, risk.data])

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

  const REGION_NAMES: Record<string, string> = {
    NG: 'Nigeria', GH: 'Ghana', KE: 'Kenya', ZA: 'South Africa',
    GB: 'United Kingdom', US: 'United States', AE: 'UAE', SG: 'Singapore',
  }
  const regionOptions = Array.from(new Set([
    'NG',
    ...(institutions.data ?? []).map((i) => (i.jurisdiction ?? '').trim().toUpperCase()).filter((j) => /^[A-Z]{2}$/.test(j)),
    ...Object.keys(REGION_NAMES),
  ])).sort()
  const visiblePolicies = (policies.data ?? []).filter((row) => !search.trim() || [row.name, row.description, row.region, row.status].filter(Boolean).join(' ').toLowerCase().includes(search.trim().toLowerCase()))
  // Scope-aware counts: full-set only when meta.summary sent the
  // figure; the page-length fallback is labelled as this page, never
  // "all pages".
  const policyCount = scopedCount(
    summaryCount(policiesPage.data?.meta?.summary, 'total'),
    policies.data?.length ?? 0,
  )
  const institutionCount = scopedCount(
    summaryCount(institutionsPage.data?.meta?.summary, 'total'),
    institutions.data?.length ?? 0,
  )
  const activePolicyCount = scopedCount(
    groupCount(policiesPage.data?.meta?.summary?.byStatus, 'active'),
    policies.data?.filter((p) => (p.status ?? '').toLowerCase() === 'active').length ?? 0,
  )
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
        <MetricCard label={`Policies in ${region}`} value={policies.loading ? '—' : policies.data || policyCount.scope === 'full' ? policyCount.value : 'unavailable'} hint={`${REGION_NAMES[region] ?? region} · ${policyCount.scope === 'full' ? 'all pages' : 'on this page'}`} />
        <MetricCard label="Risk limits" value={!institutionId ? '—' : risk.loading ? '—' : (risk.data?.length ?? 'unavailable')} hint={institutionId ? `${institutionName}${institutionId === sessionInstitutionId ? ' (your institution)' : ''}` : 'Pick an institution'} />
        <MetricCard label="Institutions" value={institutions.data || institutionCount.scope === 'full' ? institutionCount.value : '—'} hint={institutionCount.scope === 'full' ? 'All institutions' : 'Returned page only'} />
        <MetricCard label={`Active policies in ${region}`} value={policies.loading ? '—' : policies.data || activePolicyCount.scope === 'full' ? activePolicyCount.value : 'unavailable'} hint={activePolicyCount.scope === 'full' ? 'All pages' : 'On this page'} />
      </MetricsRow>
      <p className="mb-3 text-sm text-fg-muted">
        Scope: policies are for region {REGION_NAMES[region] ?? region} ({region}) only; risk limits are for{' '}
        {institutionId ? institutionName : 'no institution yet — pick one below'}. Changing either scope reloads only that section.
      </p>
      <FilterBar>
        <FilterField label="Region">
          <Select aria-label="Region" selectedKey={region} onSelectionChange={(key) => { if (key != null) setRegion(String(key)) }}>
            <Select.Trigger><Select.Value /><Select.Indicator /></Select.Trigger>
            <Select.Popover><ListBox>
              {regionOptions.map((code) => (
                <ListBox.Item key={code} id={code} textValue={`${REGION_NAMES[code] ?? code} (${code})`}>{REGION_NAMES[code] ? `${REGION_NAMES[code]} (${code})` : code}</ListBox.Item>
              ))}
            </ListBox></Select.Popover>
          </Select>
        </FilterField>
        <FilterField label="Search policies by name">
          <Input aria-label="Search policies" placeholder="Policy name or description" value={search} onChange={(e) => setSearch(e.target.value)} />
        </FilterField>
      </FilterBar>

      <div className="mb-4 grid gap-4 lg:grid-cols-2">
        {policiesPage.data?.meta?.summary?.byStatus ? (
          <CountsDonut title={`Policies in ${region} by status (all pages)`} counts={policiesPage.data.meta.summary.byStatus} centreLabel="policies" />
        ) : (
          <BreakdownDonut title="Policies shown by status" rows={visiblePolicies} labelOf={(r) => (r.status ?? 'unknown').toLowerCase()} centreLabel="shown" />
        )}
        <BreakdownDonut title="Risk limits by currency" rows={risk.data ?? []} labelOf={(r) => (r.currency?.trim() && r.currency.trim().toUpperCase() !== 'XXX' ? r.currency.trim().toUpperCase() : 'Unknown currency')} centreLabel="limits" />
      </div>
      <ExportShareBar filename="policies.csv" headers={['policy','status','region','version']} rows={visiblePolicies.map((r) => [policyNameLabel(r.name), r.status ?? '', r.region ?? region, r.currentVersion ?? r.version ?? ''])} />
      <SectionCard
        title="Policies"
        section={policies}
        isEmpty={(policies.data ?? []).length === 0}
        emptyText={`No policy is set for region ${region}. Settlements in ${region} run with no policy cover shown here — file a policy below.`}
      >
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
                      {policyNameLabel(row.name)}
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
                                    currency={limit.currency}
                                  />
                                </>
                              ) : null}
                              {limit.maxAmountMinor != null ? (
                                <>
                                  {' · up to '}
                                  <Money
                                    amountMinor={limit.maxAmountMinor}
                                    currency={limit.currency}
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
        emptyText={`No risk limit is set for ${institutionName || 'this institution'}. Exposure for this institution is uncapped here — file a limit below.`}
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
                          <Money amountMinor={max} currency={row.currency} />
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
        title="Policy & risk changes"
        kinds={['policy', 'limit']}
        refreshKey={refreshKey}
      />
    </>
  )
}
