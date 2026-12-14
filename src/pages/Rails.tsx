import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Alert, Button, Input, Table } from '@heroui/react'
import { ListBox, Select } from '../components/ui/Select'
import {
  DataStateView,
  FilterBar,
  FilterField,
  MetricCard,
  MetricsRow,
  PageHeader,
  SkeletonTable,
  StatusBadge,
  stateForError,
  type DataState,
} from '../components/ui'
import RefreshBar from '../components/RefreshBar'
import { fetchRails, type GoLiveGate, type RailStatus } from '../api'
import { formatLagosTime } from '../lib/money'
import { CountsChart, NameCell } from './wave3'
import { plainStatus } from './wave3-helpers'

/**
 * Rails — Wave 3. Search/filter by rail, corridor, health and go-live
 * state, with counts charted. A rail that has not passed its go-live
 * checks is never shown as live. Pause/resume controls live on the
 * rail detail page (dual control).
 */
export function goLiveLabel(gate: GoLiveGate): string {
  switch (gate) {
    case 'live':
      return 'live'
    case 'not-started':
      return 'not started'
    case 'sandbox':
      return 'sandbox'
    case 'uat':
      return 'testing (UAT)'
    case 'go-live-gated':
      return 'blocked by go-live checks'
    default:
      return plainStatus(gate)
  }
}

export default function Rails() {
  const [searchParams, setSearchParams] = useSearchParams()
  const [state, setState] = useState<DataState>({ status: 'loading' })
  const [rails, setRails] = useState<RailStatus[]>([])
  const [loaded, setLoaded] = useState(false)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [fetchMs, setFetchMs] = useState<number | null>(null)
  const [loading, setLoading] = useState(true)
  const search = searchParams.get('q') ?? ''
  const healthFilter = searchParams.get('health') ?? ''
  const gateFilter = searchParams.get('gate') ?? ''

  const setParam = (key: string, value: string) => {
    const next = new URLSearchParams(searchParams)
    if (value) next.set(key, value)
    else next.delete(key)
    setSearchParams(next)
  }

  const load = useCallback(() => {
    const started = Date.now()
    setLoading(true)
    setState({ status: 'loading' })
    setLoaded(false)
    fetchRails()
      .then((result) => {
        setRails(result)
        setLoaded(true)
        setLoading(false)
        setLastUpdated(new Date())
        setFetchMs(Date.now() - started)
        if (result.length === 0) {
          setState({
            status: 'empty',
            title: 'No rails configured',
            description: 'No rails are registered yet. Register one under Network & integrations — it starts as planned, not live.',
          })
        }
      })
      .catch((error: unknown) => {
        setLoading(false)
        setState(stateForError(error))
      })
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const rows = useMemo(
    () =>
      rails.flatMap((rail) =>
        (rail.corridors ?? []).map((corridor) => ({ rail: rail.rail, corridor })),
      ),
    [rails],
  )
  const visible = useMemo(() => {
    const q = search.trim().toLowerCase()
    return rows.filter(({ rail, corridor }) => {
      if (healthFilter && corridor.health !== healthFilter) return false
      if (gateFilter && corridor.goLiveGate !== gateFilter) return false
      if (!q) return true
      return [rail, corridor.corridor, corridor.environment].join(' ').toLowerCase().includes(q)
    })
  }, [rows, search, healthFilter, gateFilter])

  const healthCounts = useMemo(() => {
    const counts: Record<string, number> = {}
    for (const { corridor } of rows) counts[corridor.health] = (counts[corridor.health] ?? 0) + 1
    return counts
  }, [rows])
  const gateCounts = useMemo(() => {
    const counts: Record<string, number> = {}
    for (const { corridor } of rows) counts[goLiveLabel(corridor.goLiveGate)] = (counts[goLiveLabel(corridor.goLiveGate)] ?? 0) + 1
    return counts
  }, [rows])

  const hasData = loaded && rails.length > 0
  const liveCount = rows.filter(({ corridor }) => corridor.goLiveGate === 'live').length

  return (
    <>
      <PageHeader
        title="Rails"
        description="Payment rails and the corridors they serve: health, environment and go-live state. Select a rail to pause or resume it."
      />
      <RefreshBar lastUpdated={lastUpdated} fetchMs={fetchMs} loading={loading} onRefresh={load} />
      <Alert className="mb-4 max-w-2xl">
        <Alert.Indicator />
        <Alert.Content>
          <Alert.Title>“Live” means go-live checks passed</Alert.Title>
          <Alert.Description>
            Sandbox and testnet rails show as sandbox or testnet — never as live.
          </Alert.Description>
        </Alert.Content>
      </Alert>

      <div className="mb-4 grid gap-4 lg:grid-cols-3">
        <MetricsRow className="lg:col-span-1">
          <MetricCard label="Rails" value={loaded ? rails.length : '—'} />
          <MetricCard label="Rail routes" value={loaded ? rows.length : '—'} />
          <MetricCard label="Live routes" value={loaded ? liveCount : '—'} />
        </MetricsRow>
        <CountsChart title="Routes by health" counts={loaded ? healthCounts : null} />
        <CountsChart title="Routes by go-live state" counts={loaded ? gateCounts : null} />
      </div>

      <FilterBar
        actions={
          <Button variant="secondary" size="sm" onPress={() => setSearchParams(new URLSearchParams())}>
            Clear all filters
          </Button>
        }
      >
        <FilterField label="Search rail or corridor">
          <Input aria-label="Search rails" value={search} onChange={(e) => setParam('q', e.target.value)} placeholder="e.g. circle, NG-US" />
        </FilterField>
        <FilterField label="Health">
          <Select aria-label="Health filter" selectedKey={healthFilter} onSelectionChange={(key) => setParam('health', key == null ? '' : String(key))}>
            <Select.Trigger><Select.Value /><Select.Indicator /></Select.Trigger>
            <Select.Popover>
              <ListBox>
                <ListBox.Item key="" id="">All health states</ListBox.Item>
                <ListBox.Item key="up" id="up">Up</ListBox.Item>
                <ListBox.Item key="down" id="down">Down</ListBox.Item>
                <ListBox.Item key="unknown" id="unknown">Unknown</ListBox.Item>
              </ListBox>
            </Select.Popover>
          </Select>
        </FilterField>
        <FilterField label="Go-live state">
          <Select aria-label="Go-live filter" selectedKey={gateFilter} onSelectionChange={(key) => setParam('gate', key == null ? '' : String(key))}>
            <Select.Trigger><Select.Value /><Select.Indicator /></Select.Trigger>
            <Select.Popover>
              <ListBox>
                <ListBox.Item key="" id="">All go-live states</ListBox.Item>
                <ListBox.Item key="live" id="live">Live</ListBox.Item>
                <ListBox.Item key="sandbox" id="sandbox">Sandbox</ListBox.Item>
                <ListBox.Item key="uat" id="uat">Testing (UAT)</ListBox.Item>
                <ListBox.Item key="go-live-gated" id="go-live-gated">Blocked by go-live checks</ListBox.Item>
                <ListBox.Item key="not-started" id="not-started">Not started</ListBox.Item>
              </ListBox>
            </Select.Popover>
          </Select>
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
          <p className="mb-2 text-sm text-fg-muted">Showing {visible.length} of {rows.length} rail routes.</p>
          <div className="overflow-hidden rounded-[var(--radius-panel)] border border-line bg-canvas-elevated">
            <Table aria-label="Rails and corridors">
              <Table.Content>
                <Table.Header>
                  <Table.Column isRowHeader>Rail</Table.Column>
                  <Table.Column>Corridor</Table.Column>
                  <Table.Column>Environment</Table.Column>
                  <Table.Column>Health</Table.Column>
                  <Table.Column>Responding?</Table.Column>
                  <Table.Column>Credential</Table.Column>
                  <Table.Column>Last checked</Table.Column>
                  <Table.Column>Go-live</Table.Column>
                </Table.Header>
                <Table.Body>
                  {visible.map(({ rail, corridor }) => {
                    const credential = corridor.credential ?? { present: false as const, missingCredentialName: 'unknown' }
                    return (
                      <Table.Row key={`${rail}:${corridor.corridor}`}>
                        <Table.Cell>
                          <Link className="text-accent underline" to={`/rails/${encodeURIComponent(rail)}`}>
                            <NameCell name={rail} />
                          </Link>
                        </Table.Cell>
                        <Table.Cell>
                          <Link className="text-accent underline" to="/corridors">{corridor.corridor}</Link>
                        </Table.Cell>
                        <Table.Cell>{plainStatus(corridor.environment)}</Table.Cell>
                        <Table.Cell>{corridor.health ? <StatusBadge status={corridor.health}>{plainStatus(corridor.health)}</StatusBadge> : '—'}</Table.Cell>
                        <Table.Cell>
                          {corridor.getStatus === 'live'
                            ? 'Yes'
                            : corridor.getStatus === 'stored-only'
                              ? 'Stored status only'
                              : corridor.getStatus === 'unreachable'
                                ? 'No — unreachable'
                                : '—'}
                        </Table.Cell>
                        <Table.Cell>
                          {credential.present ? 'Present' : `Missing: ${credential.missingCredentialName}`}
                        </Table.Cell>
                        <Table.Cell>{formatLagosTime(corridor.lastPollAt) ?? 'Never'}</Table.Cell>
                        <Table.Cell>
                          <StatusBadge status={corridor.goLiveGate === 'live' ? 'live' : corridor.goLiveGate === 'go-live-gated' ? 'blocked' : 'planned'}>
                            {goLiveLabel(corridor.goLiveGate)}
                          </StatusBadge>
                          {corridor.goLiveGate !== 'live' && corridor.gateBlockingReason ? (
                            <span className="block text-xs text-fg-muted">{corridor.gateBlockingReason}</span>
                          ) : null}
                        </Table.Cell>
                      </Table.Row>
                    )
                  })}
                </Table.Body>
              </Table.Content>
            </Table>
          </div>
          <p className="mt-4 text-sm text-fg-muted">
            To register a new rail, use{' '}
            <Link className="text-accent underline" to="/network">Network &amp; integrations</Link>.
            To pause or resume a rail, select it above.
          </p>
        </>
      ) : null}
    </>
  )
}
