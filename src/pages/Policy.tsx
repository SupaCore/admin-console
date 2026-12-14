import { useEffect, useState } from 'react'
import { Input, Table } from '@heroui/react'
import { Money, PageHeader, StatusBadge } from '../components/ui'
import { fetchInstitutions, fetchPolicy, fetchRiskLimits } from '../api'
import { formatLagosTime } from '../lib/money'
import RuleChangeForm from './RuleChangeForm'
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

  const institutions = useSection(() => fetchInstitutions(), [])
  const policies = useSection(() => fetchPolicy(region), [region, refreshKey])
  const risk = useSection(
    institutionId ? () => fetchRiskLimits(institutionId) : null,
    [institutionId, refreshKey],
  )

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
        title="Policies & risk limits"
        description="The rules and limits that keep money movement safe, by region and institution. File a change below — a different person checks and approves it before anything changes live."
      />

      <SectionCard
        title="Policies"
        description="Policies are set per region."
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
          <Table aria-label="Policies">
            <Table.Content>
              <Table.Header>
                <Table.Column isRowHeader>Policy</Table.Column>
                <Table.Column>Status</Table.Column>
                <Table.Column>Version</Table.Column>
                <Table.Column>Limits</Table.Column>
                <Table.Column>Last updated</Table.Column>
              </Table.Header>
              <Table.Body>
                {(policies.data ?? []).map((row) => (
                  <Table.Row key={row.id ?? row.policyId ?? row.ruleId ?? row.name}>
                    <Table.Cell>
                      {row.name}
                      <span className="block text-xs text-fg-muted">
                        {row.region ?? region}
                        {row.description ? ` · ${row.description}` : ''}
                      </span>
                    </Table.Cell>
                    <Table.Cell>
                      {row.status ? <StatusBadge status={row.status.toLowerCase()} /> : '—'}
                    </Table.Cell>
                    <Table.Cell>
                      {row.currentVersion != null ? `v${row.currentVersion}` : (row.version ?? '—')}
                    </Table.Cell>
                    <Table.Cell>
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
                    </Table.Cell>
                    <Table.Cell>
                      {formatLagosTime(row.updatedAt ?? row.effectiveFrom ?? row.effectiveAt) ?? '—'}
                    </Table.Cell>
                  </Table.Row>
                ))}
              </Table.Body>
            </Table.Content>
          </Table>
        ) : null}
      </SectionCard>

      <SectionCard
        title="Risk limits"
        description="The most each institution may have at risk at once, per currency."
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
          <Table aria-label="Risk limits">
            <Table.Content>
              <Table.Header>
                <Table.Column isRowHeader>Institution</Table.Column>
                <Table.Column>Currency</Table.Column>
                <Table.Column>Highest exposure</Table.Column>
                <Table.Column>Last updated</Table.Column>
              </Table.Header>
              <Table.Body>
                {(risk.data ?? []).map((row, index) => {
                  const max = row.maxExposure ?? row.maxAmountMinor
                  return (
                    <Table.Row key={row.limitId ?? `${row.institutionId}-${row.currency}-${index}`}>
                      <Table.Cell>{institutionName || row.institutionId || '—'}</Table.Cell>
                      <Table.Cell>{row.currency ?? '—'}</Table.Cell>
                      <Table.Cell>
                        {max === null || max === undefined ? (
                          <span className="text-fg-muted">unavailable</span>
                        ) : (
                          <Money amountMinor={max} currency={row.currency ?? 'USD'} />
                        )}
                      </Table.Cell>
                      <Table.Cell>{formatLagosTime(row.updatedAt) ?? '—'}</Table.Cell>
                    </Table.Row>
                  )
                })}
              </Table.Body>
            </Table.Content>
          </Table>
        ) : null}
      </SectionCard>

      <RuleChangeForm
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
