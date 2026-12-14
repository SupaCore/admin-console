import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Alert, Button, Card, Input, Table } from '@heroui/react'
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
} from '../components/ui'
import RefreshBar from '../components/RefreshBar'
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
  type NetworkSummary,
  type PageInfo,
} from '../api'
import { ApprovalReceipt, CountsChart, FormField, NameCell, ReasonAction } from './wave3'
import { integrationName, listText, plainStatus } from './wave3-helpers'

/**
 * Network & integrations — Wave 3 admin.
 * Register (starts planned), edit (material fields dual-controlled),
 * activate/suspend (dual control). Planned is shown as planned, never
 * as live; registering creates no connection and no credential.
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
        setSummary(summaryResult)
        setLoaded(true)
        setLoading(false)
        setLastUpdated(new Date())
        setFetchMs(Date.now() - started)
        if (result.items.length === 0) {
          setState({
            status: 'empty',
            title: 'No integrations match',
            description: 'No integrations match these filters. A planned integration shows as planned — never as live.',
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
      [integrationName(row), row.integrationId, row.category, row.networkOrRail, row.type,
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
        description="Every external connection SupaCore plans or uses — banks, payment rails, blockchains and partners — with its real status. Planned means planned, not live."
      />
      <RefreshBar lastUpdated={lastUpdated} fetchMs={fetchMs} loading={loading} onRefresh={load} />

      <div className="mb-4 grid gap-4 lg:grid-cols-3">
        <MetricsRow className="lg:col-span-2">
          <MetricCard label="Planned (not live)" value={summary?.countsByStatus?.planned ?? 'unavailable'} />
          <MetricCard label="Active" value={summary?.countsByStatus?.active ?? 'unavailable'} />
          <MetricCard label="Corridors" value={summary?.corridors ?? 'unavailable'} />
          <MetricCard label="Institutions" value={summary?.institutions ?? 'unavailable'} />
        </MetricsRow>
        <CountsChart
          title="Integrations by status"
          counts={summary?.countsByStatus ?? null}
          hrefFor={(key) => `/network?status=${encodeURIComponent(key)}`}
        />
      </div>
      <div className="mb-4 grid gap-4 lg:grid-cols-2">
        <CountsChart title="Integrations by category" counts={summary?.countsByCategory ?? null} />
        <CountsChart title="Corridors by status" counts={summary?.corridorsByStatus ?? null} />
      </div>

      <RoleGate action="mutate">
        <div className="mb-4">
          <Button variant="primary" size="sm" onPress={() => setShowCreate((v) => !v)}>
            {showCreate ? 'Close register form' : 'Register integration'}
          </Button>
        </div>
        {showCreate ? <CreateIntegrationForm onDone={load} /> : null}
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
          <Input aria-label="Category filter" value={filters.category ?? ''} onChange={(e) => setFilter('category', e.target.value)} placeholder="e.g. stablecoins" />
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
                {STATUS_OPTIONS.map((s) => (
                  <ListBox.Item key={s} id={s}>{s === '' ? 'All statuses' : plainStatus(s)}</ListBox.Item>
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
            Showing {visible.length} of {items.length} on this page{search.trim() ? ` matching “${search.trim()}”` : ''}.
          </p>
          <div className="overflow-hidden rounded-[var(--radius-panel)] border border-line bg-canvas-elevated">
            <Table aria-label="Integrations">
              <Table.Content>
                <Table.Header>
                  <Table.Column isRowHeader>Integration</Table.Column>
                  <Table.Column>Category</Table.Column>
                  <Table.Column>Network / rail</Table.Column>
                  <Table.Column>Environment</Table.Column>
                  <Table.Column>Health</Table.Column>
                  <Table.Column>Status</Table.Column>
                  <Table.Column>Detail</Table.Column>
                </Table.Header>
                <Table.Body>
                  {visible.map((row) => (
                    <Table.Row key={row.integrationId}>
                      <Table.Cell><NameCell name={integrationName(row)} code={row.integrationId} /></Table.Cell>
                      <Table.Cell>{row.category ? plainStatus(row.category) : '—'}</Table.Cell>
                      <Table.Cell>{row.networkOrRail ?? '—'}</Table.Cell>
                      <Table.Cell>{row.environment ? plainStatus(row.environment) : '—'}</Table.Cell>
                      <Table.Cell>{row.health ? <StatusBadge status={row.health}>{plainStatus(row.health)}</StatusBadge> : '—'}</Table.Cell>
                      <Table.Cell>
                        <StatusBadge status={row.activationStatus}>{plainStatus(row.activationStatus)}</StatusBadge>
                        {row.activationStatus === 'planned' ? <span className="block text-xs text-fg-muted">planned — not live</span> : null}
                      </Table.Cell>
                      <Table.Cell>
                        <Button variant="secondary" size="sm" onPress={() => openDetail(row.integrationId)}>View detail</Button>
                      </Table.Cell>
                    </Table.Row>
                  ))}
                </Table.Body>
              </Table.Content>
            </Table>
          </div>
          <PaginationControls
            page={page}
            onPageChange={(next) => setPageNumber(next)}
            onPageSizeChange={(size) => { setPageSize(size); setPageNumber(1) }}
          />
        </>
      ) : null}

      {selectedId ? (
        <Card className="mt-4 border border-line bg-canvas-elevated">
          <Card.Header>
            <Card.Title>{detail ? integrationName(detail) : selectedId}</Card.Title>
          </Card.Header>
          <Card.Content className="flex flex-col gap-4">
            {detailState ? <DataStateView state={detailState} onRetry={() => openDetail(selectedId)} /> : null}
            {detail ? (
              <>
                <dl className="grid gap-3 text-sm md:grid-cols-3">
                  <div><dt className="text-fg-muted">Code</dt><dd className="font-mono">{detail.integrationId}</dd></div>
                  <div><dt className="text-fg-muted">Status</dt><dd><StatusBadge status={detail.activationStatus}>{plainStatus(detail.activationStatus)}</StatusBadge></dd></div>
                  <div><dt className="text-fg-muted">Category</dt><dd>{detail.category ? plainStatus(detail.category) : '—'}</dd></div>
                  <div><dt className="text-fg-muted">Network / rail</dt><dd>{detail.networkOrRail ?? '—'}</dd></div>
                  <div><dt className="text-fg-muted">Type</dt><dd>{detail.type ? plainStatus(detail.type) : '—'}</dd></div>
                  <div><dt className="text-fg-muted">Environment</dt><dd>{detail.environment ? plainStatus(detail.environment) : '—'}</dd></div>
                  <div><dt className="text-fg-muted">Assets</dt><dd>{listText(detail.supportedAssets)}</dd></div>
                  <div><dt className="text-fg-muted">Currencies</dt><dd>{listText(detail.supportedCurrencies)}</dd></div>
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
                    <Table aria-label="Integration capabilities">
                      <Table.Content>
                        <Table.Header>
                          <Table.Column isRowHeader>Capability</Table.Column>
                          <Table.Column>Declared</Table.Column>
                        </Table.Header>
                        <Table.Body>
                          {Object.entries(capabilities)
                            .filter(([, v]) => typeof v === 'boolean' || typeof v === 'string')
                            .map(([key, value]) => (
                              <Table.Row key={key}>
                                <Table.Cell>{plainStatus(key.replace(/([A-Z])/g, ' $1'))}</Table.Cell>
                                <Table.Cell>{typeof value === 'boolean' ? (value ? 'Yes' : 'No') : String(value)}</Table.Cell>
                              </Table.Row>
                            ))}
                        </Table.Body>
                      </Table.Content>
                    </Table>
                    <p className="mt-2 text-xs text-fg-muted">
                      Retry and reversal are allowed only where declared here — never guessed.
                    </p>
                  </div>
                ) : null}

                <RoleGate action="mutate">
                  <div className="grid gap-4 lg:grid-cols-2">
                    <EditIntegrationForm detail={detail} onDone={() => { load(); openDetail(detail.integrationId) }} />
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
          </Card.Content>
        </Card>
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
        description="Creates a planned catalogue entry only. It connects to nothing, holds no credential, and cannot move money until it is separately activated by a second admin."
        buttonLabel="Review & register"
        confirmLabel={`register ${form.name || form.id || '(name needed)'} as planned`}
        onSubmit={async () => {
          if (!form.id.trim() || !form.name.trim() || !form.category.trim() || !form.networkOrRail.trim()) {
            throw new Error('Code, name, category and network/rail are required.')
          }
          const created = await createIntegration(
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
            },
            { idempotencyKey: newIdempotencyKey() },
          )
          onDone()
          return (
            <Alert>
              <Alert.Indicator />
              <Alert.Content>
                <Alert.Title>Registered as planned</Alert.Title>
                <Alert.Description>
                  {integrationName(created)} is in the catalogue as planned — not live, not connected.
                </Alert.Description>
              </Alert.Content>
            </Alert>
          )
        }}
      >
        <div className="grid gap-3 md:grid-cols-3">
          <FormField label="Name" value={form.name} onChange={set('name')} placeholder="e.g. Circle USDC" />
          <FormField label="Code" value={form.id} onChange={set('id')} placeholder="e.g. circle-usdc" hint="Short code you choose." />
          <FormField label="Category (new integration)" value={form.category} onChange={set('category')} placeholder="e.g. stablecoins" />
          <FormField label="Network / rail" value={form.networkOrRail} onChange={set('networkOrRail')} placeholder="e.g. Circle" />
          <FormField label="Type" value={form.type} onChange={set('type')} placeholder="e.g. api" />
          <FormField label="Environment" value={form.environment} onChange={set('environment')} placeholder="sandbox" />
          <FormField label="Adapter names" value={form.adapterIds} onChange={set('adapterIds')} placeholder="e.g. circle" hint="Comma separated." />
          <FormField label="Currencies" value={form.currencies} onChange={set('currencies')} placeholder="USD, NGN" hint="Comma separated." />
          <FormField label="Corridor codes" value={form.corridors} onChange={set('corridors')} placeholder="NG-US" hint="Comma separated." />
          <FormField label="Countries" value={form.jurisdictions} onChange={set('jurisdictions')} placeholder="NG, US" hint="Comma separated." />
          <FormField label="Notes" value={form.notes} onChange={set('notes')} placeholder="Anything a reviewer should know" />
        </div>
      </ReasonAction>
    </div>
  )
}

function EditIntegrationForm({ detail, onDone }: { detail: IntegrationDetail; onDone: () => void }) {
  const [form, setForm] = useState({
    name: detail.name ?? '',
    category: detail.category ?? '',
    networkOrRail: detail.networkOrRail ?? '',
    type: detail.type ?? '',
    version: detail.version ?? '',
    currencies: (detail.supportedCurrencies ?? []).join(', '),
    corridors: (detail.supportedCorridors ?? []).join(', '),
    jurisdictions: (detail.supportedJurisdictions ?? []).join(', '),
  })
  const set = (key: keyof typeof form) => (value: string) => setForm((f) => ({ ...f, [key]: value }))
  return (
    <ReasonAction
      title="Edit integration"
      description="Name, version, currencies, corridors and countries apply at once. Changing category, network/rail or type files a request for a second admin — the receipt will say which happened."
      buttonLabel="Review & save edit"
      confirmLabel={`edit ${integrationName(detail)}`}
      onSubmit={async (reason) => {
        const patch: Parameters<typeof updateIntegration>[1] = { reason }
        if (form.name.trim() && form.name.trim() !== (detail.name ?? '')) patch.name = form.name.trim()
        if (form.category.trim() !== (detail.category ?? '')) patch.category = form.category.trim()
        if (form.networkOrRail.trim() !== (detail.networkOrRail ?? '')) patch.networkOrRail = form.networkOrRail.trim()
        if (form.type.trim() !== (detail.type ?? '')) patch.type = form.type.trim()
        if (form.version.trim() !== (detail.version ?? '')) patch.version = form.version.trim()
        patch.supportedCurrencies = csvList(form.currencies.toUpperCase())
        patch.supportedCorridors = csvList(form.corridors)
        patch.supportedJurisdictions = csvList(form.jurisdictions.toUpperCase())
        const result = await updateIntegration(detail.integrationId, patch, { idempotencyKey: newIdempotencyKey() })
        onDone()
        if (result.kind === 'approval') {
          return <ApprovalReceipt approval={result.approval} what={`Editing ${integrationName(detail)}`} />
        }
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
        <FormField label="Name" value={form.name} onChange={set('name')} />
        <FormField label="Version" value={form.version} onChange={set('version')} />
        <FormField label="Category (needs second admin)" value={form.category} onChange={set('category')} />
        <FormField label="Network / rail (needs second admin)" value={form.networkOrRail} onChange={set('networkOrRail')} />
        <FormField label="Type (needs second admin)" value={form.type} onChange={set('type')} />
        <FormField label="Currencies" value={form.currencies} onChange={set('currencies')} hint="Comma separated." />
        <FormField label="Corridor codes" value={form.corridors} onChange={set('corridors')} hint="Comma separated." />
        <FormField label="Countries" value={form.jurisdictions} onChange={set('jurisdictions')} hint="Comma separated." />
      </div>
    </ReasonAction>
  )
}
