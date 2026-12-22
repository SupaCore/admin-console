import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Alert, Button, Input } from '@heroui/react'
import { ListBox, Select } from '../components/ui/Select'
import {
  DataStateView,
  FilterBar,
  FilterField,
  MetricCard,
  MetricsRow,
  Money,
  PageHeader,
  SkeletonTable,
  StatusBadge,
  stateForError,
  type DataState,
  CopyableRef,
  LedgerSection,
  LedgerTable,
  Modal,
} from '../components/ui'
import RefreshBar from '../components/RefreshBar'
import { RoleGate } from '../auth/session-context'
import {
  fetchAssets,
  fetchAttestationsPage,
  fetchReserveRatio,
  newIdempotencyKey,
  verifyReserves,
  type AssetRecord,
  type Attestation,
  type ListSummary,
  type ReserveRatio,
  type ReserveVerifyResult,
} from '../api'
import { formatLagosTime } from '../lib/money'
import { scopedCount, summaryCount } from '../lib/summaryCounts'
import { BreakdownDonut, ExportShareBar } from './waveC'
import { AreaChart } from '../components/charts/AreaChart'
import { ChartCard } from '../components/charts/ChartCard'
import { statusLabel } from '../components/ui/StatusBadge'
import { useInstitutionNames } from './wave5-plain'

export const UUID_LIKE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const isUuidLike = (value?: string | null): boolean => UUID_LIKE.test((value ?? '').trim())
export const shortRefText = (value: string): string =>
  value.trim().length > 12 ? `${value.trim().slice(0, 8)}…` : value.trim()

/**
 * One option per symbol (the value the reserves endpoints are called
 * with). Duplicate registry rows for one symbol used to produce
 * duplicate ListBox ids, which left the selector stuck/ambiguous;
 * their names are joined instead of silently dropping one.
 */
export function assetOptionsFrom(rows: AssetRecord[]): Array<{ id: string; label: string }> {
  const bySymbol = new Map<string, string[]>()
  for (const row of rows) {
    const symbol = row.symbol?.trim()
    if (!symbol) continue
    const name = row.name?.trim() || row.issuerName?.trim() || row.issuerShortName?.trim()
    const names = bySymbol.get(symbol) ?? []
    if (name && !names.includes(name)) names.push(name)
    bySymbol.set(symbol, names)
  }
  return [...bySymbol.entries()]
    .map(([symbol, names]) => ({
      id: symbol,
      label: names.length > 0 ? `${names.join(' / ')} (${symbol})` : symbol,
    }))
    .sort((a, b) => a.label.localeCompare(b.label))
}

/**
 * Display label for any asset identifier the wire may use — registry
 * id (UUID), symbol, or ratio symbol. A UUID that the asset directory
 * cannot resolve is never rendered in full: it becomes a short ref
 * and the missing backend field is reported, not invented.
 */
export function assetDisplayLabel(
  identifier: string | null | undefined,
  directory: AssetRecord[],
  symbolHint?: string | null,
): string {
  const id = identifier?.trim()
  const symbol = symbolHint?.trim()
  const found = directory.find(
    (row) =>
      (id && (row.id === id || row.symbol?.trim().toLowerCase() === id.toLowerCase())) ||
      (symbol && row.symbol?.trim().toLowerCase() === symbol.toLowerCase()),
  )
  if (found?.symbol?.trim()) {
    const name = found.name?.trim() || found.issuerName?.trim() || found.issuerShortName?.trim()
    return name ? `${name} (${found.symbol.trim()})` : found.symbol.trim()
  }
  if (symbol && !isUuidLike(symbol)) return symbol
  if (!id) return 'Asset not reported'
  return isUuidLike(id) ? `Asset not reported (ref ${shortRefText(id)})` : id
}

/**
 * Verifier/attested-by, name first: the name the backend sent, then
 * the institution directory, then the asset issuer when the verifier
 * is the issuer. A short reference is shown only when no name exists
 * anywhere — never a raw ID as the headline.
 */
export function verifierDisplayLabel(
  verifier: string | null | undefined,
  institutionName: (id: string | null | undefined) => string,
  nameHint?: string | null,
  issuer?: { id?: string | null; name?: string | null },
): string {
  const hint = nameHint?.trim()
  if (hint && !isUuidLike(hint)) return hint
  const value = verifier?.trim()
  if (!value) return 'Verifier not reported'
  if (!isUuidLike(value)) return value
  const resolved = institutionName(value)
  if (!resolved.startsWith('Institution not reported')) return resolved
  if (issuer?.id === value && issuer.name?.trim()) return issuer.name.trim()
  return `Verifier not reported (ref ${shortRefText(value)})`
}

/**
 * Reserves — Wave 3 fix for the hung page.
 * Root cause: the page fetched attestations with no asset, which the
 * backend rejects (assetId is required), through a proxy route with
 * mismatched field names. Now: no fetch until an asset is chosen,
 * BFF routes, fields normalised in the API layer, every panel has
 * loading / empty / error + Retry, and the 10s client timeout means
 * no spinner can hang.
 */
export default function Reserves() {
  const [searchParams, setSearchParams] = useSearchParams()
  const [assetInput, setAssetInput] = useState(searchParams.get('assetId') ?? '')
  const [assetId, setAssetId] = useState(searchParams.get('assetId') ?? '')
  const [items, setItems] = useState<Attestation[]>([])
  const [attestationsSummary, setAttestationsSummary] = useState<ListSummary | undefined>(undefined)
  const [ratio, setRatio] = useState<ReserveRatio | null>(null)
  const [state, setState] = useState<DataState | null>(null)
  const [loading, setLoading] = useState(false)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [fetchMs, setFetchMs] = useState<number | null>(null)
  const [verifyConfirm, setVerifyConfirm] = useState(false)
  const [verifyPending, setVerifyPending] = useState(false)
  const [verifyState, setVerifyState] = useState<DataState | null>(null)
  const [verifyResult, setVerifyResult] = useState<ReserveVerifyResult | null>(null)
  const [search, setSearch] = useState('')
  const [assetDirectory, setAssetDirectory] = useState<AssetRecord[]>([])
  const [assetOptionsLoading, setAssetOptionsLoading] = useState(true)
  const [assetOptionsUnavailable, setAssetOptionsUnavailable] = useState(false)
  const institutionName = useInstitutionNames()
  const assetOptions = useMemo(() => assetOptionsFrom(assetDirectory), [assetDirectory])
  const verifierLabel = (row: Attestation): string => {
    const asset = assetDirectory.find(
      (candidate) =>
        candidate.id === row.assetId ||
        candidate.symbol?.trim().toLowerCase() === (row.assetId ?? assetId).trim().toLowerCase(),
    )
    return verifierDisplayLabel(row.verifier, institutionName, row.verifierName, {
      id: asset?.issuerId,
      name: asset?.issuerName ?? asset?.issuerShortName,
    })
  }
  const requestSeq = useRef(0)
  useEffect(() => {
    let cancelled = false
    fetchAssets()
      .then((rows) => {
        if (cancelled) return
        setAssetDirectory(rows)
        setAssetOptionsLoading(false)
        setAssetOptionsUnavailable(assetOptionsFrom(rows).length === 0)
        const fromUrl = searchParams.get('assetId')
        if (fromUrl) {
          // A deep link may carry the registry UUID; the reserves
          // endpoints are called with the symbol, and the selector
          // must show the asset name — never the raw UUID.
          const resolved = rows.find((row) => row.id === fromUrl)?.symbol?.trim()
          if (resolved) setAssetInput(resolved)
          load(resolved ?? fromUrl)
        }
      })
      .catch(() => {
        if (cancelled) return
        setAssetOptionsLoading(false)
        setAssetOptionsUnavailable(true)
        // Picker falls back to typing the asset code; a URL asset still loads.
        const fromUrl = searchParams.get('assetId')
        if (fromUrl) load(fromUrl)
      })
    return () => {
      cancelled = true
    }
  }, [])

  const load = useCallback(
    (asset: string, options?: { keepVerifyResult?: boolean }) => {
      const trimmed = asset.trim()
      if (!trimmed) {
        setState({ status: 'error', message: 'Enter an asset code first — reserves are checked one asset at a time.' })
        return
      }
      const started = Date.now()
      const seq = ++requestSeq.current
      setLoading(true)
      setState({ status: 'loading' })
      setAssetId(trimmed)
      // Clear the previous asset's evidence so its ratio/attestations
      // never render under the newly selected asset's name.
      setItems([])
      setAttestationsSummary(undefined)
      setRatio(null)
      if (!options?.keepVerifyResult) setVerifyResult(null)
      setVerifyState(null)
      setVerifyConfirm(false)
      setSearchParams(new URLSearchParams({ assetId: trimmed }))
      Promise.allSettled([fetchAttestationsPage(trimmed), fetchReserveRatio(trimmed)]).then(
        ([attestations, ratioResult]) => {
          if (seq !== requestSeq.current) return
          setLoading(false)
          setLastUpdated(new Date())
          setFetchMs(Date.now() - started)
          if (attestations.status === 'fulfilled') {
            setItems(attestations.value.items)
            setAttestationsSummary(attestations.value.meta?.summary)
            setState(
              attestations.value.items.length === 0
                ? {
                    status: 'empty',
                    title: `No attestations for ${assetDisplayLabel(trimmed, assetDirectory)}`,
                    description:
                      attestations.value.meta?.summary?.state === 'empty' &&
                      attestations.value.meta.summary.emptyLabel
                        ? attestations.value.meta.summary.emptyLabel
                        : 'No reserve attestation has been recorded for this asset yet, so there is nothing to verify.',
                  }
                : null,
            )
          } else {
            setItems([])
            setState(stateForError(attestations.reason))
          }
          setRatio(ratioResult.status === 'fulfilled' ? ratioResult.value : null)
        },
      )
    },
    [setSearchParams, assetDirectory],
  )

  const submitVerify = () => {
    if (!assetId.trim()) return
    setVerifyPending(true)
    setVerifyState(null)
    verifyReserves({ assetId: assetId.trim() }, { idempotencyKey: newIdempotencyKey() })
      .then((result) => {
        setVerifyResult(result)
        setVerifyConfirm(false)
        load(assetId, { keepVerifyResult: true })
      })
      .catch((error: unknown) => setVerifyState(stateForError(error)))
      .finally(() => setVerifyPending(false))
  }

  // Duplicate attestation rows (same reference) render once; rows
  // without a reference are kept — they cannot be proven duplicates.
  const dedupedItems = useMemo(() => {
    const seen = new Set<string>()
    return items.filter((row) => {
      if (!row.attestationId) return true
      if (seen.has(row.attestationId)) return false
      seen.add(row.attestationId)
      return true
    })
  }, [items])
  const duplicateAttestations = items.length - dedupedItems.length
  const visible = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return dedupedItems
    return dedupedItems.filter((row) =>
      [row.attestationId, assetDisplayLabel(row.assetId ?? assetId, assetDirectory), verifierLabel(row), row.status].filter(Boolean).join(' ').toLowerCase().includes(q),
    )
  }, [dedupedItems, search, assetDirectory, assetId, institutionName])

  const verifierCounts = useMemo(() => {
    const counts: Record<string, number> = {}
    for (const row of dedupedItems) {
      const key = verifierLabel(row)
      counts[key] = (counts[key] ?? 0) + 1
    }
    return counts
  }, [dedupedItems, institutionName])

  // A ratio record saying "empty" beside listed attestations is a
  // contradiction in the evidence, not "no attestation yet".
  const ratioEmpty = ratio?.state === 'empty' && dedupedItems.length === 0
  const selectedAssetLabel = assetDisplayLabel(assetId, assetDirectory, ratio?.symbol)
  const ratioText =
    ratio?.ratio === null || ratio?.ratio === undefined
      ? ratioEmpty
        ? (ratio?.emptyLabel?.trim() || 'No attestation yet')
        : dedupedItems.length > 0
          ? 'unavailable — attestations are listed below'
          : 'unavailable'
      : `${Number(ratio.ratio).toFixed(4)}×`

  return (
    <>
      <PageHeader title="Reserves" breadcrumbs={[{ label: 'Assets', href: '/assets' }, { label: 'Reserves' }]} />
      <RefreshBar
        lastUpdated={lastUpdated}
        fetchMs={fetchMs}
        loading={loading}
        onRefresh={() => assetId && load(assetId)}
      />

      <div>
          <FilterBar>
            <FilterField label="Asset">
              {!assetOptionsLoading && assetOptions.length > 0 ? (
                <Select
                  aria-label="Asset"
                  placeholder={assetOptionsLoading ? "Loading assets…" : "Choose an asset"}
                  selectedKey={assetInput || null}
                  onSelectionChange={(key) => { const value = key == null ? '' : String(key); setAssetInput(value); if (value) load(value) }}
                >
                  <Select.Trigger><Select.Value /><Select.Indicator /></Select.Trigger>
                  <Select.Popover>
                    <ListBox>
                      {assetInput && !assetOptions.some((o) => o.id === assetInput) ? (
                        <ListBox.Item key={assetInput} id={assetInput}>{assetDisplayLabel(assetInput, assetDirectory)}</ListBox.Item>
                      ) : null}
                      {assetOptions.map((option) => (
                        <ListBox.Item key={option.id} id={option.id}>{option.label}</ListBox.Item>
                      ))}
                    </ListBox>
                  </Select.Popover>
                </Select>
              ) : (
                <>
                  <Input
                    aria-label="Asset code"
                    value={assetInput}
                    onChange={(e) => setAssetInput(e.target.value)}
                    placeholder={assetOptionsLoading ? "Loading assets…" : "e.g. TESTUSD"}
                  />
                  {assetOptionsUnavailable && !assetOptionsLoading ? (
                    <span className="text-sm text-fg-muted">Asset list unavailable</span>
                  ) : null}
                </>
              )}
            </FilterField>
          </FilterBar>
          <div className="mb-4">
            <Button variant="primary" size="sm" isDisabled={loading || !assetInput.trim()} onPress={() => load(assetInput)}>
              Show reserves
            </Button>
          </div>
      </div>

      {assetId ? (
        <div className="mb-4 grid items-stretch gap-4 lg:grid-cols-3">
          <MetricsRow className="h-full auto-rows-fr lg:col-span-2 lg:grid-cols-2">
            <MetricCard label={`Reserve ratio (${selectedAssetLabel})`} value={ratioText} />
            <MetricCard
              label="Backed enough?"
              value={ratioEmpty ? 'No attestation yet' : ratio?.sufficient === undefined ? 'unavailable' : ratio.sufficient ? 'Yes' : 'No — below minimum'}
            />
            {(() => {
              const total = scopedCount(summaryCount(attestationsSummary, 'total'), items.length)
              return (
                <>
                  <MetricCard label="Attestations" value={total.value} hint={total.scope === 'full' ? `All pages · ${dedupedItems.length} returned` : 'Returned page only'} />
                  <MetricCard label="Verifiers" value={Object.keys(verifierCounts).length} hint="Returned page" />
                </>
              )
            })()}
          </MetricsRow>
          <BreakdownDonut title="By verifier" rows={visible} labelOf={(r) => verifierLabel(r)} centreLabel="shown" />
        </div>
      ) : null}

      {ratio ? (
        <LedgerSection className="mb-4" title={<>Latest ratio · {assetDisplayLabel(ratio.assetId ?? assetId, assetDirectory, ratio.symbol)}</>}>
<div>
            <dl className="grid grid-cols-2 gap-3 text-sm xl:grid-cols-5">
              <div className="rounded-lg bg-canvas-subtle px-3.5 py-3"><dt className="text-xs font-medium uppercase tracking-wide text-fg-muted">Ratio</dt><dd className="mt-1 text-lg font-semibold tabular-nums text-fg">{ratioText}</dd></div>
              <div className="rounded-lg bg-canvas-subtle px-3.5 py-3">
                <dt className="text-xs font-medium uppercase tracking-wide text-fg-muted">Reserves held</dt>
                <dd>
                  {ratio.reserveMinor === null || ratio.reserveMinor === undefined
                    ? 'unavailable'
                    : ratio.currency
                      ? <Money amountMinor={ratio.reserveMinor} currency={ratio.currency} />
                      : ratio.reserveMinor.toLocaleString()}
                </dd>
              </div>
              <div className="rounded-lg bg-canvas-subtle px-3.5 py-3">
                <dt className="text-xs font-medium uppercase tracking-wide text-fg-muted">Issued</dt>
                <dd>
                  {ratio.liabilityMinor === null || ratio.liabilityMinor === undefined
                    ? 'unavailable'
                    : ratio.currency
                      ? <Money amountMinor={ratio.liabilityMinor} currency={ratio.currency} />
                      : ratio.liabilityMinor.toLocaleString()}
                </dd>
              </div>
              <div className="rounded-lg bg-canvas-subtle px-3.5 py-3"><dt className="text-xs font-medium uppercase tracking-wide text-fg-muted">Verifier</dt><dd className="mt-1 font-medium text-fg">{verifierDisplayLabel(ratio.attestedBy, institutionName, ratio.verifierName)}</dd></div>
              <div className="rounded-lg bg-canvas-subtle px-3.5 py-3"><dt className="text-xs font-medium uppercase tracking-wide text-fg-muted">Verified at</dt><dd className="mt-1 font-medium text-fg">{formatLagosTime(ratio.verifiedAt) ?? 'Not recorded'}</dd></div>
            </dl>
            {ratio.ratio !== null && ratio.ratio !== undefined && ratio.reserveMinor != null && ratio.liabilityMinor != null && ratio.liabilityMinor !== 0 && Math.abs(Number(ratio.ratio) - ratio.reserveMinor / ratio.liabilityMinor) > 0.0001 ? (
              <p className="mt-2 text-sm font-medium text-danger-text">
                Ratio differs from reserves ÷ issued ({(ratio.reserveMinor / ratio.liabilityMinor).toFixed(4)}×).
              </p>
            ) : null}
          </div>
        </LedgerSection>
      ) : null}

      <RoleGate action="mutate">
        <LedgerSection className="mb-4" title={<>Verify reserves</>}>
<div className="flex flex-col gap-3">
            {verifyConfirm ? (
              <Modal open title="Confirm verification" eyebrow="Reserve evidence" onClose={() => setVerifyConfirm(false)}>
              <div className="flex flex-col gap-2">
                <p className="text-sm">{selectedAssetLabel} · {dedupedItems.length} attestation(s) · ratio {ratioText}</p>
                <div className="flex gap-2">
                  <Button variant="primary" size="sm" isDisabled={verifyPending} onPress={submitVerify}>
                    {verifyPending ? 'Verifying…' : 'Confirm verification'}
                  </Button>
                  <Button variant="secondary" size="sm" isDisabled={verifyPending} onPress={() => setVerifyConfirm(false)}>Back</Button>
                </div>
              </div>
              </Modal>
            ) : (
              <div>
                <Button
                  variant="primary"
                  size="sm"
                  isDisabled={!assetId || loading || dedupedItems.length === 0 || ratio?.ratio === null || ratio?.ratio === undefined}
                  onPress={() => {
                    setVerifyState(null)
                    setVerifyConfirm(true)
                  }}
                >
                  Review &amp; verify
                </Button>
                {!assetId ? <span className="ml-2 text-sm text-fg-muted">Choose an asset first</span> : dedupedItems.length === 0 ? <span className="ml-2 text-sm text-fg-muted">No attestation yet</span> : ratio?.ratio === null || ratio?.ratio === undefined ? <span className="ml-2 text-sm text-fg-muted">Ratio unavailable</span> : null}
              </div>
            )}
            {verifyState ? <DataStateView state={verifyState} /> : null}
            {verifyResult ? (
              <Alert>
                <Alert.Indicator />
                <Alert.Content>
                  <Alert.Title>Verification passed for {assetDisplayLabel(verifyResult.assetId ?? assetId, assetDirectory, ratio?.symbol)}</Alert.Title>
                  <Alert.Description>
                    Ratio {verifyResult.ratio !== undefined ? `${Number(verifyResult.ratio).toFixed(4)}×` : 'unavailable'}
                    {verifyResult.attestedBy ? ` · attested by ${verifierDisplayLabel(verifyResult.attestedBy, institutionName, verifyResult.attestedByName ?? verifyResult.verifierName)}` : ''}
                    {verifyResult.independentChecked
                      ? ` · cross-checked against ${verifyResult.independentSource ?? 'independent source'}`
                      : ' · no independent source cross-check ran'}
                    .
                  </Alert.Description>
                </Alert.Content>
              </Alert>
            ) : null}
          </div>
        </LedgerSection>
      </RoleGate>

      {loading && state?.status === 'loading' ? (
        <SkeletonTable cols={6} />
      ) : state ? (
        <DataStateView state={state} onRetry={() => assetId && load(assetId)} />
      ) : null}

      {dedupedItems.length > 0 ? (
        <>
          <FilterBar>
            <FilterField label="Search attestations">
              <Input aria-label="Search attestations" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Verifier, status or reference" />
            </FilterField>
          </FilterBar>
          <div className="mb-4 grid gap-4 lg:grid-cols-2">
            <ChartCard title="Ratio over time">
              <AreaChart
                compact
                valueLabel="Reserve ratio"
                emptyText="No ratio history yet for the attestations shown."
                data={visible.filter((r) => r.ratio !== null && r.ratio !== undefined).map((r) => ({ label: formatLagosTime(r.verifiedAt ?? r.createdAt) ?? `Ref ${shortRefText(r.attestationId)}`, value: Number(r.ratio), valueText: `${Number(r.ratio).toFixed(4)}×` }))}
              />
            </ChartCard>
            <BreakdownDonut title="By status" rows={visible} labelOf={(r) => statusLabel(r.status ?? 'unknown')} centreLabel="shown" />
          </div>
          <ExportShareBar filename={`reserves-${ratio?.symbol?.trim() || (isUuidLike(assetId) ? 'asset' : assetId)}.csv`} headers={['asset','ratio','reserves held (minor)','issued (minor)','currency','verifier','status','recorded','reference']} rows={visible.map((r) => [assetDisplayLabel(r.assetId ?? assetId, assetDirectory), r.ratio ?? '', r.reserveMinor ?? '', r.liabilityMinor ?? '', r.currency ?? '', verifierLabel(r), r.status ?? '', r.verifiedAt ?? r.createdAt ?? '', r.attestationId])} />
          {duplicateAttestations > 0 ? (
            <p className="mb-2 text-sm text-fg-muted">{duplicateAttestations} duplicate row(s) hidden</p>
          ) : null}
          <div >
            <LedgerTable label="Reserve attestations">
                <thead>
                  <tr>
                    <th scope="col">Asset</th>
                  <th scope="col">Ratio</th>
                  <th scope="col">Reserves held</th>
                  <th scope="col">Issued</th>
                  <th scope="col">Verifier</th>
                  <th scope="col">Status</th>
                  <th scope="col">Recorded</th>
                  <th scope="col">Reference</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((row) => (
                    <tr key={row.attestationId}>
                      <td>{assetDisplayLabel(row.assetId ?? assetId, assetDirectory)}</td>
                      <td>{row.ratio === null || row.ratio === undefined ? 'unavailable' : `${Number(row.ratio).toFixed(4)}×`}</td>
                      <td>
                        {row.reserveMinor === null || row.reserveMinor === undefined
                          ? 'unavailable'
                          : row.currency
                            ? <Money amountMinor={row.reserveMinor} currency={row.currency} />
                            : row.reserveMinor.toLocaleString()}
                      </td>
                      <td>
                        {row.liabilityMinor === null || row.liabilityMinor === undefined
                          ? 'unavailable'
                          : row.currency
                            ? <Money amountMinor={row.liabilityMinor} currency={row.currency} />
                            : row.liabilityMinor.toLocaleString()}
                      </td>
                      <td>{verifierLabel(row)}</td>
                      <td>{row.status ? <StatusBadge status={row.status}>{statusLabel(row.status)}</StatusBadge> : 'Recorded'}</td>
                      <td>{formatLagosTime(row.verifiedAt ?? row.createdAt) ?? '—'}</td>
                      <td><CopyableRef id={row.attestationId} label="attestation reference" /></td>
                    </tr>
                  ))}
                </tbody>
            </LedgerTable>
          </div>
        </>
      ) : null}
    </>
  )
}
