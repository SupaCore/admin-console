import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Button, Input } from '@heroui/react'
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
  LedgerTable,
} from '../components/ui'
import RefreshBar from '../components/RefreshBar'
import { RoleGate } from '../auth/session-context'
import { fetchRailsPage, type GoLiveGate, type ListSummary, type RailCorridorStatus, type RailStatus } from '../api'
import { allReturned, groupCount, summaryCount } from '../lib/summaryCounts'
import { formatLagosTime } from '../lib/money'
import { CountsChart, NameCell } from './wave3'
import { plainStatus } from './wave3-helpers'
import { canonicalLabel, environmentLabelText, railLabel } from '../lib/labels'

/**
 * Rails — Wave 3. Search/filter by rail, corridor, health and go-live
 * state, with counts charted. A rail that has not passed its go-live
 * checks is never shown as live. Pause/resume controls live on the
 * rail detail page (dual control).
 */
/**
 * No word breaks in this table: cells never split a word
 * mid-token (the shared table wraps anywhere); short columns
 * stay on one line and the table scrolls sideways instead.
 * Inline styles win over the shared table's wrap-anywhere rule.
 */
const NO_WORD_BREAK = { overflowWrap: 'normal', wordBreak: 'normal' } as const
const WRAP_AT_SPACES = { overflowWrap: 'normal', wordBreak: 'normal' } as const
/** Health in plain words — never a raw up/down/unknown token alone. */
export function plainHealth(health: string | null | undefined): string {
  switch ((health ?? '').trim().toLowerCase()) {
    case 'up': case 'healthy': case 'ok': case 'live': return 'Working'
    case 'down': case 'unhealthy': return 'Down'
    case 'degraded': return 'Working slowly'
    default: return 'Health not reported'
  }
}
/** Backend blocking text in plain words so rows stay compact. */
export function plainGateReason(value: string | null | undefined): string {
  const text = (value ?? '')
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '')
    .replace(/\b[a-z]+(?:_[a-z]+)+\b/g, (t) => t.replace(/_/g, ' '))
    .replace(/\s+/g, ' ').trim()
  if (!text || /^(undefined|null)$/i.test(text)) return ''
  return text.charAt(0).toUpperCase() + text.slice(1)
}

export function goLiveLabel(gate: GoLiveGate): string {
  switch (gate) {
    case 'live':
      return 'Live'
    case 'not-started':
      return 'Not started'
    case 'sandbox':
      return 'Sandbox'
    case 'uat':
      return 'Testing (UAT)'
    case 'go-live-gated':
      return 'Blocked by go-live checks'
    default:
      return plainStatus(gate)
  }
}

export default function Rails() {
  const [searchParams, setSearchParams] = useSearchParams()
  const [state, setState] = useState<DataState>({ status: 'loading' })
  const [rails, setRails] = useState<RailStatus[]>([])
  const [listSummary, setListSummary] = useState<ListSummary | undefined>(undefined)
  const [pageTotalItems, setPageTotalItems] = useState<number | undefined>(undefined)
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
    fetchRailsPage()
      .then((result) => {
        setRails(result.items)
        setListSummary(result.meta?.summary)
        setPageTotalItems(result.page?.totalItems)
        setLoaded(true)
        setLoading(false)
        setLastUpdated(new Date())
        setFetchMs(Date.now() - started)
        if (result.items.length === 0) {
          setState({
            status: 'empty',
            title: 'No rails configured',
            description: 'Register one under Network & integrations.',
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

  // The backend can return the same rail twice (e.g. two xrpl rows,
  // differing only in case) — merge by normalised rail name and
  // dedupe corridors so counts and rows can never double-count.
  const dedupedRails = useMemo<RailStatus[]>(() => {
    const byName = new Map<string, RailStatus>()
    for (const rail of rails) {
      const key = rail.rail.trim().toLowerCase()
      const existing = byName.get(key)
      if (!existing) {
        byName.set(key, { ...rail, corridors: [...(rail.corridors ?? [])] })
        continue
      }
      const seen = new Set((existing.corridors ?? []).map((c) => `${c.corridor}|${c.environment ?? ''}`.toLowerCase()))
      for (const corridor of rail.corridors ?? []) {
        const corridorKey = `${corridor.corridor}|${corridor.environment ?? ''}`.toLowerCase()
        if (!seen.has(corridorKey)) {
          seen.add(corridorKey)
          existing.corridors = [...(existing.corridors ?? []), corridor]
        }
      }
    }
    return [...byName.values()]
  }, [rails])
  const rows = useMemo<Array<{ rail: string; corridor: RailCorridorStatus | null }>>(
    () =>
      dedupedRails.flatMap((rail) =>
        (rail.corridors ?? []).length > 0
          ? (rail.corridors ?? []).map((corridor) => ({ rail: rail.rail, corridor }))
          : [{ rail: rail.rail, corridor: null as RailCorridorStatus | null }],
      ),
    [dedupedRails],
  )
  const routeRows = useMemo(() => rows.filter((r) => r.corridor !== null), [rows])
  const visible = useMemo(() => {
    const q = search.trim().toLowerCase()
    return rows.filter(({ rail, corridor }) => {
      if (!corridor) return !healthFilter && !gateFilter && (!search.trim() || rail.toLowerCase().includes(search.trim().toLowerCase()))
      if (healthFilter && corridor.health !== healthFilter) return false
      if (gateFilter && corridor.goLiveGate !== gateFilter) return false
      if (!q) return true
      return [rail, corridor.corridor, corridor.environment].join(' ').toLowerCase().includes(q)
    })
  }, [rows, search, healthFilter, gateFilter])

  const healthCounts = useMemo(() => {
    const counts: Record<string, number> = {}
    for (const { corridor } of routeRows) if (corridor) counts[plainHealth(corridor.health)] = (counts[plainHealth(corridor.health)] ?? 0) + 1
    return counts
  }, [rows])
  const gateCounts = useMemo(() => {
    const counts: Record<string, number> = {}
    for (const { corridor } of routeRows) if (corridor) counts[goLiveLabel(corridor.goLiveGate)] = (counts[goLiveLabel(corridor.goLiveGate)] ?? 0) + 1
    return counts
  }, [rows])

  const hasData = loaded && dedupedRails.length > 0
  const liveCount = routeRows.filter(({ corridor }) => corridor?.goLiveGate === 'live').length
  // Route counts are derived from the corridors nested in the
  // returned rails; they are full-set only when the summary total
  // says every rail was returned.
  const summaryTotal = summaryCount(listSummary, 'total')
  // Without a summary total, never assume the capped (100-row) fetch
  // returned everything: trust page.totalItems, else length < 100.
  const allRailsReturned = allReturned({
    summaryTotal,
    pageTotalItems,
    returned: rails.length,
    pageSize: 100,
  })
  const liveRails = groupCount(listSummary?.byGate, 'live')

  return (
    <>
      <PageHeader
        title="Rails"
        actions={
          <RoleGate action="mutate" label="Register rail">
            <Link className="text-accent underline" to="/network">
              Register rail
            </Link>
          </RoleGate>
        }
      />
      <RefreshBar lastUpdated={lastUpdated} fetchMs={fetchMs} loading={loading} onRefresh={load} />

      <div className="mb-4 grid gap-4 grid-12 lg:grid-12-3">
        {/* 2x2 inside the third-width column: 4-across here squeezed each
            card until labels truncated ("Live rou…", "Down r…"). */}
        <MetricsRow className="lg:col-span-4">
          <MetricCard
            label="Rails"
            value={loaded ? (allRailsReturned ? dedupedRails.length : (summaryCount(listSummary, 'total') ?? dedupedRails.length)) : '—'}
            hint={allRailsReturned || summaryCount(listSummary, 'total') !== undefined ? 'All rails' : 'Returned page only'}
          />
          <MetricCard label="Routes" value={loaded ? routeRows.length : '—'} hint={allRailsReturned ? 'All rails' : 'Returned rails only'} />
          <MetricCard
            label="Live routes"
            value={loaded ? liveCount : '—'}
            hint={
              liveRails !== undefined
                ? `${liveRails} live rail${liveRails === 1 ? '' : 's'} (all rails)`
                : allRailsReturned
                  ? undefined
                  : 'Returned rails only'
            }
          />
          <MetricCard label="Down routes" value={loaded ? routeRows.filter(({ corridor }) => corridor?.health === 'down').length : '—'} hint={allRailsReturned ? 'All rails' : 'Returned rails only'} />
        </MetricsRow>
        {loaded && routeRows.length > 0 ? <CountsChart title="Routes by health" counts={healthCounts} labelOf={(k) => k} /> : <section className="rounded-[var(--radius-panel)] border border-line bg-canvas-elevated p-4"><h2 className="text-base font-semibold">Routes by health</h2><p className="mt-1 text-sm text-fg-muted">{loaded ? 'No routes to chart.' : 'Loading…'}</p></section>}
        {loaded && routeRows.length > 0 ? <CountsChart title="Routes by go-live state" counts={gateCounts} labelOf={(k) => k} /> : <section className="rounded-[var(--radius-panel)] border border-line bg-canvas-elevated p-4"><h2 className="text-base font-semibold">Routes by go-live state</h2><p className="mt-1 text-sm text-fg-muted">{loaded ? 'No routes to chart.' : 'Loading…'}</p></section>}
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
                <ListBox.Item key="" id="" textValue="All health states">All health states</ListBox.Item>
                <ListBox.Item key="up" id="up" textValue="Working">Working</ListBox.Item>
                <ListBox.Item key="down" id="down" textValue="Down">Down</ListBox.Item>
                <ListBox.Item key="unknown" id="unknown" textValue="Health not reported">Health not reported</ListBox.Item>
              </ListBox>
            </Select.Popover>
          </Select>
        </FilterField>
        <FilterField label="Go-live state">
          <Select aria-label="Go-live filter" selectedKey={gateFilter} onSelectionChange={(key) => setParam('gate', key == null ? '' : String(key))}>
            <Select.Trigger><Select.Value /><Select.Indicator /></Select.Trigger>
            <Select.Popover>
              <ListBox>
                <ListBox.Item key="" id="" textValue="All go-live states">All go-live states</ListBox.Item>
                <ListBox.Item key="live" id="live" textValue="Live">Live</ListBox.Item>
                <ListBox.Item key="sandbox" id="sandbox" textValue="Sandbox">Sandbox</ListBox.Item>
                <ListBox.Item key="uat" id="uat" textValue="Testing (UAT)">Testing (UAT)</ListBox.Item>
                <ListBox.Item key="go-live-gated" id="go-live-gated" textValue="Blocked by go-live checks">Blocked by go-live checks</ListBox.Item>
                <ListBox.Item key="not-started" id="not-started" textValue="Not started">Not started</ListBox.Item>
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
          <p className="mb-2 text-sm text-fg-muted">Showing {visible.length} of {rows.length} rows · {dedupedRails.length} rail{dedupedRails.length === 1 ? '' : 's'} · {routeRows.length} routes</p>
          <div >
            <LedgerTable label="Rails and corridors" className="[&_td]:py-2 [&_th]:py-2">
                <thead>
<tr>
                  <th scope="col" style={NO_WORD_BREAK}>Rail</th>
                  <th scope="col" style={NO_WORD_BREAK}>Corridor</th>
                  <th scope="col" style={NO_WORD_BREAK}>Environment</th>
                  <th scope="col" style={NO_WORD_BREAK}>Health</th>
                  <th scope="col" style={NO_WORD_BREAK}>Responding?</th>
                  <th scope="col" style={NO_WORD_BREAK}>Credential</th>
                  <th scope="col" style={NO_WORD_BREAK}>Last checked</th>
                  <th scope="col" style={NO_WORD_BREAK}>Go-live</th>
                </tr>
</thead>
                <tbody>
                  {visible.length === 0 ? (
                    <tr><td colSpan={8} className="py-6 text-center text-sm text-fg-muted">
                      No rails match your filters.{' '}
                      <button type="button" className="font-semibold text-accent underline" onClick={() => setSearchParams(new URLSearchParams())}>Clear all filters</button>
                    </td></tr>
                  ) : null}
                  {visible.map(({ rail, corridor }) => {
                    if (!corridor) {
                      return (
                        <tr key={`${rail}:none`}>
                          <td style={NO_WORD_BREAK}><Link className="text-accent underline" to={`/rails/${encodeURIComponent(rail)}`}><NameCell name={railLabel(rail)} /></Link></td>
                          <td colSpan={6} style={WRAP_AT_SPACES}><span className="text-fg-muted">No corridors configured</span></td>
                          <td style={NO_WORD_BREAK}><Link className="text-accent underline" to={`/rails/${encodeURIComponent(rail)}`}>Inspect / activate</Link></td>
                        </tr>
                      )
                    }
                    const credential = corridor.credential ?? { present: false as const, missingCredentialName: 'unknown' }
                    return (
                      <tr key={`${rail}:${corridor.corridor}`}>
                        <td style={NO_WORD_BREAK}>
                          <Link className="text-accent underline" to={`/rails/${encodeURIComponent(rail)}`}>
                            <NameCell name={railLabel(rail)} />
                          </Link>
                        </td>
                        <td style={NO_WORD_BREAK}>
                          <Link className="text-accent underline" to={`/corridors?q=${encodeURIComponent(corridor.corridor)}`}>{corridor.corridor.trim().toUpperCase()}</Link>
                        </td>
                        <td style={NO_WORD_BREAK}>{environmentLabelText(corridor.environment)}</td>
                        <td style={NO_WORD_BREAK}>{corridor.health ? <StatusBadge status={corridor.health}>{plainHealth(corridor.health)}</StatusBadge> : '—'}</td>
                        <td style={NO_WORD_BREAK}>
                          {corridor.getStatus === 'live'
                            ? 'Yes'
                            : corridor.getStatus === 'stored-only'
                              ? 'Last known only'
                              : corridor.getStatus === 'unreachable'
                                ? 'No'
                                : '—'}
                        </td>
                        <td style={NO_WORD_BREAK}>
                          {credential.present ? 'Present' : `Missing: ${canonicalLabel(credential.missingCredentialName.toLowerCase(), 'Credential not named')}`}
                        </td>
                        <td style={NO_WORD_BREAK}>{formatLagosTime(corridor.lastPollAt) ?? 'Never'}</td>
                        <td style={WRAP_AT_SPACES}>
                          <StatusBadge status={corridor.goLiveGate === 'live' ? 'live' : corridor.goLiveGate === 'go-live-gated' ? 'blocked' : 'planned'}>
                            {goLiveLabel(corridor.goLiveGate)}
                          </StatusBadge>
                          {corridor.goLiveGate !== 'live' && corridor.gateBlockingReason ? (
                            <span className="block max-w-56 whitespace-normal text-xs leading-snug text-fg-muted">{plainGateReason(corridor.gateBlockingReason)}</span>
                          ) : null}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
            </LedgerTable>
          </div>
        </>
      ) : null}
    </>
  )
}
