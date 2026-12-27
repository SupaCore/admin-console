import { useEffect, useState } from 'react'
import { Input } from '@heroui/react'
import { ListBox, Select } from '../components/ui/Select'
import { FilterBar, FilterField, MetricCard, MetricsRow, Money, PageHeader, StatusBadge, LedgerTable } from '../components/ui'
import RefreshBar from '../components/RefreshBar'
import { fetchInstitutionsPage, fetchPolicyPage, fetchRiskLimits } from '../api'
import { groupCount, scopedCount, summaryCount } from '../lib/summaryCounts'
import { formatLagosTime } from '../lib/money'
import { assetCodeLabel, canonicalLabel } from '../lib/labels'
import RuleChangeForm from './RuleChangeForm'
import { BreakdownDonut, CountsDonut, ExportShareBar } from './waveC'
import { sessionInstitutionDefault, useSessionInstitutionId } from './wave5-plain'
import { ChangeRequestsCard, InstitutionPicker, SectionCard, useSection } from './ruleSections'

const UUID_TEXT = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi
/** A name/description in plain words: never a UUID or snake_case token. */
function plainPolicyText(value: string | null | undefined): string {
  const text = (value ?? '').replace(UUID_TEXT, '').replace(/\(ref\s*\)/gi, '').trim()
  if (!text || /^(undefined|null)$/i.test(text)) return 'Policy name not recorded'
  if (/^[a-z0-9]+(?:[-_][a-z0-9]+)+$/i.test(text)) return canonicalLabel(text.toLowerCase(), 'Policy name not recorded')
  return text.replace(/\b[a-z]+(?:_[a-z]+)+\b/g, (t) => t.replace(/_/g, ' '))
}
function plainDescription(value: string | null | undefined): string {
  const text = plainPolicyText(value)
  return text === 'Policy name not recorded' ? '' : text
}
/** Limit scope: corridor codes stay readable (NG-US); slugs become words. */
function plainLimitScope(limit: { scope?: string | null; corridor?: string | null }): string {
  const corridor = (limit.corridor ?? '').trim().toUpperCase()
  if (/^[A-Z]{2}-[A-Z]{2}$/.test(corridor)) return corridor
  if (limit.scope?.trim()) return canonicalLabel(limit.scope.trim().toLowerCase(), 'Limit')
  if (corridor) return canonicalLabel(corridor.toLowerCase(), 'Limit')
  return 'Limit'
}
function plainStatusLabel(status: string | null | undefined): string {
  return canonicalLabel((status ?? '').trim().toLowerCase(), 'Status not reported')
}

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
    (institutionId ? 'Institution name not reported' : '')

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
        <MetricCard label={`Policies in ${REGION_NAMES[region] ?? region}`} value={policies.loading ? '—' : policies.data || policyCount.scope === 'full' ? policyCount.value : '—'} hint={policies.data || policyCount.scope === 'full' ? (policyCount.scope === 'full' ? 'All pages' : 'On this page') : 'Not reported'} />
        <MetricCard label="Risk limits" value={!institutionId ? '—' : risk.loading ? '—' : (risk.data?.length ?? '—')} hint={institutionId ? `${institutionName}${institutionId === sessionInstitutionId ? ' (your institution)' : ''}` : 'Pick an institution'} />
        <MetricCard label="Institutions" value={institutions.data || institutionCount.scope === 'full' ? institutionCount.value : '—'} hint={institutionCount.scope === 'full' ? 'All institutions' : 'Returned page only'} />
        <MetricCard label={`Active policies in ${REGION_NAMES[region] ?? region}`} value={policies.loading ? '—' : policies.data || activePolicyCount.scope === 'full' ? activePolicyCount.value : '—'} hint={policies.data || activePolicyCount.scope === 'full' ? (activePolicyCount.scope === 'full' ? 'All pages' : 'On this page') : 'Not reported'} />
      </MetricsRow>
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

      {visiblePolicies.length > 0 || (risk.data ?? []).length > 0 ? (
      <div className="mb-4 grid items-start gap-4 grid-12 lg:grid-12-2">
        {visiblePolicies.length > 0 ? (
          !search.trim() && policiesPage.data?.meta?.summary?.byStatus && Object.values(policiesPage.data.meta.summary.byStatus).some((v) => v > 0) ? (
            <CountsDonut title={`Policies in ${REGION_NAMES[region] ?? region} by status`} counts={policiesPage.data.meta.summary.byStatus} centreLabel="policies" labelOf={plainStatusLabel} />
          ) : (
            <BreakdownDonut title="Policies shown by status" rows={visiblePolicies} labelOf={(r) => plainStatusLabel(r.status)} centreLabel="shown" />
          )
        ) : null}
        {(risk.data ?? []).length > 0 ? (
          <BreakdownDonut title="Risk limits by currency" rows={risk.data ?? []} labelOf={(r) => (r.currency?.trim() && r.currency.trim().toUpperCase() !== 'XXX' ? assetCodeLabel(r.currency) : 'Currency not reported')} centreLabel="limits" />
        ) : null}
      </div>
      ) : null}
      <ExportShareBar filename="policies.csv" headers={['policy','status','region','version']} rows={visiblePolicies.map((r) => [plainPolicyText(r.name), plainStatusLabel(r.status), REGION_NAMES[(r.region ?? region).toUpperCase()] ?? plainPolicyText(r.region ?? region), r.currentVersion != null ? `v${r.currentVersion}` : ''])} />
      <SectionCard
        title="Policies"
        section={policies}
        isEmpty={(policies.data ?? []).length === 0}
        emptyText={`No policy is set for ${REGION_NAMES[region] ?? region}.`}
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
                      {plainPolicyText(row.name)}
                      <span className="block text-xs text-fg-muted">
                        {REGION_NAMES[(row.region ?? region).toUpperCase()] ?? canonicalLabel(row.region ?? region)}
                        {plainDescription(row.description) ? ` · ${plainDescription(row.description)}` : ''}
                      </span>
                    </td>
                    <td>
                      {row.status ? <StatusBadge status={row.status}>{plainStatusLabel(row.status)}</StatusBadge> : 'Status not reported'}
                    </td>
                    <td>
                      {row.currentVersion != null ? `v${row.currentVersion}` : (typeof row.version === 'number' ? `v${row.version}` : 'Not reported')}
                    </td>
                    <td>
                      {(row.limits ?? []).length === 0
                        ? 'No limit set'
                        : (row.limits ?? []).map((limit, index) => (
                            <span key={index} className="block text-sm">
                              {plainLimitScope(limit)}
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
                              {limit.minAmountMinor == null && limit.maxAmountMinor == null ? ' · amount not reported' : ''}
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
        emptyText={`No risk limit is set for ${institutionName || 'this institution'}.`}
      >
        <div className="mb-3 max-w-sm">
          <InstitutionPicker
            institutions={institutions.data ?? []}
            value={institutionId}
            onChange={setInstitutionId}
            hint={
              institutionId && institutionId === sessionInstitutionId
                ? 'Your institution, preselected from your session — choose another if needed.'
                : undefined
            }
          />
          {institutions.state && !institutions.loading ? (
            <p className="mt-1 text-xs text-fg-muted">Institution list could not be read.</p>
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
                      <td>{institutionName || 'Institution name not reported'}</td>
                      <td>{row.currency ? assetCodeLabel(row.currency) : '—'}</td>
                      <td>
                        {max === null || max === undefined ? (
                          <span className="text-fg-muted">Not reported</span>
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
