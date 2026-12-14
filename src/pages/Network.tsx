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
import {
  fetchIntegrationCapabilities,
  fetchIntegrationDetail,
  fetchIntegrationHealth,
  fetchIntegrations,
  fetchNetworkSummary,
  type AdapterCapabilities,
  type Integration,
  type IntegrationDetail,
  type IntegrationHealth,
  type NetworkSummary,
  type PageInfo,
} from '../api'

/**
 * A25 Network & Integration Management (`/network`) — Phase A2.
 *
 * Registry model + READ views only (B-46). Calls E115 list, E116 detail,
 * E121 health, E122 capabilities, E125 network summary. Activation /
 * suspension controls land in Phase A4 with dual control — no activate or
 * suspend button exists here.
 *
 * No-fake-integrations rule: an integration with status `planned`,
 * `under-development`, `configured`, `connected` or `verified` displays
 * exactly that status — never as `active` or `live`. Planned counts and
 * active counts are separate numbers, never merged.
 */
const STATUS_OPTIONS = [
  '',
  'planned',
  'under-development',
  'configured',
  'connected',
  'verified',
  'active',
  'suspended',
  'deprecated',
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
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [fetchMs, setFetchMs] = useState<number | null>(null)
  const [loading, setLoading] = useState(true)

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
            description:
              'No registry entries match these filters. The registry is the complete intended network — a planned integration shows as planned, never as live.',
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
      .catch((error: unknown) => {
        setDetailState(stateForError(error))
      })
  }

  const hasData = loaded && items.length > 0
  const plannedCount = summary?.countsByStatus?.planned
  const activeCount = summary?.countsByStatus?.active

  return (
    <>
      <PageHeader
        title="Network & Integration Management"
        description="Global integration registry: every integration (traditional rails, SWIFT/ISO 20022, CBDC, stablecoins, blockchains/DLT, tokenised assets/custody) with its status. Planned is shown as planned, never as live."
      />
      <RefreshBar lastUpdated={lastUpdated} fetchMs={fetchMs} loading={loading} onRefresh={load} />
      <Alert className="mb-4 max-w-2xl">
        <Alert.Indicator />
        <Alert.Content>
          <Alert.Title>Read-only in Phase A2</Alert.Title>
          <Alert.Description>
            Registration, activation and suspension land in Phase A4 with dual
            control (E117–E120). This page shows the registry as it is — it
            creates no connectivity and no adapter.
          </Alert.Description>
        </Alert.Content>
      </Alert>

      {summary ? (
        <MetricsRow className="mb-4">
          <MetricCard label="Planned integrations" value={plannedCount ?? 'unavailable'} />
          <MetricCard label="Active integrations" value={activeCount ?? 'unavailable'} />
          <MetricCard label="Corridors" value={summary.corridors ?? 'unavailable'} />
          <MetricCard label="Institutions" value={summary.institutions ?? 'unavailable'} />
        </MetricsRow>
      ) : null}

      <FilterBar>
        <FilterField label="Category">
          <Input aria-label="Category filter" value={filters.category ?? ''} onChange={(e) => setFilter('category', e.target.value)} placeholder="e.g. cbdc" />
        </FilterField>
        <FilterField label="Status">
          <Select
            aria-label="Status filter"
            selectedKey={filters.status ?? ''}
            onSelectionChange={(key) => setFilter('status', key == null ? '' : String(key))}
          >
            <Select.Trigger>
              <Select.Value />
              <Select.Indicator />
            </Select.Trigger>
            <Select.Popover>
              <ListBox>
                {STATUS_OPTIONS.map((s) => (
                  <ListBox.Item key={s} id={s}>
                    {s === '' ? 'All statuses' : s}
                  </ListBox.Item>
                ))}
              </ListBox>
            </Select.Popover>
          </Select>
        </FilterField>
        <FilterField label="Environment">
          <Input aria-label="Environment filter" value={filters.environment ?? ''} onChange={(e) => setFilter('environment', e.target.value)} placeholder="sandbox" />
        </FilterField>
        <FilterField label="Jurisdiction">
          <Input aria-label="Jurisdiction filter" value={filters.jurisdiction ?? ''} onChange={(e) => setFilter('jurisdiction', e.target.value)} placeholder="NG" />
        </FilterField>
        <FilterField label="Corridor">
          <Input aria-label="Corridor filter" value={filters.corridorId ?? ''} onChange={(e) => setFilter('corridorId', e.target.value)} placeholder="NG-USD" />
        </FilterField>
      </FilterBar>

      {state.status === 'error' ||
      state.status === 'forbidden' ||
      state.status === 'not-found' ||
      state.status === 'unavailable' ||
      state.status === 'not-configured' ? (
        <DataStateView state={state} onRetry={load} />
      ) : !loaded && state.status === 'loading' ? (
        <SkeletonTable cols={8} />
      ) : !hasData ? (
        <DataStateView state={state} onRetry={load} />
      ) : null}

      {hasData ? (
        <>
          <div className="overflow-hidden rounded-[var(--radius-panel)] border border-line bg-canvas-elevated">
          <Table aria-label="Integrations">
            <Table.Content>
              <Table.Header>
                <Table.Column isRowHeader>Integration</Table.Column>
                <Table.Column>Category</Table.Column>
                <Table.Column>Network / rail</Table.Column>
                <Table.Column>Type</Table.Column>
                <Table.Column>Environment</Table.Column>
                <Table.Column>Health</Table.Column>
                <Table.Column>Status</Table.Column>
                <Table.Column>Detail</Table.Column>
              </Table.Header>
              <Table.Body>
                {items.map((row) => (
                  <Table.Row key={row.integrationId}>
                    <Table.Cell>
                      <span className="font-mono">{row.integrationId}</span>
                    </Table.Cell>
                    <Table.Cell>{row.category ?? '—'}</Table.Cell>
                    <Table.Cell>{row.networkOrRail ?? '—'}</Table.Cell>
                    <Table.Cell>{row.type ?? '—'}</Table.Cell>
                    <Table.Cell>{row.environment ?? '—'}</Table.Cell>
                    <Table.Cell>
                      {row.health ? <StatusBadge status={row.health} /> : '—'}
                    </Table.Cell>
                    <Table.Cell>
                      <StatusBadge status={row.activationStatus}>{row.activationStatus}</StatusBadge>
                      {row.activationStatus === 'planned' ? (
                        <span className="block text-xs text-fg-muted">planned — not live</span>
                      ) : null}
                    </Table.Cell>
                    <Table.Cell>
                      <Button variant="secondary" size="sm" onPress={() => openDetail(row.integrationId)}>
                        View detail
                      </Button>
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
            onPageSizeChange={(size) => {
              setPageSize(size)
              setPageNumber(1)
            }}
          />
        </>
      ) : null}

      {selectedId ? (
        <Card className="mt-4 border border-line bg-canvas-elevated">
          <Card.Header>
            <Card.Title>Integration {selectedId}</Card.Title>
          </Card.Header>
          <Card.Content className="flex flex-col gap-4">
            {detailState ? <DataStateView state={detailState} /> : null}
            {detail ? (
              <>
                <dl className="grid gap-3 text-sm md:grid-cols-3">
                  <div>
                    <dt className="text-fg-muted">Category</dt>
                    <dd>{detail.category ?? '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-fg-muted">Network / rail</dt>
                    <dd>{detail.networkOrRail ?? '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-fg-muted">Adapter ID</dt>
                    <dd className="font-mono">{detail.adapterId ?? '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-fg-muted">Assets</dt>
                    <dd>{detail.supportedAssets?.join(', ') ?? '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-fg-muted">Currencies</dt>
                    <dd>{detail.supportedCurrencies?.join(', ') ?? '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-fg-muted">Jurisdictions</dt>
                    <dd>{detail.supportedJurisdictions?.join(', ') ?? '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-fg-muted">Corridors</dt>
                    <dd>
                      {detail.supportedCorridors?.map((c) => (
                        <Link key={c} className="mr-2 text-accent underline" to="/corridors">
                          {c}
                        </Link>
                      )) ?? '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-fg-muted">Compliance requirements</dt>
                    <dd>{detail.complianceRequirements?.join(', ') ?? '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-fg-muted">Version</dt>
                    <dd>{detail.version ?? '—'}</dd>
                  </div>
                </dl>
                {health ? (
                  <p className="text-sm text-fg-muted">
                    Health: {health.getStatus ?? 'unavailable'}
                    {health.credential && !health.credential.present ? (
                      <>
                        {' · missing credential: '}
                        <span className="font-mono">{health.credential.missingCredentialName}</span>
                      </>
                    ) : (
                      ''
                    )}
                    {health.goLiveGate ? ` · go-live gate: ${health.goLiveGate}` : ''}
                    {health.gateBlockingReason ? ` (${health.gateBlockingReason})` : ''}
                  </p>
                ) : null}
                {capabilities ? (
                  <div>
                    <h3 className="mb-2 text-sm font-semibold">Adapter capabilities (B-48)</h3>
                    <Table aria-label="Adapter capabilities">
                      <Table.Content>
                        <Table.Header>
                          <Table.Column isRowHeader>Capability</Table.Column>
                          <Table.Column>Declared value</Table.Column>
                        </Table.Header>
                        <Table.Body>
                          {Object.entries(capabilities).map(([key, value]) => (
                            <Table.Row key={key}>
                              <Table.Cell>{key}</Table.Cell>
                              <Table.Cell>
                                <span className="font-mono text-xs">{String(value ?? '—')}</span>
                              </Table.Cell>
                            </Table.Row>
                          ))}
                        </Table.Body>
                      </Table.Content>
                    </Table>
                    <p className="mt-2 text-xs text-fg-muted">
                      Retry and reversal eligibility come from this declaration
                      — never from a frontend guess.
                    </p>
                  </div>
                ) : null}
              </>
            ) : null}
          </Card.Content>
        </Card>
      ) : null}
    </>
  )
}
