import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Alert, Button, Card, Input, Table } from '@heroui/react'
import { ListBox, Select } from '../components/ui/Select'
import {
  DataStateView,
  FilterBar,
  FilterField,
  PageHeader,
  PaginationControls,
  SkeletonTable,
  StatusBadge,
  stateForError,
  type DataState,
} from '../components/ui'
import RefreshBar from '../components/RefreshBar'
import {
  fetchCorridorDetail,
  fetchCorridorRails,
  fetchCorridors,
  type Corridor,
  type CorridorDetail,
  type CorridorRailMapping,
  type PageInfo,
} from '../api'

/**
 * A26 Corridor Registry (`/corridors`) — Phase A2.
 *
 * Registry model + READ views only (B-47). Calls E126 list, E127 detail,
 * E131 rail-to-corridor mapping. A corridor is an entity independent of
 * any one rail: multiple rails per corridor, multiple corridors per rail.
 * Activation/suspension controls land in Phase A4 with dual control (D-09
 * change-request for corridor activation is an A4 approval flow) — no
 * activate or suspend button exists here. No universal bridge currency,
 * no mandatory Stellar anchor, no single liquidity provider.
 */
const STATUS_OPTIONS = ['', 'planned', 'active', 'suspended', 'deprecated']

export default function Corridors() {
  const [searchParams, setSearchParams] = useSearchParams()
  const [state, setState] = useState<DataState>({ status: 'loading' })
  const [items, setItems] = useState<Corridor[]>([])
  const [loaded, setLoaded] = useState(false)
  const [page, setPage] = useState<PageInfo>({ page: 1, pageSize: 25, totalItems: 0, totalPages: 0 })
  const [pageNumber, setPageNumber] = useState(1)
  const [pageSize, setPageSize] = useState(25)

  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [detail, setDetail] = useState<CorridorDetail | null>(null)
  const [rails, setRails] = useState<CorridorRailMapping[]>([])
  const [detailState, setDetailState] = useState<DataState | null>(null)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [fetchMs, setFetchMs] = useState<number | null>(null)
  const [loading, setLoading] = useState(true)

  const filters = useMemo(
    () => ({
      originJurisdiction: searchParams.get('originJurisdiction') ?? undefined,
      destinationJurisdiction: searchParams.get('destinationJurisdiction') ?? undefined,
      status: searchParams.get('status') ?? undefined,
      railId: searchParams.get('railId') ?? undefined,
      institutionId: searchParams.get('institutionId') ?? undefined,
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
    fetchCorridors(filters, { page: pageNumber, pageSize })
      .then((result) => {
        setItems(result.items)
        setPage(result.page)
        setLoaded(true)
        setLoading(false)
        setLastUpdated(new Date())
        setFetchMs(Date.now() - started)
        if (result.items.length === 0) {
          setState({
            status: 'empty',
            title: 'No corridors match',
            description:
              'No corridor registry entries match these filters. A corridor is created as planned — creating one creates no rail connectivity.',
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
    setRails([])
    setDetailState({ status: 'loading' })
    Promise.all([
      fetchCorridorDetail(id),
      fetchCorridorRails(id).catch(() => [] as CorridorRailMapping[]),
    ])
      .then(([detailResult, railsResult]) => {
        setDetail(detailResult)
        setRails(railsResult)
        setDetailState(null)
      })
      .catch((error: unknown) => {
        setDetailState(stateForError(error))
      })
  }

  const hasData = loaded && items.length > 0

  return (
    <>
      <PageHeader
        title="Corridor Registry"
        description="Corridors as entities independent of any one rail: origin/destination jurisdiction, participating institutions, assets, currencies, rails, settlement methods, limits. Multiple rails per corridor, multiple corridors per rail."
      />
      <RefreshBar lastUpdated={lastUpdated} fetchMs={fetchMs} loading={loading} onRefresh={load} />
      <Alert className="mb-4 max-w-2xl">
        <Alert.Indicator />
        <Alert.Content>
          <Alert.Title>Read-only in Phase A2</Alert.Title>
          <Alert.Description>
            Corridor activation and suspension land in Phase A4 with dual
            control (D-09). This page shows the registry as it is — a new
            corridor is created as planned, and creating one creates no rail
            connectivity.
          </Alert.Description>
        </Alert.Content>
      </Alert>

      <FilterBar>
        <FilterField label="Origin jurisdiction">
          <Input aria-label="Origin jurisdiction filter" value={filters.originJurisdiction ?? ''} onChange={(e) => setFilter('originJurisdiction', e.target.value)} placeholder="NG" />
        </FilterField>
        <FilterField label="Destination jurisdiction">
          <Input aria-label="Destination jurisdiction filter" value={filters.destinationJurisdiction ?? ''} onChange={(e) => setFilter('destinationJurisdiction', e.target.value)} placeholder="US" />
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
        <FilterField label="Rail">
          <Input aria-label="Rail filter" value={filters.railId ?? ''} onChange={(e) => setFilter('railId', e.target.value)} placeholder="circle" />
        </FilterField>
        <FilterField label="Institution">
          <Input aria-label="Institution filter" value={filters.institutionId ?? ''} onChange={(e) => setFilter('institutionId', e.target.value)} placeholder="inst_…" />
        </FilterField>
      </FilterBar>

      {state.status === 'error' ||
      state.status === 'forbidden' ||
      state.status === 'not-found' ||
      state.status === 'unavailable' ||
      state.status === 'not-configured' ? (
        <DataStateView state={state} onRetry={load} />
      ) : !loaded && state.status === 'loading' ? (
        <SkeletonTable cols={7} />
      ) : !hasData ? (
        <DataStateView state={state} onRetry={load} />
      ) : null}

      {hasData ? (
        <>
          <div className="overflow-hidden rounded-[var(--radius-panel)] border border-line bg-canvas-elevated">
          <Table aria-label="Corridors">
            <Table.Content>
              <Table.Header>
                <Table.Column isRowHeader>Corridor</Table.Column>
                <Table.Column>Origin</Table.Column>
                <Table.Column>Destination</Table.Column>
                <Table.Column>Assets</Table.Column>
                <Table.Column>Currencies</Table.Column>
                <Table.Column>Status</Table.Column>
                <Table.Column>Detail</Table.Column>
              </Table.Header>
              <Table.Body>
                {items.map((row) => (
                  <Table.Row key={row.corridorId}>
                    <Table.Cell>
                      <span className="font-mono">{row.corridorId}</span>
                    </Table.Cell>
                    <Table.Cell>{row.originJurisdiction ?? '—'}</Table.Cell>
                    <Table.Cell>{row.destinationJurisdiction ?? '—'}</Table.Cell>
                    <Table.Cell>{row.supportedAssets?.join(', ') ?? '—'}</Table.Cell>
                    <Table.Cell>{row.supportedCurrencies?.join(', ') ?? '—'}</Table.Cell>
                    <Table.Cell>
                      <StatusBadge status={row.activationStatus}>{row.activationStatus}</StatusBadge>
                      {row.activationStatus === 'planned' ? (
                        <span className="block text-xs text-fg-muted">planned — not live</span>
                      ) : null}
                    </Table.Cell>
                    <Table.Cell>
                      <Button variant="secondary" size="sm" onPress={() => openDetail(row.corridorId)}>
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
            <Card.Title>Corridor {selectedId}</Card.Title>
          </Card.Header>
          <Card.Content className="flex flex-col gap-4">
            {detailState ? <DataStateView state={detailState} /> : null}
            {detail ? (
              <>
                <dl className="grid gap-3 text-sm md:grid-cols-3">
                  <div>
                    <dt className="text-fg-muted">Origin → destination</dt>
                    <dd>
                      {detail.originJurisdiction ?? '—'} → {detail.destinationJurisdiction ?? '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-fg-muted">Participating institutions</dt>
                    <dd>{detail.participatingInstitutions?.join(', ') ?? '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-fg-muted">Source rails</dt>
                    <dd>{detail.sourceRails?.join(', ') ?? '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-fg-muted">Destination rails</dt>
                    <dd>{detail.destinationRails?.join(', ') ?? '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-fg-muted">Settlement methods</dt>
                    <dd>{detail.settlementMethods?.join(', ') ?? '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-fg-muted">FX requirements</dt>
                    <dd>{detail.fxRequirements ?? '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-fg-muted">Liquidity providers</dt>
                    <dd>{detail.liquidityProviders?.join(', ') ?? '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-fg-muted">Compliance requirements</dt>
                    <dd>{detail.complianceRequirements?.join(', ') ?? '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-fg-muted">Travel Rule requirements</dt>
                    <dd>{detail.travelRuleRequirements ?? '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-fg-muted">Operating hours</dt>
                    <dd>{detail.operatingHours ?? '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-fg-muted">Finality window</dt>
                    <dd>{detail.finalityWindow ?? '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-fg-muted">Linked settlements</dt>
                    <dd>{detail.linkedSettlementsCount ?? 'unavailable'}</dd>
                  </div>
                </dl>
                {rails.length > 0 ? (
                  <div>
                    <h3 className="mb-2 text-sm font-semibold">Rails serving this corridor</h3>
                    <Table aria-label="Rails serving this corridor">
                      <Table.Content>
                        <Table.Header>
                          <Table.Column isRowHeader>Rail</Table.Column>
                          <Table.Column>Activation status</Table.Column>
                          <Table.Column>Health</Table.Column>
                          <Table.Column>Corridors served</Table.Column>
                        </Table.Header>
                        <Table.Body>
                          {rails.map((row) => (
                            <Table.Row key={row.rail}>
                              <Table.Cell>
                                <span className="font-mono">{row.rail}</span>
                              </Table.Cell>
                              <Table.Cell>{row.activationStatus ?? '—'}</Table.Cell>
                              <Table.Cell>{row.health ?? '—'}</Table.Cell>
                              <Table.Cell>{row.corridorsServed?.join(', ') ?? '—'}</Table.Cell>
                            </Table.Row>
                          ))}
                        </Table.Body>
                      </Table.Content>
                    </Table>
                  </div>
                ) : (
                  <p className="text-sm text-fg-muted">No rail-to-corridor mapping returned.</p>
                )}
              </>
            ) : null}
          </Card.Content>
        </Card>
      ) : null}
    </>
  )
}
