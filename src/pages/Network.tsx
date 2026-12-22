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
import { categoryDisplayLabel, categoryLabel } from './wave5-plain'
import { activationLabelText, environmentLabelText } from '../lib/labels'
import { labelledCountsByKey } from '../lib/dedupe'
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
import { currencyListText, integrationName, listText, plainStatus, statusFilterOptions } from './wave3-helpers'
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

  const filters = useMemo(
    () => ({
      category: searchParams.get('category') ?? undefined,
      status: searchParams.get('status') ?? undefined,
      environment: searchParams.get('environment') ?? undefined,
      jurisdiction: searchParams.get('jurisdiction') ?? undefined,
      corridorId: searchParams.get('corridorId') ?? undefined,
    }),
    [searchParams],
  )
  const setFilter = useCallback(
    (key: string, value: string) => {
      const next = new URLSearchParams(searchParams)
      if (value) next.set(key, value)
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

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return items
    return items.filter((row) =>
      [integrationName(row), row.integrationId, row.category, row.categoryName, row.categoryLabel, row.networkOrRail, row.type,
        ...(row.supportedCurrencies ?? []), ...(row.supportedCorridors ?? [])]
        .filter(Boolean).join(' ').toLowerCase().includes(q),
    )
  }, [items, search])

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

  return (
    <>
      <PageHeader
        title="Network & integrations"
      />
      <RefreshBar lastUpdated={lastUpdated} fetchMs={fetchMs} loading={loading} onRefresh={load} />

      <div className="mb-6 grid gap-6 lg:grid-cols-3">
        <MetricsRow className="lg:col-span-2">
          <MetricCard label="Integrations" value={loaded ? page.totalItems : '—'} hint="Matching filters" />
          <MetricCard
            label="Active"
            value={summary?.countsByStatus?.active ?? groupCount(listSummary?.byStatus, 'active') ?? 'unavailable'}
            hint="Platform total"
          />
          <MetricCard label="Corridors" value={summary?.corridors ?? 'unavailable'} hint="Platform total, all statuses" />
          <MetricCard label="Institutions" value={summary?.institutions ?? 'unavailable'} hint="Platform total" />
        </MetricsRow>
        <CountsChart
          title="Integrations by status"
          counts={summary?.countsByStatus ?? listSummary?.byStatus ?? null}
          hrefFor={(key) => `/network?status=${encodeURIComponent(key)}`}
        />
      </div>
      <div className="mb-6 grid gap-6 lg:grid-cols-2">
        {(() => {
          // Backend byCategoryLabelled labels render verbatim;
          // raw category counts are the fallback for older backends.
          const labelled = labelledCountsByKey(listSummary?.byCategoryLabelled)
          // A bar merging several raw keys under one label must
          // not link to just one of them; single-key bars link
          // with the raw key, never the label.
          const keysPerLabel = new Map<string, number>()
          for (const label of Object.values(labelled?.labels ?? {})) {
            keysPerLabel.set(label, (keysPerLabel.get(label) ?? 0) + 1)
          }
          return (
            <CountsChart
              title="Integrations by category"
              counts={labelled?.counts ?? summary?.countsByCategory ?? listSummary?.byCategory ?? null}
              labelOf={labelled ? (key) => labelled.labels[key] ?? categoryLabel(key) : categoryLabel}
              hrefFor={(key) =>
                labelled && (keysPerLabel.get(labelled.labels[key] ?? '') ?? 0) > 1
                  ? undefined
                  : `/network?category=${encodeURIComponent(key)}`
              }
            />
          )
        })()}
        <CountsChart title="Corridors by status" counts={summary?.corridorsByStatus ?? null} />
      </div>

      {listSummary?.truncated ? (
        <p className="mb-4 text-sm text-fg-muted">
          Integration counts are truncated: the backend flagged this summary as truncated, so the
          grouped counts above may not cover every integration.
        </p>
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
            selectedKey={filters.category ?? ''}
            onSelectionChange={(key) => setFilter('category', key == null ? '' : String(key))}
          >
            <Select.Trigger><Select.Value /><Select.Indicator /></Select.Trigger>
            <Select.Popover>
              <ListBox>
                <ListBox.Item key="" id="">All categories</ListBox.Item>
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
                  const real = [
                    ...new Set([
                      ...Object.keys(summary?.countsByCategory ?? {}),
                      ...Object.keys(listSummary?.byCategory ?? {}),
                      ...(listSummary?.byCategoryLabelled?.map((e) => e.key) ?? []),
                      ...(filters.category ? [filters.category] : []),
                      ...labels.keys(),
                    ]),
                  ].filter((c) => (labels.get(c) ?? categoryLabel(c)) !== 'Category not recorded')
                  const options = real.length
                    ? real
                    : ['stablecoins', 'banking', 'payments', 'fx', 'liquidity',
                       'custody', 'messaging', 'compliance', 'cards', 'blockchain']
                  return options.map((c) => ({ value: c, label: labels.get(c) ?? categoryLabel(c) }))
                })().map(({ value, label }) => (
                  <ListBox.Item key={value} id={value}>{label}</ListBox.Item>
                ))}
              </ListBox>
            </Select.Popover>
          </Select>
        </FilterField>
        <FilterField label="Status">
          <Select
            aria-label="Status filter"
            selectedKey={filters.status ?? ''}
            onSelectionChange={(key) => setFilter('status', key == null ? '' : String(key))}
          >
            <Select.Trigger><Select.Value /><Select.Indicator /></Select.Trigger>
            <Select.Popover>
              <ListBox>
                {statusFilterOptions(STATUS_OPTIONS).map(({ value: s, label }) => (
                  <ListBox.Item key={s} id={s}>{label}</ListBox.Item>
                ))}
              </ListBox>
            </Select.Popover>
          </Select>
        </FilterField>
        <FilterField label="Environment">
          <Input aria-label="Environment filter" value={filters.environment ?? ''} onChange={(e) => setFilter('environment', e.target.value)} placeholder="sandbox" />
        </FilterField>
        <FilterField label="Country">
          <Input aria-label="Jurisdiction filter" value={filters.jurisdiction ?? ''} onChange={(e) => setFilter('jurisdiction', e.target.value)} placeholder="NG" />
        </FilterField>
        <FilterField label="Corridor code">
          <Input aria-label="Corridor filter" value={filters.corridorId ?? ''} onChange={(e) => setFilter('corridorId', e.target.value)} placeholder="NG-US" />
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
            Showing {visible.length} of {items.length} on this page · {page.totalItems} matching in total{search.trim() ? ` matching “${search.trim()}”` : ''}.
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
                  {visible.map((row) => (
                    <tr key={row.integrationId}>
                      <td><NameCell name={integrationName(row)} code={row.integrationId} /></td>
                      <td>{categoryDisplayLabel(row)}</td>
                      <td>{row.type ? plainStatus(row.type) : '—'}</td>
                      <td>{row.networkOrRail ?? '—'}</td>
                      <td>{row.environment ? environmentLabelText(row.environment) : '—'}</td>
                      <td>{row.health ? <StatusBadge status={row.health}>{plainStatus(row.health)}</StatusBadge> : '—'}</td>
                      <td>
                        <StatusBadge status={row.activationStatus}>{activationLabelText(row.activationLabel, row.activationStatus)}</StatusBadge>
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
          title={detail ? integrationName(detail) : selectedId}
          eyebrow="Integration detail"
          onClose={() => setSelectedId(null)}
        >
<div className="flex flex-col gap-4">
            {detailState ? <DataStateView state={detailState} onRetry={() => openDetail(selectedId)} /> : null}
            {detail ? (
              <>
                <dl className="grid gap-3 text-sm">
                  <div><dt className="text-fg-muted">Code</dt><dd className="font-mono">{detail.integrationId}</dd></div>
                  <div><dt className="text-fg-muted">Status</dt><dd><StatusBadge status={detail.activationStatus}>{activationLabelText(detail.activationLabel, detail.activationStatus)}</StatusBadge></dd></div>
                  <div><dt className="text-fg-muted">Category</dt><dd>{categoryDisplayLabel(detail)}</dd></div>
                  <div><dt className="text-fg-muted">Network / rail</dt><dd>{detail.networkOrRail ?? '—'}</dd></div>
                  <div><dt className="text-fg-muted">Type</dt><dd>{detail.type ? plainStatus(detail.type) : '—'}</dd></div>
                  <div><dt className="text-fg-muted">Environment</dt><dd>{detail.environment ? environmentLabelText(detail.environment) : '—'}</dd></div>
                  <div><dt className="text-fg-muted">Assets</dt><dd>{listText(detail.supportedAssets)}</dd></div>
                  <div><dt className="text-fg-muted">Currencies</dt><dd>{currencyListText(detail.supportedCurrencies)}</dd></div>
                  <div><dt className="text-fg-muted">Countries</dt><dd>{listText(detail.supportedJurisdictions)}</dd></div>
                  <div>
                    <dt className="text-fg-muted">Corridors</dt>
                    <dd>
                      {detail.supportedCorridors?.length ? detail.supportedCorridors.map((c) => (
                        <Link key={c} className="mr-2 text-accent underline" to="/corridors">{c}</Link>
                      )) : '—'}
                    </dd>
                  </div>
                  <div><dt className="text-fg-muted">Compliance checks</dt><dd>{listText(detail.complianceRequirements)}</dd></div>
                  <div><dt className="text-fg-muted">Version</dt><dd>{detail.version ?? '—'}</dd></div>
                </dl>

                {health ? (
                  <p className="text-sm text-fg-muted">
                    Health check: {health.getStatus === 'live' ? 'responding' : plainStatus(health.getStatus)}
                    {health.credential && !health.credential.present
                      ? ` · credential missing (${health.credential.missingCredentialName}) — named only, never shown`
                      : ''}
                    {health.goLiveGate ? ` · go-live: ${plainStatus(health.goLiveGate)}` : ''}
                    {health.gateBlockingReason ? ` — ${health.gateBlockingReason}` : ''}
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
                                <td>{plainStatus(key.replace(/([A-Z])/g, ' $1'))}</td>
                                <td>{typeof value === 'boolean' ? (value ? 'Yes' : 'No') : String(value)}</td>
                              </tr>
                            ))}
                        </tbody>
                    </LedgerTable>
                    <p className="mt-2 text-xs text-fg-muted">
                      Retry and reversal are allowed only where declared here — never guessed.
                    </p>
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
                        description="Files a request for a second admin to approve. Activation is refused while go-live checks are open — the refusal will name them."
                        buttonLabel="Review & file activation"
                        confirmLabel={`activate ${integrationName(detail)}`}
                        onSubmit={async (reason) => {
                          const approval = await fileIntegrationLifecycle(detail.integrationId, 'activate', { reason }, { idempotencyKey: newIdempotencyKey() })
                          return <ApprovalReceipt approval={approval} what={`Activating ${integrationName(detail)}`} />
                        }}
                      />
                    ) : (
                      <ReasonAction
                        title="Suspend integration"
                        description="Files a request for a second admin to approve. Only an active integration can be suspended."
                        buttonLabel="Review & file suspension"
                        confirmLabel={`suspend ${integrationName(detail)}`}
                        onSubmit={async (reason) => {
                          const approval = await fileIntegrationLifecycle(detail.integrationId, 'suspend', { reason }, { idempotencyKey: newIdempotencyKey() })
                          return <ApprovalReceipt approval={approval} what={`Suspending ${integrationName(detail)}`} />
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
    environment: 'sandbox', currencies: '', corridors: '', jurisdictions: '', notes: '',
  })
  const set = (key: keyof typeof form) => (value: string) => setForm((f) => ({ ...f, [key]: value }))
  return (
    <div className="mb-4">
      <ReasonAction
        title="Register integration"
        description="Files a registration request for a second admin to approve. The catalogue entry (planned, never live) exists only after approval; activation is a separate filing."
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
              environment: form.environment.trim() || 'sandbox',
              supportedCurrencies: csvList(form.currencies.toUpperCase()),
              supportedCorridors: csvList(form.corridors),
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
              what={`Registering ${form.name.trim()} (${form.id.trim()})`}
            />
          )
        }}
      >
        <div className="grid gap-3 md:grid-cols-3">
          <FormField label="Name" value={form.name} onChange={set('name')} placeholder="Provider name" />
          <FormField label="Code" value={form.id} onChange={set('id')} placeholder="e.g. circle-usdc" hint="Short code you choose." />
          <FormField label="Category (new integration)" value={form.category} onChange={set('category')} placeholder="e.g. Stablecoins" />
          <FormField label="Network / rail" value={form.networkOrRail} onChange={set('networkOrRail')} placeholder="e.g. Circle" />
          <FormField label="Type" value={form.type} onChange={set('type')} placeholder="e.g. api" />
          <FormField label="Environment" value={form.environment} onChange={set('environment')} placeholder="sandbox" />
          <FormField label="Adapter names" value={form.adapterIds} onChange={set('adapterIds')} placeholder="e.g. circle" hint="Comma separated." />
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
      description="Name, notes and version apply at once. Changing category, network/rail, type, assets, currencies, corridors or countries files a request for a second admin — the receipt will say which happened. Only fields you change are sent."
      buttonLabel="Review & save edit"
      confirmLabel={`edit ${integrationName(detail)}`}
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
          return <ApprovalReceipt approval={result.approval} what={`Editing ${integrationName(detail)}`} />
        }
        onApplied(result.integration)
        return (
          <Alert>
            <Alert.Indicator />
            <Alert.Content>
              <Alert.Title>Edit applied</Alert.Title>
              <Alert.Description>{integrationName(result.integration)} was updated and written to the audit trail.</Alert.Description>
            </Alert.Content>
          </Alert>
        )
      }}
    >
      <div className="grid gap-3 md:grid-cols-2">
        <FormField label="Name (applies at once)" value={form.name} onChange={set('name')} />
        <FormField label="Version (applies at once)" value={form.version} onChange={set('version')} />
        <FormField label="Notes (applies at once)" value={form.notes} onChange={set('notes')} placeholder="Anything a reviewer should know" />
        <FormField label="Category (needs second admin)" value={form.category} onChange={set('category')} />
        <FormField label="Network / rail (needs second admin)" value={form.networkOrRail} onChange={set('networkOrRail')} />
        <FormField label="Type (needs second admin)" value={form.type} onChange={set('type')} />
        <FormField label="Assets (needs second admin)" value={form.assets} onChange={set('assets')} hint="Comma separated." />
        <FormField label="Currencies (needs second admin)" value={form.currencies} onChange={set('currencies')} hint="Comma separated." />
        <FormField label="Corridor codes (needs second admin)" value={form.corridors} onChange={set('corridors')} hint="Comma separated." />
        <FormField label="Countries (needs second admin)" value={form.jurisdictions} onChange={set('jurisdictions')} hint="Comma separated." />
      </div>
    </ReasonAction>
  )
}
