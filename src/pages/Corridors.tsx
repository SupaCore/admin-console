import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Button, Input } from '@heroui/react'
import { ListBox, Select } from '../components/ui/Select'
import {
  DataStateView,
  FilterBar,
  FilterField,
  MetricCard,
  MetricsRow,
  PageHeader,
  PaginationControls,
  Skeleton,
  SkeletonTable,
  StatusBadge,
  stateForError,
  type DataState,
  Drawer,
  LedgerTable,
  Modal,
  Money,
} from '../components/ui'
import RefreshBar from '../components/RefreshBar'
import { RoleGate } from '../auth/session-context'
import {
  createCorridor,
  csvList,
  fetchCorridorDetail,
  fetchCorridorRails,
  fetchCorridors,
  fetchInstitutions,
  fetchOverview,
  fetchRails,
  fileCorridorLifecycle,
  newIdempotencyKey,
  updateCorridor,
  requestCorridorPause,
  requestCorridorResume,
  type Corridor,
  type CorridorDetail,
  type CorridorRailMapping,
  type InstitutionSummary,
  type ListSummary,
  type PageInfo,
} from '../api'
import { ApprovalReceipt, CountsChart, FormField, NameCell, ReasonAction } from './wave3'
import { corridorName, plainStatus, statusFilterOptions } from './wave3-helpers'
import { groupCount } from '../lib/summaryCounts'
import { activationLabelText, railLabel } from '../lib/labels'

/**
 * Corridors — Wave 3 admin.
 * List/search/filter by name and route, create (dual control, starts
 * planned), edit (notes apply at once; material fields dual control
 * via PATCH /admin/corridors/{id}), activate/suspend (dual control),
 * pause/resume new settlements (dual control).
 */
const STATUS_OPTIONS = ['', 'planned', 'not-activated', 'active', 'suspended', 'deprecated']

type SettledValue = { corridor: string; currency: string; amountMinor: number }

const clean = (value?: string | null): string | undefined => value?.trim() || undefined
const unique = (values: Array<string | undefined>): string[] =>
  [...new Set(values.map(clean).filter((v): v is string => Boolean(v)))]

/** Currency names the wire may send instead of the ISO code. */
const CURRENCY_CODE_BY_NAME: Record<string, string> = {
  'us dollar': 'USD', 'united states dollar': 'USD', 'american dollar': 'USD',
  'nigerian naira': 'NGN', naira: 'NGN', euro: 'EUR',
  'british pound': 'GBP', 'pound sterling': 'GBP',
  'ghanaian cedi': 'GHS', 'kenyan shilling': 'KES', 'south african rand': 'ZAR',
  'uae dirham': 'AED', 'united arab emirates dirham': 'AED',
  'canadian dollar': 'CAD', 'australian dollar': 'AUD', 'japanese yen': 'JPY',
  'swiss franc': 'CHF', 'chinese yuan': 'CNY', 'indian rupee': 'INR',
}
/** Destination jurisdiction -> its currency, for a settled-value row
 * whose currency the overview left as a placeholder (XXX / blank):
 * the corridor code itself names the destination currency
 * (NGN-USD -> USD, NG-US -> USD). */
const CURRENCY_BY_JURISDICTION: Record<string, string> = {
  NG: 'NGN', US: 'USD', GB: 'GBP', GH: 'GHS', KE: 'KES', ZA: 'ZAR',
  AE: 'AED', EU: 'EUR', CA: 'CAD', AU: 'AUD', JP: 'JPY', CH: 'CHF',
  CN: 'CNY', IN: 'INR',
}

/** ISO code for a currency sent as a code or a name; null for a
 * placeholder (XXX / unknown / blank) — never "Unknown currency"
 * when the code or name was actually sent. */
export function currencyCodeOf(value?: string | null): string | null {
  const text = clean(value)
  if (!text) return null
  const byName = CURRENCY_CODE_BY_NAME[text.toLowerCase()]
  if (byName) return byName
  const code = text.toUpperCase()
  return /^[A-Z]{3}$/.test(code) && code !== 'XXX' ? code : null
}

/** Configured registry status, under whichever name the wire used. */
export function corridorStatus(row: Corridor): string {
  return clean(row.activationStatus) ?? clean(row.status) ?? 'unknown'
}

/**
 * Route endpoints for display. Jurisdictions win when present; a
 * registry row like NGN-USD carries none, so fall back to its
 * from/to currencies, its base/quote pair, the corridor code itself
 * (NGN-USD -> NGN -> USD), then its supported currencies. The route
 * cell must never render a bare arrow.
 */
export function corridorRoute(row: Corridor): [string, string] | null {
  const pairs: Array<[string | undefined, string | undefined]> = [
    [row.originJurisdiction, row.destinationJurisdiction],
    [row.fromCurrency, row.toCurrency],
    [row.sourceCurrency, row.destinationCurrency],
    [row.baseAsset, row.quoteAsset],
  ]
  for (const [from, to] of pairs) {
    if (clean(from) && clean(to)) return [clean(from)!, clean(to)!]
  }
  const codeParts = row.corridorId.split(/[-_/→>]+/).map((part) => part.trim()).filter(Boolean)
  if (codeParts.length === 2 && codeParts.every((part) => /^[A-Za-z]{2,5}$/.test(part))) {
    return [codeParts[0].toUpperCase(), codeParts[1].toUpperCase()]
  }
  const currencies = unique(row.supportedCurrencies ?? [])
  if (currencies.length >= 2) return [currencies[0], currencies[1]]
  return null
}

export function corridorCurrencies(row: Corridor): string[] {
  const listed = unique(
    (row.supportedCurrencies ?? []).map((c) => currencyCodeOf(c) ?? undefined),
  )
  if (listed.length > 0) return listed
  const route = corridorRoute(row)
  return route
    ? unique(route.map((part) => currencyCodeOf(part) ?? undefined))
    : []
}

/**
 * Currency for one settled-value row: its own code/name first; when
 * the overview sent only a placeholder, the corridor's destination
 * currency from its route/code (NGN-USD -> USD); a single supported
 * currency last. Null only when none of those names one.
 */
export function settledCurrency(row: Corridor, value: SettledValue): string | null {
  const own = currencyCodeOf(value.currency)
  if (own) return own
  const route = corridorRoute(row)
  const destination = route?.[1]?.trim().toUpperCase()
  if (destination) {
    const fromRoute = currencyCodeOf(destination) ?? CURRENCY_BY_JURISDICTION[destination]
    if (fromRoute) return fromRoute
  }
  const currencies = corridorCurrencies(row)
  return currencies.length === 1 ? currencies[0] : null
}

/**
 * Assets on the corridor: the supported list plus the settlement /
 * base / quote asset fields, excluding plain currencies already
 * shown in the Currencies column.
 */
const CURRENCY_NAMES: Record<string, string> = {
  NGN: 'Nigerian naira', USD: 'US dollar', EUR: 'Euro', GBP: 'British pound',
  GHS: 'Ghanaian cedi', KES: 'Kenyan shilling', ZAR: 'South African rand',
  AED: 'UAE dirham', CAD: 'Canadian dollar', AUD: 'Australian dollar',
  JPY: 'Japanese yen', CHF: 'Swiss franc', CNY: 'Chinese yuan', INR: 'Indian rupee',
  TESTUSD: 'Test US dollar', TESTNGN: 'Test Nigerian naira', TESTEUR: 'Test euro',
  TESTZERO: 'Test zero-decimal asset', USDC: 'USD Coin', USDT: 'Tether USD',
}
/** Full currency name + code ("Nigerian naira (NGN)"); never "Unknown"
 * for a code/name that was actually sent. Backend labels win. */
export function currencyDisplayLabel(value?: string | null, backendLabel?: string | null): string {
  const label = clean(backendLabel)
  if (label && !/unknown/i.test(label)) return label
  const code = currencyCodeOf(value) ?? clean(value)?.toUpperCase()
  if (!code || code === 'XXX') return 'Currency not reported'
  const name = CURRENCY_NAMES[code]
  if (name) return `${name} (${code})`
  try {
    const intl = new Intl.DisplayNames(['en'], { type: 'currency' }).of(code)
    if (intl && intl !== code) return `${intl} (${code})`
  } catch { /* test/asset code — code alone below */ }
  return code
}
/** Currencies with full names, using backend labels aligned by index. */
export function corridorCurrencyLabels(row: Corridor): string[] {
  const codes = corridorCurrencies(row)
  const labels = row.supportedCurrencyLabels ?? []
  const byCode = new Map<string, string>()
  ;(row.supportedCurrencies ?? []).forEach((raw, i) => {
    const code = currencyCodeOf(raw)
    if (code && labels[i]) byCode.set(code, labels[i])
  })
  return codes.map((code) => currencyDisplayLabel(code, byCode.get(code)))
}
/** Plain words for a method/requirement token list. */
export function plainListText(value?: string | string[] | null): string {
  const items = (Array.isArray(value) ? value : value ? [value] : [])
    .map((item) => item.trim()).filter(Boolean)
    .map((item) => /^[A-Za-z0-9]+(?:[-_][A-Za-z0-9]+)+$/.test(item) || /^[A-Z0-9_]+$/.test(item)
      ? item.toLowerCase().replace(/[-_]+/g, ' ').replace(/^\w/, (c) => c.toUpperCase())
      : item)
  return items.length ? items.join(', ') : '—'
}

export function corridorAssets(row: Corridor): string[] {
  const currencies = new Set(corridorCurrencies(row).map((c) => c.toUpperCase()))
  return unique([
    ...(row.supportedAssets ?? []),
    ...(row.assets ?? []),
    row.settlementAsset,
    row.baseAsset,
    row.quoteAsset,
  ]).filter((asset) => !currencies.has(asset.toUpperCase()))
}

export function corridorRails(row: Corridor, joined: Map<string, string[]>): string[] {
  return unique([
    ...(row.sourceRails ?? []),
    ...(row.destinationRails ?? []),
    ...(row.rails ?? []),
    ...(joined.get(row.corridorId) ?? []),
  ])
}

function corridorDisplayName(row: Corridor): string {
  const route = corridorRoute(row)
  if (!route) return corridorName(row)
  const routeText = `${route[0]} → ${route[1]}`
  const currencies = corridorCurrencies(row)
  const sameAsRoute =
    currencies.length === 2 &&
    currencies[0].toUpperCase() === route[0].toUpperCase() &&
    currencies[1].toUpperCase() === route[1].toUpperCase()
  return currencies.length > 0 && !sameAsRoute ? `${routeText} · ${currencies.join(' / ')}` : routeText
}

export const isUuidLike = (value?: string | null): boolean =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test((value ?? '').trim())
export const shortRefText = (value: string): string =>
  value.trim().length > 12 ? `${value.trim().slice(0, 8)}…` : value.trim()

/** Normalised status key: synonyms share one key (planned = not-activated, live = active). */
export function corridorStatusKey(status?: string | null): string {
  const key = (status ?? '').trim().toLowerCase().replace(/[\s_]+/g, '-')
  if (key === 'not-activated' || key === 'under-development') return 'planned'
  if (key === 'live') return 'active'
  return key || 'unknown'
}

/**
 * Where the wire disagrees with itself about one corridor: the
 * activation status and the registry status naming different states
 * (the planned-vs-active contradiction), or a backend label that
 * does not match either. Returned as plain text for the row/detail;
 * neither value is silently preferred in the note.
 */
export function corridorStatusConflict(row: Corridor): string | null {
  const activation = clean(row.activationStatus)
  const registry = clean(row.status)
  if (activation && registry && corridorStatusKey(activation) !== corridorStatusKey(registry)) {
    return `Also reported as ${plainStatus(registry)} (registry status) — activation status above is ${plainStatus(activation)}. Both shown as returned.`
  }
  const label = clean(row.activationLabel)
  if (label && label.toLowerCase() !== plainStatus(corridorStatus(row)).toLowerCase()) {
    return `Backend label “${label}” does not match status ${plainStatus(corridorStatus(row))} — both shown as returned.`
  }
  return null
}

/**
 * Duplicate corridor rows (same code) render and count once. When
 * duplicates disagree on status, the code is reported as conflicting
 * instead of whichever row happened to come first winning silently.
 */
export function dedupeCorridors(rows: Corridor[]): {
  items: Corridor[]
  duplicateCount: number
  conflictingIds: Set<string>
} {
  const byId = new Map<string, Corridor>()
  const conflictingIds = new Set<string>()
  let duplicateCount = 0
  for (const row of rows) {
    const existing = byId.get(row.corridorId)
    if (!existing) {
      byId.set(row.corridorId, row)
      continue
    }
    duplicateCount += 1
    if (corridorStatusKey(corridorStatus(existing)) !== corridorStatusKey(corridorStatus(row))) {
      conflictingIds.add(row.corridorId)
    }
  }
  return { items: [...byId.values()], duplicateCount, conflictingIds }
}

/** Status counts with synonyms merged, so chart and cards agree. */
export function normalizeStatusCounts(
  counts: Record<string, number> | null | undefined,
): Record<string, number> | undefined {
  if (!counts || Object.keys(counts).length === 0) return undefined
  const merged: Record<string, number> = {}
  for (const [key, value] of Object.entries(counts)) {
    if (typeof value !== 'number') continue
    const normalized = corridorStatusKey(key)
    merged[normalized] = (merged[normalized] ?? 0) + value
  }
  return Object.keys(merged).length > 0 ? merged : undefined
}

/** Settled value per currency, duplicate overview rows summed. */
export function aggregateSettled(values: SettledValue[]): SettledValue[] {
  const byCurrency = new Map<string, SettledValue>()
  for (const value of values) {
    const currency = currencyCodeOf(value.currency) ?? value.currency
    const existing = byCurrency.get(currency)
    if (existing) existing.amountMinor += value.amountMinor
    else byCurrency.set(currency, { ...value, currency })
  }
  return [...byCurrency.values()]
}


export default function Corridors() {
  const [searchParams, setSearchParams] = useSearchParams()
  const [state, setState] = useState<DataState>({ status: 'loading' })
  const [items, setItems] = useState<Corridor[]>([])
  const [listSummary, setListSummary] = useState<ListSummary | undefined>(undefined)
  const [loaded, setLoaded] = useState(false)
  const [page, setPage] = useState<PageInfo>({ page: 1, pageSize: 25, totalItems: 0, totalPages: 0 })
  const [pageNumber, setPageNumber] = useState(1)
  const [pageSize, setPageSize] = useState(25)
  const [search, setSearch] = useState(searchParams.get('q') ?? '')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [detail, setDetail] = useState<CorridorDetail | null>(null)
  const [rails, setRails] = useState<CorridorRailMapping[]>([])
  const [detailState, setDetailState] = useState<DataState | null>(null)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [fetchMs, setFetchMs] = useState<number | null>(null)
  const [loading, setLoading] = useState(true)
  const [showCreate, setShowCreate] = useState(false)
  const [railsByCorridor, setRailsByCorridor] = useState<Map<string, string[]>>(new Map())
  // null = settled-value join unavailable; [] = loaded, none reported.
  const [settledValues, setSettledValues] = useState<SettledValue[] | null>(null)
  const [institutions, setInstitutions] = useState<InstitutionSummary[]>([])
  const [directorySettled, setDirectorySettled] = useState(false)
  useEffect(() => {
    let cancelled = false
    fetchInstitutions()
      .then((rows) => { if (!cancelled) setInstitutions(rows) })
      .catch(() => { if (!cancelled) setInstitutions([]) })
      .finally(() => { if (!cancelled) setDirectorySettled(true) })
    return () => { cancelled = true }
  }, [])
  const institutionOptions = useMemo(
    () =>
      institutions
        .map((row) => {
          const id = row.institutionId ?? row.id
          return id && row.name?.trim() ? { id, label: row.name.trim() } : null
        })
        .filter((row): row is { id: string; label: string } => row !== null)
        .sort((a, b) => a.label.localeCompare(b.label)),
    [institutions],
  )
  const [duplicateCorridors, setDuplicateCorridors] = useState(0)
  const [conflictingCorridorIds, setConflictingCorridorIds] = useState<Set<string>>(new Set())
  const loadSeq = useRef(0)
  const detailSeq = useRef(0)
  const institutionLabel = useCallback(
    (id: string) => {
      const found = institutionOptions.find((option) => option.id === id)
      if (found) return found.label
      if (!directorySettled) return 'Institution'
      return isUuidLike(id) ? 'Institution not reported' : id
    },
    [institutionOptions, directorySettled],
  )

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
      setPageNumber(1)
    },
    [searchParams, setSearchParams],
  )

  const load = useCallback(() => {
    const seq = ++loadSeq.current
    const started = Date.now()
    setLoading(true)
    setState({ status: 'loading' })
    setLoaded(false)
    // Rails join: the rails endpoint maps each rail to the corridors
    // it serves; settled-value join: Overview counts settlement value
    // by corridor (all time). Both decorate the registry rows and
    // never block or blank the list when unavailable.
    fetchRails()
      .then((rails) => {
        const map = new Map<string, string[]>()
        for (const rail of rails) {
          for (const served of rail.corridors ?? []) {
            if (!served.corridor) continue
            map.set(served.corridor, unique([...(map.get(served.corridor) ?? []), rail.rail]))
          }
        }
        setRailsByCorridor(map)
      })
      .catch(() => setRailsByCorridor(new Map()))
    fetchOverview()
      .then((overview) => setSettledValues(overview.valueByCorridor ?? null))
      .catch(() => setSettledValues(null))
    fetchCorridors(filters, { page: pageNumber, pageSize })
      .then((result) => {
        if (seq !== loadSeq.current) return
        const deduped = dedupeCorridors(result.items)
        setItems(deduped.items)
        setDuplicateCorridors(deduped.duplicateCount)
        setConflictingCorridorIds(deduped.conflictingIds)
        setPage(result.page)
        setListSummary(result.meta?.summary)
        setLoaded(true)
        setLoading(false)
        setLastUpdated(new Date())
        setFetchMs(Date.now() - started)
        if (result.items.length === 0) {
          setState({
            status: 'empty',
            title: 'No corridors match',
            description: 'No corridors match these filters. Clear a filter, or create a corridor below.',
          })
        }
      })
      .catch((error: unknown) => {
        if (seq !== loadSeq.current) return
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
      [corridorDisplayName(row), row.corridorId, row.originJurisdiction, row.destinationJurisdiction,
        ...corridorCurrencies(row), ...corridorAssets(row),
        ...corridorRails(row, railsByCorridor)]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(q),
    )
  }, [items, search, railsByCorridor])

  // meta.summary.byStatus counts every corridor in the registry
  // (not just this page, and not narrowed by the list filters);
  // fall back to counting this page when no summary was sent.
  const summaryByStatus = useMemo(
    () => normalizeStatusCounts(listSummary?.byStatus),
    [listSummary],
  )
  const statusCounts = useMemo(() => {
    if (summaryByStatus) return summaryByStatus
    const counts: Record<string, number> = {}
    for (const row of items) {
      const key = corridorStatusKey(corridorStatus(row))
      counts[key] = (counts[key] ?? 0) + 1
    }
    return counts
  }, [items, summaryByStatus])
  const summaryActive = groupCount(summaryByStatus, 'active')

  const openDetail = (id: string) => {
    const seq = ++detailSeq.current
    setSelectedId(id)
    setDetail(null)
    setRails([])
    setDetailState({ status: 'loading' })
    Promise.all([
      fetchCorridorDetail(id),
      fetchCorridorRails(id).catch(() => [] as CorridorRailMapping[]),
    ])
      .then(([detailResult, railsResult]) => {
        if (seq !== detailSeq.current) return
        setDetail(detailResult)
        setRails(railsResult)
        setDetailState(null)
      })
      .catch((error: unknown) => {
        if (seq !== detailSeq.current) return
        setDetailState(stateForError(error))
      })
  }

  const hasData = loaded && items.length > 0
  const activeOnPage = items.filter((r) => corridorStatusKey(corridorStatus(r)) === 'active').length
  const settledFor = (row: Corridor): SettledValue[] | null =>
    settledValues === null
      ? null
      : aggregateSettled(
          settledValues
            .filter((value) => value.corridor === row.corridorId)
            .map((value) => ({ ...value, currency: settledCurrency(row, value) ?? value.currency })),
        )

  return (
    <>
      <PageHeader
        title="Corridors"
      />
      <RefreshBar lastUpdated={lastUpdated} fetchMs={fetchMs} loading={loading} onRefresh={load} />

      {loaded && items.length > 0 ? (
        <div className="mb-4 grid min-w-0 items-start gap-4 lg:grid-cols-3 [&>*]:min-w-0">
          <MetricsRow className="items-start lg:col-span-2 lg:grid-cols-3">
            <MetricCard compact label="Corridors shown" value={visible.length} />
            <MetricCard compact label="Active corridors" value={summaryActive ?? activeOnPage} />
            <MetricCard compact label="Matching corridors" value={page.totalItems} />
          </MetricsRow>
          {Object.keys(statusCounts).length > 0 ? (
            <CountsChart title="Corridors by status" counts={statusCounts} />
          ) : null}
        </div>
      ) : null}

      {listSummary?.truncated ? (
        <p className="mb-4 text-sm font-medium text-danger-text">Counts truncated.</p>
      ) : null}

      <RoleGate action="mutate" label="Create corridor">
        <div className="mb-4">
          <Button variant="primary" size="sm" onPress={() => setShowCreate((v) => !v)}>
            {showCreate ? 'Close create form' : 'Create corridor'}
          </Button>
        </div>
        {showCreate ? (
          <Modal open title="Create corridor" eyebrow="Dual-control filing" onClose={() => setShowCreate(false)}>
            <CreateCorridorForm onFiled={load} onCancel={() => setShowCreate(false)} />
          </Modal>
        ) : null}
      </RoleGate>

      <FilterBar
        actions={
          <Button
            variant="secondary"
            size="sm"
            onPress={() => {
              setSearch('')
              setSearchParams(new URLSearchParams())
              setPageNumber(1)
            }}
          >
            Clear all filters
          </Button>
        }
      >
        <FilterField label="Search name, route or code">
          <Input
            aria-label="Search corridors"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Name, route or code"
          />
        </FilterField>
        <FilterField label="From country">
          <Input aria-label="Origin jurisdiction filter" value={filters.originJurisdiction ?? ''} onChange={(e) => setFilter('originJurisdiction', e.target.value)} placeholder="Any country code" />
        </FilterField>
        <FilterField label="To country">
          <Input aria-label="Destination jurisdiction filter" value={filters.destinationJurisdiction ?? ''} onChange={(e) => setFilter('destinationJurisdiction', e.target.value)} placeholder="Any country code" />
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
                {filters.status && !STATUS_OPTIONS.includes(filters.status) ? (
                  <ListBox.Item key={filters.status} id={filters.status}>{plainStatus(filters.status)}</ListBox.Item>
                ) : null}
                {statusFilterOptions(STATUS_OPTIONS).map(({ value: s, label }) => (
                  <ListBox.Item key={s} id={s}>
                    {label}
                  </ListBox.Item>
                ))}
              </ListBox>
            </Select.Popover>
          </Select>
        </FilterField>
        <FilterField label="Rail">
          <Input aria-label="Rail filter" value={filters.railId ?? ''} onChange={(e) => setFilter('railId', e.target.value)} placeholder="Any rail — e.g. circle" />
        </FilterField>
        <FilterField label="Institution">
          {!directorySettled ? (
            <div role="status" aria-label="Institution filter" className="flex min-h-10 items-center">
              <Skeleton className="h-4 w-40" />
            </div>
          ) : (
            <Select
              aria-label="Institution filter"
              selectedKey={filters.institutionId ?? ''}
              onSelectionChange={(key) => setFilter('institutionId', key == null ? '' : String(key))}
            >
              <Select.Trigger>
                <Select.Value>
                  {filters.institutionId ? institutionLabel(filters.institutionId) : 'All institutions'}
                </Select.Value>
                <Select.Indicator />
              </Select.Trigger>
              <Select.Popover>
                <ListBox>
                  <ListBox.Item key="" id="">All institutions</ListBox.Item>
                  {filters.institutionId && !institutionOptions.some((o) => o.id === filters.institutionId) ? (
                    <ListBox.Item key={filters.institutionId} id={filters.institutionId}>{institutionLabel(filters.institutionId)}</ListBox.Item>
                  ) : null}
                  {institutionOptions.map((option) => (
                    <ListBox.Item key={option.id} id={option.id}>{option.label}</ListBox.Item>
                  ))}
                </ListBox>
              </Select.Popover>
            </Select>
          )}
        </FilterField>
      </FilterBar>

      {state.status === 'error' || state.status === 'forbidden' || state.status === 'not-found' ||
      state.status === 'unavailable' || state.status === 'not-configured' ? (
        <DataStateView state={state} onRetry={load} />
      ) : !loaded && state.status === 'loading' ? (
        <SkeletonTable cols={7} />
      ) : !hasData ? (
        <DataStateView state={state} onRetry={load} />
      ) : null}

      {hasData && visible.length === 0 ? (
        <div className="mb-4 flex flex-col items-start gap-3" role="status">
          <p className="text-sm text-fg">No corridors on this page match “{search.trim()}”.</p>
          <p className="text-sm text-fg-muted">Search covers the corridors on this page only.</p>
          <Button variant="primary" size="sm" onPress={() => setSearch('')}>Clear search</Button>
        </div>
      ) : null}
      {hasData && visible.length > 0 ? (
        <>
          {duplicateCorridors > 0 || conflictingCorridorIds.size > 0 ? (
            <p className="mb-2 text-sm text-fg-muted">
              {duplicateCorridors > 0 ? `${duplicateCorridors} duplicate row(s) hidden. ` : ''}
              {conflictingCorridorIds.size > 0
                ? `Status conflict: ${[...conflictingCorridorIds].join(', ')}.`
                : ''}
            </p>
          ) : null}
          <div >
            <LedgerTable label="Corridors">
                <thead>
<tr>
                  <th scope="col">Corridor</th>
                  <th scope="col">Route</th>
                  <th scope="col">Currencies</th>
                  <th scope="col">Assets</th>
                  <th scope="col">Rails</th>
                  <th scope="col">Status</th>
                  <th scope="col">Settled value</th>
                  <th scope="col">Detail</th>
                </tr>
</thead>
                <tbody>
                  {visible.map((row) => {
                    const route = corridorRoute(row)
                    const settled = settledFor(row)
                    return (
                    <tr key={row.corridorId}>
                      <td>
                        <NameCell name={corridorDisplayName(row)} code={row.corridorId} />
                      </td>
                      <td>{route ? `${route[0]} → ${route[1]}` : '—'}</td>
                      <td>{corridorCurrencyLabels(row).length ? corridorCurrencyLabels(row).join(', ') : '—'}</td>
                      <td>{corridorAssets(row).length ? corridorAssets(row).map((a) => a.toUpperCase()).join(', ') : '—'}</td>
                      <td>{corridorRails(row, railsByCorridor).length ? corridorRails(row, railsByCorridor).map(railLabel).join(', ') : '—'}</td>
                      <td>
                        <StatusBadge status={corridorStatusKey(corridorStatus(row))}>{activationLabelText(row.activationLabel, corridorStatus(row))}</StatusBadge>
                        {corridorStatusConflict(row) ? (
                          <span className="block text-xs text-fg-muted">{corridorStatusConflict(row)}</span>
                        ) : null}
                        {conflictingCorridorIds.has(row.corridorId) ? (
                          <span className="block text-xs text-fg-muted">Duplicate rows for this corridor reported different statuses.</span>
                        ) : null}
                      </td>
                      <td>
                        {settled === null ? (
                          '—'
                        ) : settled.length === 0 ? (
                          <span className="text-fg-muted">No settled value reported</span>
                        ) : (
                          settled.map((value) => (
                            <span key={`${value.corridor}-${value.currency}`} className="block">
                              {currencyCodeOf(value.currency) ? (
                                <Money amountMinor={value.amountMinor} currency={value.currency} />
                              ) : (
                                <span className="text-fg-muted">{value.amountMinor.toLocaleString()} minor units (currency not reported)</span>
                              )}
                            </span>
                          ))
                        )}
                      </td>
                      <td>
                        <Button variant="secondary" size="sm" onPress={() => openDetail(row.corridorId)}>
                          View detail
                        </Button>
                      </td>
                    </tr>
                    )
                  })}
                </tbody>
            </LedgerTable>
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
        <Drawer
          open
          title={detail ? corridorDisplayName(detail) : isUuidLike(selectedId) ? `Corridor (ref ${shortRefText(selectedId)})` : selectedId}
          eyebrow="Corridor detail"
          onClose={() => setSelectedId(null)}
        >
<div className="flex flex-col gap-4">
            {detailState ? <DataStateView state={detailState} onRetry={() => openDetail(selectedId)} /> : null}
            {detail ? (
              <>
                {(() => {
                  const route = corridorRoute(detail)
                  const settled = settledFor(detail)
                  const rows: Array<[string, React.ReactNode]> = [
                    ['Corridor code', <span className="font-mono">{detail.corridorId}</span>],
                    ['Status', <><StatusBadge status={corridorStatusKey(corridorStatus(detail))}>{activationLabelText(detail.activationLabel, corridorStatus(detail))}</StatusBadge>{corridorStatusConflict(detail) ? <span className="block text-xs text-fg-muted">{corridorStatusConflict(detail)}</span> : null}</>],
                  ]
                  const missing: string[] = []
                  const add = (term: string, value: React.ReactNode, present: boolean) => {
                    if (present) rows.push([term, value])
                    else missing.push(term.toLowerCase())
                  }
                  add('Route', route ? `${route[0]} → ${route[1]}` : null, Boolean(route))
                  add('Currencies', corridorCurrencyLabels(detail).join(', '), corridorCurrencyLabels(detail).length > 0)
                  add('Assets', corridorAssets(detail).map((a) => a.toUpperCase()).join(', '), corridorAssets(detail).length > 0)
                  add('Institutions taking part', detail.participatingInstitutions?.map(institutionLabel).join(', '), Boolean(detail.participatingInstitutions?.length))
                  add('Rails at the start', unique(detail.sourceRails ?? []).map(railLabel).join(', '), unique(detail.sourceRails ?? []).length > 0)
                  add('Rails at the end', unique(detail.destinationRails ?? []).map(railLabel).join(', '), unique(detail.destinationRails ?? []).length > 0)
                  add('How it settles', plainListText(detail.settlementMethods), plainListText(detail.settlementMethods) !== '—')
                  add('Exchange-rate needs', plainListText(detail.fxRequirements), plainListText(detail.fxRequirements) !== '—')
                  add('Liquidity providers', detail.liquidityProviders?.map((provider) => (isUuidLike(provider) ? `Provider not named (ref ${shortRefText(provider)})` : provider)).join(', '), Boolean(detail.liquidityProviders?.length))
                  add('Compliance checks', plainListText(detail.complianceRequirements), plainListText(detail.complianceRequirements) !== '—')
                  add('Sender/receiver data (Travel Rule)', plainListText(detail.travelRuleRequirements), plainListText(detail.travelRuleRequirements) !== '—')
                  add('Operating hours', detail.operatingHours, Boolean(detail.operatingHours))
                  add('Time to final', detail.finalityWindow, Boolean(detail.finalityWindow))
                  add('Settlements on this corridor', detail.linkedSettlementsCount, detail.linkedSettlementsCount != null)
                  add('Settled value', settled?.map((value) => <span key={`${value.corridor}-${value.currency}`} className="block">{currencyCodeOf(value.currency) ? <Money amountMinor={value.amountMinor} currency={value.currency} /> : <span className="text-fg-muted">{value.amountMinor.toLocaleString()} minor units (currency not reported)</span>}</span>), Boolean(settled?.length))
                  return (
                    <>
                      <dl className="grid gap-3 text-sm">
                        {rows.map(([term, value]) => (
                          <div key={term}><dt className="text-fg-muted">{term}</dt><dd>{value}</dd></div>
                        ))}
                      </dl>
                      {missing.length > 0 ? (
                        <p className="text-sm text-fg-muted">Not reported: {missing.join(', ')}.</p>
                      ) : null}
                      {settled !== null && settled.length === 0 ? (
                        <p className="text-sm text-fg-muted">No settled value reported for this corridor.</p>
                      ) : null}
                    </>
                  )
                })()}

                {rails.length > 0 ? (
                  <div>
                    <h3 className="mb-2 text-sm font-semibold">Rails serving this corridor</h3>
                    <LedgerTable label="Rails serving this corridor">
                        <thead>
<tr>
                          <th scope="col">Rail</th>
                          <th scope="col">Status</th>
                          <th scope="col">Health</th>
                          <th scope="col">Corridors served</th>
                        </tr>
</thead>
                        <tbody>
                          {rails.map((row) => (
                            <tr key={row.rail}>
                              <td>{railLabel(row.rail)}</td>
                              <td>{row.activationStatus ? <StatusBadge status={corridorStatusKey(row.activationStatus)}>{activationLabelText(row.activationLabel, row.activationStatus)}</StatusBadge> : '—'}</td>
                              <td>{row.health ? <StatusBadge status={row.health}>{plainStatus(row.health)}</StatusBadge> : '—'}</td>
                              <td>{plainListText(row.corridorsServed)}</td>
                            </tr>
                          ))}
                        </tbody>
                    </LedgerTable>
                  </div>
                ) : corridorRails(detail, railsByCorridor).length > 0 ? (
                  <p className="text-sm text-fg-muted">Rails serving this corridor: {corridorRails(detail, railsByCorridor).map(railLabel).join(', ')}.</p>
                ) : null}

                <RoleGate action="mutate" label="Edit corridor">
                  <EditCorridorForm
                    detail={detail}
                    onApplied={(corridor) => setDetail((current) => (current ? { ...current, ...corridor } : current))}
                    onFiled={load}
                  />
                </RoleGate>
                <RoleGate action="mutate" label="Corridor activate / suspend / pause / resume">
                  <div className="flex flex-col gap-4">
                    {corridorStatusKey(corridorStatus(detail)) !== 'active' ? (
                      <ReasonAction
                        title="Activate corridor"
                        description="Files a request for a second admin to approve. Activation is refused while go-live checks are still open — the refusal will say which."
                        buttonLabel="Review & file activation"
                        confirmLabel={`activate corridor ${detail.corridorId}`}
                        onSubmit={async (reason) => {
                          const approval = await fileCorridorLifecycle(detail.corridorId, 'activate', { reason }, { idempotencyKey: newIdempotencyKey() })
                          return <ApprovalReceipt approval={approval} what={`Activating ${corridorDisplayName(detail)}`} />
                        }}
                      />
                    ) : (
                      <ReasonAction
                        title="Suspend corridor"
                        description="Files a request for a second admin to approve. Only an active corridor can be suspended."
                        buttonLabel="Review & file suspension"
                        confirmLabel={`suspend corridor ${detail.corridorId}`}
                        onSubmit={async (reason) => {
                          const approval = await fileCorridorLifecycle(detail.corridorId, 'suspend', { reason }, { idempotencyKey: newIdempotencyKey() })
                          return <ApprovalReceipt approval={approval} what={`Suspending ${corridorDisplayName(detail)}`} />
                        }}
                      />
                    )}
                    <ReasonAction
                      title="Pause new settlements"
                      description="Files a pause request for a second admin. Once approved, new settlements on this corridor are blocked; settlements already moving are not cancelled."
                      buttonLabel="Review & file pause"
                      confirmLabel={`pause new settlements on ${detail.corridorId}`}
                      onSubmit={async (reason) => {
                        const approval = await requestCorridorPause(detail.corridorId, reason, { idempotencyKey: newIdempotencyKey() })
                        return <ApprovalReceipt approval={approval} what={`Pausing ${corridorDisplayName(detail)}`} />
                      }}
                    />
                    <ReasonAction
                      title="Resume settlements"
                      description="Files a resume request for a second admin. Use after a pause has been approved and the corridor is safe to reopen."
                      buttonLabel="Review & file resume"
                      confirmLabel={`resume settlements on ${detail.corridorId}`}
                      onSubmit={async (reason) => {
                        const approval = await requestCorridorResume(detail.corridorId, reason, { idempotencyKey: newIdempotencyKey() })
                        return <ApprovalReceipt approval={approval} what={`Resuming ${corridorDisplayName(detail)}`} />
                      }}
                    />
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

function CreateCorridorForm({ onFiled, onCancel }: { onFiled: () => void; onCancel: () => void }) {
  const [form, setForm] = useState({
    id: '', origin: '', destination: '', currencies: '', assets: '',
    sourceRails: '', destinationRails: '', methods: '', hours: '', finality: '',
  })
  const set = (key: keyof typeof form) => (value: string) => setForm((f) => ({ ...f, [key]: value }))
  return (
    <div className="mb-4">
      <ReasonAction
        title="Create corridor"
        description="Files a creation request for a second admin to approve. Activation is a separate filing."
        buttonLabel="Review & file creation"
        disabledReason={!form.id.trim() || !form.origin.trim() || !form.destination.trim() ? 'Corridor code, from-country and to-country are required before filing.' : null}
        onCancel={onCancel}
        confirmLabel={`create corridor ${form.id || '(code needed)'}`}
        onSubmit={async (reason) => {
          if (!form.id.trim() || !form.origin.trim() || !form.destination.trim()) {
            throw new Error('Corridor code, from-country and to-country are required.')
          }
          const approval = await createCorridor(
            {
              id: form.id.trim(),
              originJurisdiction: form.origin.trim().toUpperCase(),
              destinationJurisdiction: form.destination.trim().toUpperCase(),
              supportedCurrencies: csvList(form.currencies.toUpperCase()),
              supportedAssets: csvList(form.assets),
              sourceRails: csvList(form.sourceRails),
              destinationRails: csvList(form.destinationRails),
              settlementMethods: csvList(form.methods),
              operatingHours: form.hours.trim() || undefined,
              finalityWindow: form.finality.trim() || undefined,
              reason,
            },
            { idempotencyKey: newIdempotencyKey() },
          )
          onFiled()
          return <ApprovalReceipt approval={approval} what={`Creating corridor ${form.id.trim()}`} />
        }}
      >
        <div className="grid gap-3 md:grid-cols-3">
          <FormField label="Corridor code" value={form.id} onChange={set('id')} placeholder="e.g. NG-US" hint="Short code you choose. It cannot be changed later." />
          <FormField label="From country code (new corridor)" value={form.origin} onChange={set('origin')} placeholder="e.g. NG" />
          <FormField label="To country code (new corridor)" value={form.destination} onChange={set('destination')} placeholder="e.g. US" />
          <FormField label="Currencies" value={form.currencies} onChange={set('currencies')} placeholder="Currency codes, comma separated" hint="Comma separated." />
          <FormField label="Assets" value={form.assets} onChange={set('assets')} placeholder="Asset codes, comma separated" hint="Comma separated." />
          <FormField label="How it settles" value={form.methods} onChange={set('methods')} placeholder="Settlement methods, comma separated" hint="Comma separated." />
          <FormField label="Rails at the start" value={form.sourceRails} onChange={set('sourceRails')} placeholder="e.g. circle" hint="Comma separated rail names." />
          <FormField label="Rails at the end" value={form.destinationRails} onChange={set('destinationRails')} placeholder="e.g. circle" hint="Comma separated rail names." />
          <FormField label="Operating hours" value={form.hours} onChange={set('hours')} placeholder="e.g. 00:00–23:59 WAT" />
          <FormField label="Time to final" value={form.finality} onChange={set('finality')} placeholder="e.g. same day" />
        </div>
      </ReasonAction>
    </div>
  )
}

function EditCorridorForm({
  detail,
  onApplied,
  onFiled,
}: {
  detail: CorridorDetail
  onApplied: (corridor: Corridor) => void
  onFiled: () => void
}) {
  const [form, setForm] = useState({
    notes: detail.notes ?? '',
    origin: detail.originJurisdiction ?? '',
    destination: detail.destinationJurisdiction ?? '',
    currencies: (detail.supportedCurrencies ?? []).join(', '),
    assets: (detail.supportedAssets ?? []).join(', '),
    sourceRails: (detail.sourceRails ?? []).join(', '),
    destinationRails: (detail.destinationRails ?? []).join(', '),
    methods: (detail.settlementMethods ?? []).join(', '),
    institutions: (detail.participatingInstitutions ?? []).join(', '),
    hours: detail.operatingHours ?? '',
    finality: detail.finalityWindow ?? '',
  })
  const set = (key: keyof typeof form) => (value: string) => setForm((f) => ({ ...f, [key]: value }))
  const sameList = (value: string, current?: string[]) =>
    csvList(value).join(',') === (current ?? []).join(',')
  return (
    <ReasonAction
      title="Edit corridor"
      description="Notes apply at once. Changing the route, currencies, assets, rails, settlement methods, institutions, hours or time to final files a request for a second admin — the receipt will say which happened. Only fields you change are sent."
      buttonLabel="Review & save edit"
      confirmLabel={`edit corridor ${detail.corridorId}`}
      onSubmit={async (reason) => {
        const patch: Parameters<typeof updateCorridor>[1] = { reason }
        if (form.notes.trim() !== (detail.notes ?? '')) patch.notes = form.notes.trim()
        if (form.origin.trim().toUpperCase() !== (detail.originJurisdiction ?? ''))
          patch.originJurisdiction = form.origin.trim().toUpperCase()
        if (form.destination.trim().toUpperCase() !== (detail.destinationJurisdiction ?? ''))
          patch.destinationJurisdiction = form.destination.trim().toUpperCase()
        if (!sameList(form.currencies.toUpperCase(), detail.supportedCurrencies))
          patch.supportedCurrencies = csvList(form.currencies.toUpperCase())
        if (!sameList(form.assets, detail.supportedAssets))
          patch.supportedAssets = csvList(form.assets)
        if (!sameList(form.sourceRails, detail.sourceRails))
          patch.sourceRails = csvList(form.sourceRails)
        if (!sameList(form.destinationRails, detail.destinationRails))
          patch.destinationRails = csvList(form.destinationRails)
        if (!sameList(form.methods, detail.settlementMethods))
          patch.settlementMethods = csvList(form.methods)
        if (!sameList(form.institutions, detail.participatingInstitutions))
          patch.participatingInstitutions = csvList(form.institutions)
        if (form.hours.trim() !== (detail.operatingHours ?? ''))
          patch.operatingHours = form.hours.trim()
        if (form.finality.trim() !== (detail.finalityWindow ?? ''))
          patch.finalityWindow = form.finality.trim()
        if (Object.keys(patch).length === 1) {
          throw new Error('Change at least one field first — nothing was sent.')
        }
        const result = await updateCorridor(detail.corridorId, patch, {
          idempotencyKey: newIdempotencyKey(),
        })
        if (result.kind === 'approval') {
          onFiled()
          return <ApprovalReceipt approval={result.approval} what={`Editing corridor ${detail.corridorId}`} />
        }
        onApplied(result.corridor)
        onFiled()
        return (
          <p className="text-sm text-fg" role="status">
            Edit applied to corridor {detail.corridorId} and written to the audit trail.
          </p>
        )
      }}
    >
      <div className="grid gap-3 md:grid-cols-2">
        <FormField label="Notes (applies at once)" value={form.notes} onChange={set('notes')} placeholder="Anything a reviewer should know" />
        <FormField label="From country code (needs second admin)" value={form.origin} onChange={set('origin')} placeholder="e.g. NG" />
        <FormField label="To country code (needs second admin)" value={form.destination} onChange={set('destination')} placeholder="e.g. US" />
        <FormField label="Currencies (needs second admin)" value={form.currencies} onChange={set('currencies')} placeholder="Currency codes, comma separated" hint="Comma separated." />
        <FormField label="Assets (needs second admin)" value={form.assets} onChange={set('assets')} placeholder="Asset codes, comma separated" hint="Comma separated." />
        <FormField label="Rails at the start (needs second admin)" value={form.sourceRails} onChange={set('sourceRails')} hint="Comma separated rail names." />
        <FormField label="Rails at the end (needs second admin)" value={form.destinationRails} onChange={set('destinationRails')} hint="Comma separated rail names." />
        <FormField label="How it settles (needs second admin)" value={form.methods} onChange={set('methods')} placeholder="Settlement methods, comma separated" hint="Comma separated." />
        <FormField label="Institutions taking part (needs second admin)" value={form.institutions} onChange={set('institutions')} hint="Comma separated institution references." />
        <FormField label="Operating hours (needs second admin)" value={form.hours} onChange={set('hours')} placeholder="e.g. 00:00–23:59 WAT" />
        <FormField label="Time to final (needs second admin)" value={form.finality} onChange={set('finality')} placeholder="e.g. same day" />
      </div>
    </ReasonAction>
  )
}
