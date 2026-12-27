import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Alert, Button, Input } from '@heroui/react'
import { ListBox, Select } from '../components/ui/Select'
import {
  DataStateView,
  FilterBar,
  FilterField,
  MetricCard,
  MetricsRow,
  PageHeader,
  PaginationControls,
  SkeletonTable,
  StatusBadge,
  stateForError,
  type DataState,
  Drawer,
  LedgerTable,
  Modal,
} from '../components/ui'
import RefreshBar from '../components/RefreshBar'
import { categoryDisplayLabel, categoryLabel, cleanText } from './wave5-plain'
import { activationLabelText, assetCodeLabel, canonicalLabel, environmentLabelText, railLabel } from '../lib/labels'
import { dedupeBy, labelledCountsByKey } from '../lib/dedupe'
import { RoleGate } from '../auth/session-context'
import {
  createIntegration,
  csvList,
  fetchIntegrationCapabilities,
  fetchIntegrationDetail,
  fetchIntegrationHealth,
  fetchIntegrations,
  fetchNetworkSummary,
  fileIntegrationLifecycle,
  newIdempotencyKey,
  updateIntegration,
  type AdapterCapabilities,
  type Integration,
  type IntegrationDetail,
  type IntegrationHealth,
  type ListSummary,
  type NetworkSummary,
  type PageInfo,
} from '../api'
import { ApprovalReceipt, CountsChart, FormField, NameCell, ReasonAction } from './wave3'
import { currencyListText, integrationName, plainStatus, statusFilterOptions } from './wave3-helpers'
import { groupCount } from '../lib/summaryCounts'

/**
 * Network & integrations — Wave 3 admin.
 * Register (dual control; the row starts planned once a second admin
 * approves), edit (name/notes/version direct, material fields —
 * including supported scope — dual-controlled), activate/suspend
 * (dual control). Planned is shown as planned, never as live;
 * registering creates no connection and no credential.
 */
const STATUS_OPTIONS = [
  '', 'planned', 'under-development', 'configured', 'connected',
  'verified', 'active', 'suspended', 'deprecated',
]

const UUID_IN_TEXT = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi

/**
 * Backend free text in plain language (rewalk23 defect 12): JSON is
 * never dumped (its human message field is used, else omitted),
 * UUIDs become short refs, snake_case becomes plain words.
 */
function plainRecordText(value: string | null | undefined): string | null {
  let text = cleanText(value)
  if (!text) return null
  if (/^[{[]/.test(text)) {
    try {
      const parsed: unknown = JSON.parse(text)
      const record =
        parsed && typeof parsed === 'object' && !Array.isArray(parsed)
          ? (parsed as Record<string, unknown>)
          : null
      const message = record
        ? [record.message, record.detail, record.reason, record.error, record.title]
            .map((v) => cleanText(v))
            .find(Boolean)
        : null
      if (!message) return null
      text = message
    } catch {
      return null
    }
  }
  return text
    .replace(UUID_IN_TEXT, '').replace(/\(ref\s*\)/gi,'').replace(/\s+/g,' ').trim()
    .replace(/\b[a-z]+(?:_[a-z]+)+\b/g, (token) => token.replace(/_/g, ' '))
}

/** Capability value: plain label for a code, verbatim for a sentence. */
function plainCapabilityValue(value: string): string {
  const raw = cleanText(value)
  const text = plainRecordText(value)
  if (!raw || !text) return 'Not reported'
  // A single code token (probabilistic_finality) gets a plain
  // capitalised label; a real sentence stays verbatim.
  return /\s/.test(raw) ? text : canonicalLabel(text, 'Not reported')
}

/**
 * How many raw count keys share each plain label. A chart bar that
 * merges synonyms under one label (planned + not_activated, both
 * "Planned — Not Activated") must not link to just one raw key —
 * the filtered rows would not add up to the bar's count.
 */
function integrationDisplayName(row: {
  integrationId: string
  name?: string
  networkOrRail?: string
}): string {
  return (
    plainRecordText(row.name) ??
    (row.networkOrRail ? railLabel(row.networkOrRail) : null) ??
    'Integration name not reported'
  )
}

const COUNTRY_NAMES: Record<string,string> = { NG:'Nigeria', GH:'Ghana', KE:'Kenya', ZA:'South Africa', GB:'United Kingdom', US:'United States', AE:'UAE', SG:'Singapore', EG:'Egypt', MA:'Morocco', TZ:'Tanzania', UG:'Uganda', RW:'Rwanda', CM:'Cameroon', CI:"Côte d'Ivoire", SN:'Senegal', EU:'European Union' }
function plainCountry(code: string | null | undefined): string {
  const c=(code ?? '').trim().toUpperCase(); if(!c) return 'Country not reported'
  try { return COUNTRY_NAMES[c] ?? new Intl.DisplayNames(['en'],{type:'region'}).of(c) ?? c } catch { return COUNTRY_NAMES[c] ?? c }
}
function plainHealthLabel(v: string | null | undefined): string {
  const k=(v ?? '').trim().toLowerCase()
  if(['up','healthy','ok','live'].includes(k)) return 'Working'
  if(['down','unhealthy'].includes(k)) return 'Down'
  if(k==='degraded') return 'Working slowly'
  return 'Health not reported'
}
function plainTypeLabel(v: string | null | undefined): string {
  const t=(v ?? '').trim(); if(!t) return 'Type not reported'
  const known: Record<string,string>={api:'API connection',banking_rail:'Banking rail',payment_rail:'Payment rail',crypto_rail:'Crypto rail',messaging:'Messaging',sms:'SMS',webhook:'Webhook'}
  return known[t.toLowerCase()] ?? canonicalLabel(t.toLowerCase(),'Type not reported')
}
/** Backend label verbatim only when it is already plain words. */
function plainBackendLabel(label: string | null | undefined, status: string | null | undefined): string {
  const t=(label ?? '').trim()
  if(t && !/_/.test(t) && !/^[A-Z0-9 -]+$/.test(t)) return t
  return plainStatus(status)
}
function plainGoLive(v: string | null | undefined): string {
  const k=(v ?? '').trim().toLowerCase()
  if(k==='go-live-gated'||k==='go_live_gated') return 'Blocked by go-live checks'
  if(k==='not-started'||k==='not_started') return 'Not started'
  if(k==='uat') return 'Testing (UAT)'
  return canonicalLabel(k,'Go-live state not reported')
}
function labelKeyCounts(
  counts: Record<string, number> | null | undefined,
  labelOf: (key: string) => string,
): Map<string, number> {
  const perLabel = new Map<string, number>()
  for (const key of Object.keys(counts ?? {})) {
    const label = labelOf(key)
    perLabel.set(label, (perLabel.get(label) ?? 0) + 1)
  }
  return perLabel
}

/** Empty chart = one compact line, never a long empty card. */
function CompactChartCard({ title, text }: { title: string; text: string }) {
  return (
    <section className="panel glass rounded-[var(--radius-panel)] border border-line p-4 shadow-[var(--shadow)] md:p-5">
      <h2 className="text-base font-semibold text-fg">{title}</h2>
      <p className="mt-1 text-sm text-fg-muted">{text}</p>
    </section>
  )
}

function hasCounts(counts: Record<string, number> | null | undefined): boolean {
  return Boolean(counts && Object.values(counts).some((v) => typeof v === 'number' && v > 0))
}

/** Sentinel key for an "All …" filter option ('' means no selection). */
const ALL_FILTER = '__all__'

function filterKey(value: string | null | undefined): string {
  return (value ?? '').trim().toLowerCase().replace(/[-_\s]+/g, '')
}

const PLANNED_STATUSES = new Set(['planned', 'notactivated', 'underdevelopment'])

/**
 * Does a returned row match the chosen filters? Filters are sent
 * to the backend AND applied here, so the table never shows rows
 * outside the chosen filter even if the backend ignores a param.
 *
 * Missing-field decision (explicit, no exemptions): when a filter
 * is set, a row that does not report that field — missing, blank
 * or an empty supported list — is NOT a match and is excluded.
 * None of status, category, environment, country or corridor is
 * "not applicable" to an integration, and an empty supported list
 * does not prove support for the chosen country/corridor, so no
 * field gets a pass for being absent. Planned synonyms
 * (planned / not-activated / under-development) are one state.
 */
function rowMatchesFilters(
  row: Integration,
  filters: { category?: string; status?: string; environment?: string; jurisdiction?: string; corridorId?: string },
): boolean {
  if (filters.status) {
    if (!row.activationStatus?.trim()) return false
    const wanted = filterKey(filters.status)
    const actual = filterKey(row.activationStatus)
    const matches = PLANNED_STATUSES.has(wanted)
      ? PLANNED_STATUSES.has(actual)
      : wanted === actual
    if (!matches) return false
  }
  if (filters.category) {
    const candidates = [row.category, row.categoryName, row.integrationCategory, row.categoryLabel]
      .map(filterKey)
      .filter(Boolean)
    if (!candidates.includes(filterKey(filters.category))) return false
  }
  if (filters.environment) {
    if (!row.environment?.trim()) return false
    const synonyms: Record<string, string> = { prod: 'production', live: 'production', dev: 'development' }
    const wanted = synonyms[filterKey(filters.environment)] ?? filterKey(filters.environment)
    const actual = synonyms[filterKey(row.environment)] ?? filterKey(row.environment)
    if (wanted !== actual) return false
  }
  if (filters.jurisdiction) {
    if (!row.supportedJurisdictions?.length) return false
    const wanted = filters.jurisdiction.trim().toUpperCase()
    if (!row.supportedJurisdictions.some((c) => c.trim().toUpperCase() === wanted)) return false
  }
  if (filters.corridorId) {
    if (!row.supportedCorridors?.length) return false
    const wanted = filters.corridorId.trim().toUpperCase()
    if (!row.supportedCorridors.some((c) => c.trim().toUpperCase() === wanted)) return false
  }
  return true
}

export default function Network() {
  const [searchParams, setSearchParams] = useSearchParams()
  const [state, setState] = useState<DataState>({ status: 'loading' })
  const [items, setItems] = useState<Integration[]>([])
  const [loaded, setLoaded] = useState(false)
  const [page, setPage] = useState<PageInfo>({ page: 1, pageSize: 25, totalItems: 0, totalPages: 0 })
  const [pageNumber, setPageNumber] = useState(1)
  const [pageSize, setPageSize] = useState(25)
  const [summary, setSummary] = useState<NetworkSummary | null>(null)
  const [listSummary, setListSummary] = useState<ListSummary | undefined>(undefined)
  const [search, setSearch] = useState('')
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [fetchMs, setFetchMs] = useState<number | null>(null)
  const [loading, setLoading] = useState(true)
  const [showCreate, setShowCreate] = useState(false)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [detail, setDetail] = useState<IntegrationDetail | null>(null)
  const [health, setHealth] = useState<IntegrationHealth | null>(null)
  const [capabilities, setCapabilities] = useState<AdapterCapabilities | null>(null)
  const [detailState, setDetailState] = useState<DataState | null>(null)

  const filters = useMemo(() => {
    // Default is clear/all: an absent, empty or sentinel param is
    // no filter at all, and is never sent to the backend.
    const read = (key: string) => {
      const value = searchParams.get(key)?.trim()
      return value && value !== ALL_FILTER ? value : undefined
    }
    return {
      category: read('category'),
      status: read('status'),
      environment: read('environment'),
      jurisdiction: read('jurisdiction'),
      corridorId: read('corridorId'),
    }
  }, [searchParams])
  const setFilter = useCallback(
    (key: string, value: string) => {
      const next = new URLSearchParams(searchParams)
      if (value && value !== ALL_FILTER) next.set(key, value)
      else next.delete(key)
      setSearchParams(next)
      setPageNumber(1)
    },
    [searchParams, setSearchParams],
  )

  const load = useCallback(() => {
    const started = Date.now()
    setLoading(true)
    setState({ status: 'loading' })
    setLoaded(false)
    Promise.all([
      fetchIntegrations(filters, { page: pageNumber, pageSize }),
      fetchNetworkSummary().catch(() => null),
    ])
      .then(([result, summaryResult]) => {
        setItems(result.items)
        setPage(result.page)
        setListSummary(result.meta?.summary)
        setSummary(summaryResult)
        setLoaded(true)
        setLoading(false)
        setLastUpdated(new Date())
        setFetchMs(Date.now() - started)
        if (result.items.length === 0) {
          setState({
            status: 'empty',
            title: 'No integrations match',
            description: 'No integrations match these filters.',
          })
        }
      })
      .catch((error: unknown) => {
        setLoading(false)
        setState(stateForError(error))
      })
  }, [filters, pageNumber, pageSize])

  useEffect(() => {
    load()
  }, [load])

  // Same integration returned twice is one row, not two.
  const uniqueItems = useMemo(() => dedupeBy(items, (row) => row.integrationId), [items])
  const duplicateRowsRemoved = items.length - uniqueItems.length
  const visible = useMemo(() => {
    const q = search.trim().toLowerCase()
    return uniqueItems.filter((row) => {
      if (!rowMatchesFilters(row, filters)) return false
      if (!q) return true
      return [integrationName(row), row.integrationId, row.category, row.categoryName, row.categoryLabel, row.networkOrRail, row.type,
        ...(row.supportedCurrencies ?? []), ...(row.supportedCorridors ?? [])]
        .filter(Boolean).join(' ').toLowerCase().includes(q)
    })
  }, [uniqueItems, search, filters])

  const openDetail = (id: string) => {
    setSelectedId(id)
    setDetail(null)
    setHealth(null)
    setCapabilities(null)
    setDetailState({ status: 'loading' })
    Promise.all([
      fetchIntegrationDetail(id),
      fetchIntegrationHealth(id).catch(() => null),
      fetchIntegrationCapabilities(id).catch(() => null),
    ])
      .then(([detailResult, healthResult, capabilitiesResult]) => {
        setDetail(detailResult)
        setHealth(healthResult)
        setCapabilities(capabilitiesResult)
        setDetailState(null)
      })
      .catch((error: unknown) => setDetailState(stateForError(error)))
  }

  const hasData = loaded && items.length > 0
  // The matching count is the visible rows themselves. Search and
  // the filter re-check above only ever see the loaded page, so
  // the count is page-scoped and labelled as such — never the
  // backend page.totalItems, which counts rows this page may have
  // filtered out (or that sit on other pages) and so can disagree
  // with the rows actually shown. page.totalItems is left to
  // PaginationControls, where it drives backend page navigation.
  const hasActiveFilters = Object.values(filters).some(Boolean)
  const matchingHint = search.trim()
    ? hasActiveFilters
      ? 'Matching search & filters on this page'
      : 'Matching search on this page'
    : hasActiveFilters
      ? 'Matching filters on this page'
      : 'On this page'

  return (
    <>
      <PageHeader
        title="Network & integrations"
      />
      <RefreshBar lastUpdated={lastUpdated} fetchMs={fetchMs} loading={loading} onRefresh={load} />

      <div className="mb-6 grid items-start gap-6 grid-12 lg:grid-12-3">
        <MetricsRow className="lg:col-span-8">
          <MetricCard label="Integrations" value={loaded ? visible.length : '—'} hint={matchingHint} />
          <MetricCard
            label="Active"
            value={groupCount(summary?.countsByStatus, 'active') ?? groupCount(listSummary?.byStatus, 'active') ?? '—'}
            hint={summary?.countsByStatus || listSummary?.byStatus ? 'Whole registry' : 'Not reported'}
          />
          <MetricCard label="Corridors" value={summary?.corridors ?? '—'} hint="Platform total" />
          <MetricCard label="Institutions" value={summary?.institutions ?? '—'} hint="Platform total" />
        </MetricsRow>
        {(() => {
          const statusCounts = summary?.countsByStatus ?? listSummary?.byStatus ?? null
          const perLabel = labelKeyCounts(statusCounts, (key) => plainStatus(key))
          if (!hasCounts(statusCounts)) {
            return <CompactChartCard title="Integrations by status" text="No counts returned." />
          }
          return (
            <CountsChart
              title="Integrations by status — whole registry"
              counts={statusCounts}
              labelOf={(key) => plainBackendLabel(null, key)}
              hrefFor={(key) =>
                (perLabel.get(plainStatus(key)) ?? 0) > 1
                  ? undefined
                  : `/network?status=${encodeURIComponent(key)}`
              }
            />
          )
        })()}
      </div>
      <div className="mb-6 grid items-start gap-6 grid-12 lg:grid-12-2">
        {(() => {
          // Backend byCategoryLabelled labels render verbatim;
          // raw category counts are the fallback for older backends.
          const labelled = labelledCountsByKey(listSummary?.byCategoryLabelled)
          const categoryCounts =
            labelled?.counts ?? summary?.countsByCategory ?? listSummary?.byCategory ?? null
          const labelOf = labelled
            ? (key: string) => { const l = labelled.labels[key]; return l && !/_/.test(l) && !/^[a-z]+$/.test(l) ? l : categoryLabel(key) }
            : categoryLabel
          // A bar merging several raw keys under one label must
          // not link to just one of them; single-key bars link
          // with the raw key, never the label.
          const keysPerLabel = labelKeyCounts(categoryCounts, labelOf)
          if (!hasCounts(categoryCounts)) {
            return <CompactChartCard title="Integrations by category" text="No counts returned." />
          }
          return (
            <CountsChart
              title="Integrations by category — whole registry"
              counts={categoryCounts}
              labelOf={labelOf}
              hrefFor={(key) =>
                (keysPerLabel.get(labelOf(key)) ?? 0) > 1
                  ? undefined
                  : `/network?category=${encodeURIComponent(key)}`
              }
            />
          )
        })()}
        {hasCounts(summary?.corridorsByStatus) ? (
          <CountsChart title="Corridors by status — platform total" counts={summary?.corridorsByStatus ?? null} labelOf={(key) => plainBackendLabel(null, key)} />
        ) : (
          <CompactChartCard title="Corridors by status" text="No corridor counts returned." />
        )}
      </div>

      {listSummary?.truncated ? (
<p className="mb-4 text-sm text-fg-muted">Counts truncated — grouped counts may not cover every integration.</p>
      ) : null}

      <RoleGate action="mutate" label="Register integration">
        <div className="mb-4">
          <Button variant="primary" size="sm" onPress={() => setShowCreate((v) => !v)}>
            {showCreate ? 'Close register form' : 'Register integration'}
          </Button>
        </div>
        {showCreate ? (
          <Modal open title="Register integration" eyebrow="Network & integrations" onClose={() => setShowCreate(false)}>
            <CreateIntegrationForm onDone={load} />
          </Modal>
        ) : null}
      </RoleGate>

      <FilterBar
        actions={
          <Button variant="secondary" size="sm" onPress={() => { setSearch(''); setSearchParams(new URLSearchParams()); setPageNumber(1) }}>
            Clear all filters
          </Button>
        }
      >
        <FilterField label="Search name or code">
          <Input aria-label="Search integrations" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="e.g. Circle, SWIFT" />
        </FilterField>
        <FilterField label="Category">
          <Select
            aria-label="Category filter"
            selectedKey={filters.category ?? ALL_FILTER}
            onSelectionChange={(key) => setFilter('category', key == null ? '' : String(key))}
          >
            <Select.Trigger><Select.Value /><Select.Indicator /></Select.Trigger>
            <Select.Popover>
              <ListBox>
                <ListBox.Item key={ALL_FILTER} id={ALL_FILTER} textValue="All categories">All categories</ListBox.Item>
                {(() => {
                  // Filter values stay raw category codes; the label
                  // prefers the backend categoryLabel/categoryName
                  // seen on a row (or byCategoryLabelled) over the code.
                  const labels = new Map<string, string>()
                  for (const entry of listSummary?.byCategoryLabelled ?? []) {
                    if (entry.key?.trim() && entry.label?.trim()) labels.set(entry.key, entry.label)
                  }
                  for (const row of items) {
                    const value = row.category?.trim() || row.categoryName?.trim() || row.integrationCategory?.trim()
                    if (value) labels.set(value, categoryDisplayLabel(row))
                  }
                  // Only categories the backend actually reported —
                  // never an invented fallback list — plus the
                  // current prefilled filter, which must always be
                  // visible/selectable even when its label is
                  // "Category not recorded".
                  const real = [
                    ...new Set([
                      ...Object.keys(summary?.countsByCategory ?? {}),
                      ...Object.keys(listSummary?.byCategory ?? {}),
                      ...(listSummary?.byCategoryLabelled?.map((e) => e.key) ?? []),
                      ...(filters.category ? [filters.category] : []),
                      ...labels.keys(),
                    ]),
                  ].filter(
                    (c) =>
                      c === filters.category ||
                      (labels.get(c) ?? categoryLabel(c)) !== 'Category not recorded',
                  )
                  const base = real.map((c) => ({
                    value: c,
                    label: labels.get(c) ?? categoryLabel(c),
                  }))
                  // Two raw codes with one plain label (stablecoin /
                  // stablecoins) are distinct filters; disambiguate
                  // in plain words instead of identical options.
                  const perLabel = new Map<string, number>()
                  for (const o of base) perLabel.set(o.label, (perLabel.get(o.label) ?? 0) + 1)
                  return base.map((o) => ({
                    value: o.value,
                    label:
                      (perLabel.get(o.label) ?? 0) > 1
                        ? `${o.label} (${canonicalLabel(o.value)})`
                        : o.label,
                  }))
                })().map(({ value, label }) => (
                  <ListBox.Item key={value} id={value} textValue={label}>{label}</ListBox.Item>
                ))}
              </ListBox>
            </Select.Popover>
          </Select>
        </FilterField>
        <FilterField label="Status">
          <Select
            aria-label="Status filter"
            selectedKey={filters.status ?? ALL_FILTER}
            onSelectionChange={(key) => setFilter('status', key == null ? '' : String(key))}
          >
            <Select.Trigger><Select.Value /><Select.Indicator /></Select.Trigger>
            <Select.Popover>
              <ListBox>
                {[
                  { value: ALL_FILTER, label: 'All statuses' },
                  ...statusFilterOptions(
                    (filters.status && !STATUS_OPTIONS.includes(filters.status)
                      ? [...STATUS_OPTIONS, filters.status]
                      : STATUS_OPTIONS
                    ).filter(Boolean),
                  ),
                ].map(({ value: s, label }) => (
                  <ListBox.Item key={s} id={s} textValue={label}>{label}</ListBox.Item>
                ))}
              </ListBox>
            </Select.Popover>
          </Select>
        </FilterField>
        <FilterField label="Environment">
          <Select
            aria-label="Environment filter"
            selectedKey={filters.environment ?? ALL_FILTER}
            onSelectionChange={(key) => setFilter('environment', key == null ? '' : String(key))}
          >
            <Select.Trigger><Select.Value /><Select.Indicator /></Select.Trigger>
            <Select.Popover>
              <ListBox>
                {[
                  ALL_FILTER,
                  'sandbox',
                  'testnet',
                  'staging',
                  'production',
                  ...(filters.environment &&
                  !['sandbox', 'testnet', 'staging', 'production'].includes(filters.environment)
                    ? [filters.environment]
                    : []),
                ].map((env) => (
                  <ListBox.Item
                    key={env}
                    id={env}
                    textValue={env === ALL_FILTER ? 'All environments' : environmentLabelText(env)}
                  >
                    {env === ALL_FILTER ? 'All environments' : environmentLabelText(env)}
                  </ListBox.Item>
                ))}
              </ListBox>
            </Select.Popover>
          </Select>
        </FilterField>
        <FilterField label="Country">
          <Input aria-label="Jurisdiction filter" value={(filters.jurisdiction ?? '').toUpperCase()} onChange={(e) => setFilter('jurisdiction', e.target.value.toUpperCase())} placeholder="NG" />
        </FilterField>
        <FilterField label="Corridor code">
          <Input aria-label="Corridor filter" value={(filters.corridorId ?? '').toUpperCase()} onChange={(e) => setFilter('corridorId', e.target.value.toUpperCase())} placeholder="NG-US" />
        </FilterField>
      </FilterBar>

      {state.status === 'error' || state.status === 'forbidden' || state.status === 'not-found' ||
      state.status === 'unavailable' || state.status === 'not-configured' ? (
        <DataStateView state={state} onRetry={load} />
      ) : !loaded && state.status === 'loading' ? (
        <SkeletonTable cols={8} />
      ) : !hasData ? (
        <DataStateView state={state} onRetry={load} />
      ) : null}

      {hasData ? (
        <>
          <p className="mb-2 text-sm text-fg-muted">
            {search.trim()
              ? `Showing ${visible.length} of ${uniqueItems.length} on this page matching “${search.trim()}”${hasActiveFilters ? ' and the chosen filters' : ''}`
              : hasActiveFilters
                ? `Showing ${visible.length} of ${uniqueItems.length} on this page matching the chosen filters`
                : `Showing ${visible.length} of ${uniqueItems.length} on this page`}
            {duplicateRowsRemoved > 0
              ? ` ${duplicateRowsRemoved} duplicate row${duplicateRowsRemoved === 1 ? '' : 's'} removed.`
              : ''}
          </p>
          <div >
            <LedgerTable label="Integrations">
                <thead>
<tr>
                  <th scope="col">Integration</th>
                  <th scope="col">Category</th>
                  <th scope="col">Type</th>
                  <th scope="col">Network / rail</th>
                  <th scope="col">Environment</th>
                  <th scope="col">Health</th>
                  <th scope="col">Status</th>
                  <th scope="col">Detail</th>
                </tr>
</thead>
                <tbody>
                  {visible.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="text-fg-muted">
{search.trim()
                          ? `No integrations on this page match “${search.trim()}”.`
                          : 'No integrations on this page match these filters.'}
                      </td>
                    </tr>
                  ) : null}
                  {visible.map((row) => (
                    <tr key={row.integrationId}>
                      <td><NameCell name={integrationDisplayName(row)} /></td>
                      <td>{categoryDisplayLabel(row)}</td>
                      <td>{plainTypeLabel(row.type)}</td>
                      <td>{row.networkOrRail ? railLabel(row.networkOrRail) : '—'}</td>
                      <td>{row.environment ? environmentLabelText(row.environment) : '—'}</td>
                      <td>{row.health ? <StatusBadge status={row.health}>{plainHealthLabel(row.health)}</StatusBadge> : 'Health not reported'}</td>
                      <td>
                        <StatusBadge status={row.activationStatus}>{plainBackendLabel(activationLabelText(row.activationLabel, row.activationStatus), row.activationStatus)}</StatusBadge>
                      </td>
                      <td>
                        <Button variant="secondary" size="sm" onPress={() => openDetail(row.integrationId)}>View detail</Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
            </LedgerTable>
          </div>
          <PaginationControls
            page={page}
            onPageChange={(next) => setPageNumber(next)}
            onPageSizeChange={(size) => { setPageSize(size); setPageNumber(1) }}
          />
        </>
      ) : null}

      {selectedId ? (
        <Drawer
          open
          title={
            detail
              ? integrationDisplayName(detail)
              : (() => {
                  const row = uniqueItems.find((r) => r.integrationId === selectedId)
                  return row ? integrationDisplayName(row) : 'Integration detail'
                })()
          }
          eyebrow="Integration detail"
          onClose={() => setSelectedId(null)}
        >
<div className="flex flex-col gap-4">
            {detailState ? <DataStateView state={detailState} onRetry={() => openDetail(selectedId)} /> : null}
            {detail ? (
              <>
                <dl className="grid gap-3 text-sm">
                  <div><dt className="text-fg-muted">Status</dt><dd><StatusBadge status={detail.activationStatus}>{plainBackendLabel(activationLabelText(detail.activationLabel, detail.activationStatus), detail.activationStatus)}</StatusBadge></dd></div>
                  <div><dt className="text-fg-muted">Category</dt><dd>{categoryDisplayLabel(detail)}</dd></div>
                  <div><dt className="text-fg-muted">Network / rail</dt><dd>{detail.networkOrRail ? railLabel(detail.networkOrRail) : '—'}</dd></div>
                  <div><dt className="text-fg-muted">Type</dt><dd>{plainTypeLabel(detail.type)}</dd></div>
                  <div><dt className="text-fg-muted">Environment</dt><dd>{detail.environment ? environmentLabelText(detail.environment) : '—'}</dd></div>
                  <div><dt className="text-fg-muted">Assets</dt><dd>{detail.supportedAssets?.length ? detail.supportedAssets.map(assetCodeLabel).join(', ') : '—'}</dd></div>
                  <div><dt className="text-fg-muted">Currencies</dt><dd>{currencyListText(detail.supportedCurrencies)}</dd></div>
                  <div><dt className="text-fg-muted">Countries</dt><dd>{detail.supportedJurisdictions?.length ? detail.supportedJurisdictions.map(plainCountry).join(', ') : 'Not reported'}</dd></div>
                  <div>
                    <dt className="text-fg-muted">Corridors</dt>
                    <dd>
                      {detail.supportedCorridors?.length ? detail.supportedCorridors.map((c) => (
                        <Link key={c} className="mr-2 text-accent underline" to="/corridors">{c.trim().toUpperCase()}</Link>
                      )) : '—'}
                    </dd>
                  </div>
                  <div><dt className="text-fg-muted">Compliance checks</dt><dd>{detail.complianceRequirements?.length ? detail.complianceRequirements.map((c) => c.trim().toLowerCase() === 'sms' ? 'SMS' : canonicalLabel(c.trim().toLowerCase(), 'Check not reported')).join(', ') : '—'}</dd></div>
                  <div><dt className="text-fg-muted">Version</dt><dd>{detail.version ?? '—'}</dd></div>
                </dl>

                {health ? (
                  <p className="text-sm text-fg-muted">
                    Health check: {health.getStatus === 'live' ? 'responding' : health.getStatus === 'stored-only' ? 'last known only' : health.getStatus === 'unreachable' ? 'not responding' : plainHealthLabel(health.getStatus)}
                    {health.credential && !health.credential.present
                      ? ` · credential missing: ${canonicalLabel(health.credential.missingCredentialName.toLowerCase(), 'not named')}`
                      : ''}
                    {health.goLiveGate ? ` · go-live: ${plainGoLive(health.goLiveGate)}` : ''}
                    {plainRecordText(health.gateBlockingReason) ? ` — ${plainRecordText(health.gateBlockingReason)}` : ''}
                  </p>
                ) : null}

                {capabilities ? (
                  <div>
                    <h3 className="mb-2 text-sm font-semibold">What this connection can do</h3>
                    <LedgerTable label="Integration capabilities">
                        <thead>
<tr>
                          <th scope="col">Capability</th>
                          <th scope="col">Declared</th>
                        </tr>
</thead>
                        <tbody>
                          {Object.entries(capabilities)
                            .filter(([, v]) => typeof v === 'boolean' || typeof v === 'string')
                            .map(([key, value]) => (
                              <tr key={key}>
                                <td>{key.toLowerCase() === 'sms' ? 'SMS' : canonicalLabel(key.replace(/([A-Z])/g, ' $1').toLowerCase(), 'Capability')}</td>
                                <td>{typeof value === 'boolean' ? (value ? 'Yes' : 'No') : plainCapabilityValue(String(value))}</td>
                              </tr>
                            ))}
                        </tbody>
                    </LedgerTable>
                  </div>
                ) : null}

                <RoleGate action="mutate" label="Edit / activate / suspend integration">
                  <div className="flex flex-col gap-4">
                    <EditIntegrationForm
                      detail={detail}
                      onApplied={(integration) =>
                        setDetail((current) => (current ? { ...current, ...integration } : current))
                      }
                      onDone={load}
                    />
                    {detail.activationStatus !== 'active' ? (
                      <ReasonAction
                        title="Activate integration"
                        description="Needs a second admin's approval."
                        buttonLabel="Review & file activation"
                        confirmLabel={`activate ${integrationDisplayName(detail)}`}
                        onSubmit={async (reason) => {
                          const approval = await fileIntegrationLifecycle(detail.integrationId, 'activate', { reason }, { idempotencyKey: newIdempotencyKey() })
                          return <ApprovalReceipt approval={approval} what={`Activating ${integrationDisplayName(detail)}`} />
                        }}
                      />
                    ) : (
                      <ReasonAction
                        title="Suspend integration"
                        description="Needs a second admin's approval."
                        buttonLabel="Review & file suspension"
                        confirmLabel={`suspend ${integrationDisplayName(detail)}`}
                        onSubmit={async (reason) => {
                          const approval = await fileIntegrationLifecycle(detail.integrationId, 'suspend', { reason }, { idempotencyKey: newIdempotencyKey() })
                          return <ApprovalReceipt approval={approval} what={`Suspending ${integrationDisplayName(detail)}`} />
                        }}
                      />
                    )}
                  </div>
                </RoleGate>
              </>
            ) : null}
          </div>
        </Drawer>
      ) : null}
    </>
  )
}

function CreateIntegrationForm({ onDone }: { onDone: () => void }) {
  const [form, setForm] = useState({
    id: '', name: '', category: '', networkOrRail: '', type: '', adapterIds: '',
    environment: 'Sandbox', currencies: '', corridors: '', jurisdictions: '', notes: '',
  })
  const set = (key: keyof typeof form) => (value: string) => setForm((f) => ({ ...f, [key]: value }))
  return (
    <div className="mb-4">
      <ReasonAction
        title="Register integration"
        description="Needs a second admin's approval. Starts as Planned — Not Activated."
        buttonLabel="Review & file registration"
        confirmLabel={`register ${form.name || form.id || '(name needed)'}`}
        onSubmit={async (reason) => {
          if (!form.id.trim() || !form.name.trim() || !form.category.trim() || !form.networkOrRail.trim()) {
            throw new Error('Code, name, category and network/rail are required.')
          }
          const approval = await createIntegration(
            {
              id: form.id.trim(),
              name: form.name.trim(),
              category: form.category.trim(),
              networkOrRail: form.networkOrRail.trim(),
              type: form.type.trim() || undefined,
              adapterIds: csvList(form.adapterIds),
              environment: form.environment.trim().toLowerCase() || 'sandbox',
              supportedCurrencies: csvList(form.currencies.toUpperCase()),
              supportedCorridors: csvList(form.corridors.toUpperCase()),
              supportedJurisdictions: csvList(form.jurisdictions.toUpperCase()),
              notes: form.notes.trim() || undefined,
              reason,
            },
            { idempotencyKey: newIdempotencyKey() },
          )
          onDone()
          return (
            <ApprovalReceipt
              approval={approval}
              what={`Registering ${form.name.trim()}`}
            />
          )
        }}
      >
        <div className="grid gap-3 grid-12 md:grid-12-3">
          <FormField label="Name" value={form.name} onChange={set('name')} placeholder="Provider name" />
          <FormField label="Code" value={form.id} onChange={set('id')} placeholder="e.g. circle-usdc" />
          <FormField label="Category (new integration)" value={form.category} onChange={set('category')} placeholder="e.g. Stablecoins" />
          <FormField label="Network / rail" value={form.networkOrRail} onChange={set('networkOrRail')} placeholder="e.g. Circle" />
          <FormField label="Type" value={form.type} onChange={set('type')} placeholder="e.g. API" />
          <FormField label="Environment" value={form.environment} onChange={set('environment')} placeholder="Sandbox" hint="Sandbox, Testnet, Staging or Production." />
          <FormField label="Adapter names" value={form.adapterIds} onChange={set('adapterIds')} placeholder="e.g. Circle" hint="Comma separated." />
          <FormField label="Currencies" value={form.currencies} onChange={set('currencies')} placeholder="Currency codes, comma separated" hint="Comma separated." />
          <FormField label="Corridor codes" value={form.corridors} onChange={set('corridors')} placeholder="NG-US" hint="Comma separated." />
          <FormField label="Countries" value={form.jurisdictions} onChange={set('jurisdictions')} placeholder="NG, US" hint="Comma separated." />
          <FormField label="Notes" value={form.notes} onChange={set('notes')} placeholder="Anything a reviewer should know" />
        </div>
      </ReasonAction>
    </div>
  )
}

function EditIntegrationForm({
  detail,
  onApplied,
  onDone,
}: {
  detail: IntegrationDetail
  onApplied: (integration: Integration) => void
  onDone: () => void
}) {
  const [form, setForm] = useState({
    name: detail.name ?? '',
    notes: detail.notes ?? '',
    category: detail.category ?? '',
    networkOrRail: detail.networkOrRail ?? '',
    type: detail.type ?? '',
    version: detail.version ?? '',
    assets: (detail.supportedAssets ?? []).join(', '),
    currencies: (detail.supportedCurrencies ?? []).join(', '),
    corridors: (detail.supportedCorridors ?? []).join(', '),
    jurisdictions: (detail.supportedJurisdictions ?? []).join(', '),
  })
  const set = (key: keyof typeof form) => (value: string) => setForm((f) => ({ ...f, [key]: value }))
  const sameList = (value: string, current?: string[]) =>
    csvList(value).join(',') === (current ?? []).join(',')
  return (
    <ReasonAction
      title="Edit integration"
      description="Fields marked “needs second admin” file an approval request; the rest apply at once."
      buttonLabel="Review & save edit"
      confirmLabel={`edit ${integrationDisplayName(detail)}`}
      onSubmit={async (reason) => {
        const patch: Parameters<typeof updateIntegration>[1] = { reason }
        if (form.name.trim() && form.name.trim() !== (detail.name ?? '')) patch.name = form.name.trim()
        if (form.notes.trim() !== (detail.notes ?? '')) patch.notes = form.notes.trim()
        if (form.category.trim() !== (detail.category ?? '')) patch.category = form.category.trim()
        if (form.networkOrRail.trim() !== (detail.networkOrRail ?? '')) patch.networkOrRail = form.networkOrRail.trim()
        if (form.type.trim() !== (detail.type ?? '')) patch.type = form.type.trim()
        if (form.version.trim() !== (detail.version ?? '')) patch.version = form.version.trim()
        if (!sameList(form.assets, detail.supportedAssets)) patch.supportedAssets = csvList(form.assets)
        if (!sameList(form.currencies.toUpperCase(), detail.supportedCurrencies))
          patch.supportedCurrencies = csvList(form.currencies.toUpperCase())
        if (!sameList(form.corridors, detail.supportedCorridors))
          patch.supportedCorridors = csvList(form.corridors)
        if (!sameList(form.jurisdictions.toUpperCase(), detail.supportedJurisdictions))
          patch.supportedJurisdictions = csvList(form.jurisdictions.toUpperCase())
        if (Object.keys(patch).length === 1) {
          throw new Error('Change at least one field first — nothing was sent.')
        }
        const result = await updateIntegration(detail.integrationId, patch, { idempotencyKey: newIdempotencyKey() })
        onDone()
        if (result.kind === 'approval') {
          return <ApprovalReceipt approval={result.approval} what={`Editing ${integrationDisplayName(detail)}`} />
        }
        onApplied(result.integration)
        return (
          <Alert>
            <Alert.Indicator />
            <Alert.Content>
              <Alert.Title>Edit applied</Alert.Title>
              <Alert.Description>{`${integrationDisplayName(result.integration)} updated.`}</Alert.Description>
            </Alert.Content>
          </Alert>
        )
      }}
    >
      <div className="grid gap-3 grid-12 md:grid-12-2">
        <FormField label="Name (applies at once)" value={form.name} onChange={set('name')} />
        <FormField label="Version (applies at once)" value={form.version} onChange={set('version')} />
        <FormField label="Notes (applies at once)" value={form.notes} onChange={set('notes')} placeholder="Anything a reviewer should know" />
        <FormField label="Category (needs second admin)" value={form.category} onChange={set('category')} hint={`Shown as ${categoryDisplayLabel(detail)}.`} />
        <FormField label="Network / rail (needs second admin)" value={form.networkOrRail} onChange={set('networkOrRail')} hint={detail.networkOrRail ? `Shown as ${railLabel(detail.networkOrRail)}.` : undefined} />
        <FormField label="Type (needs second admin)" value={form.type} onChange={set('type')} hint={detail.type ? `Shown as ${plainTypeLabel(detail.type)}.` : undefined} />
        <FormField label="Assets (needs second admin)" value={form.assets} onChange={set('assets')} hint="Comma separated." />
        <FormField label="Currencies (needs second admin)" value={form.currencies} onChange={set('currencies')} hint="Comma separated." />
        <FormField label="Corridor codes (needs second admin)" value={form.corridors} onChange={set('corridors')} hint="Comma separated." />
        <FormField label="Countries (needs second admin)" value={form.jurisdictions} onChange={set('jurisdictions')} hint="Comma separated." />
      </div>
    </ReasonAction>
  )
}
