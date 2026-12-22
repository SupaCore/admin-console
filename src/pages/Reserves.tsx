import { useCallback, useEffect, useMemo, useState } from 'react'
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
  const [assetOptions, setAssetOptions] = useState<Array<{ id: string; label: string }>>([])
  const [assetOptionsLoading, setAssetOptionsLoading] = useState(true)
  useEffect(() => {
    let cancelled = false
    fetchAssets()
      .then((rows) => {
        if (cancelled) return
        const options = rows.filter((row) => row.symbol).map((row) => ({ id: row.symbol, label: `${row.name} (${row.symbol})` })).sort((a, b) => a.label.localeCompare(b.label))
        setAssetOptions(options)
        setAssetOptionsLoading(false)
        const fromUrl = searchParams.get('assetId')
        if (fromUrl) load(fromUrl)
      })
      .catch(() => {
        setAssetOptionsLoading(false)
        // Picker falls back to typing the asset code; a URL asset still loads.
        const fromUrl = searchParams.get('assetId')
        if (fromUrl && !cancelled) load(fromUrl)
      })
    return () => {
      cancelled = true
    }
  }, [])

  const load = useCallback(
    (asset: string) => {
      const trimmed = asset.trim()
      if (!trimmed) {
        setState({ status: 'error', message: 'Enter an asset code first — reserves are checked one asset at a time.' })
        return
      }
      const started = Date.now()
      setLoading(true)
      setState({ status: 'loading' })
      setAssetId(trimmed)
      setSearchParams(new URLSearchParams({ assetId: trimmed }))
      Promise.allSettled([fetchAttestationsPage(trimmed), fetchReserveRatio(trimmed)]).then(
        ([attestations, ratioResult]) => {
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
                    title: `No attestations for ${trimmed}`,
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
    [setSearchParams],
  )

  const submitVerify = () => {
    if (!assetId.trim()) return
    setVerifyPending(true)
    setVerifyState(null)
    verifyReserves({ assetId: assetId.trim() }, { idempotencyKey: newIdempotencyKey() })
      .then((result) => {
        setVerifyResult(result)
        setVerifyConfirm(false)
        load(assetId)
      })
      .catch((error: unknown) => setVerifyState(stateForError(error)))
      .finally(() => setVerifyPending(false))
  }

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return items
    return items.filter((row) =>
      [row.attestationId, row.assetId, row.verifier, row.status].filter(Boolean).join(' ').toLowerCase().includes(q),
    )
  }, [items, search])

  const verifierCounts = useMemo(() => {
    const counts: Record<string, number> = {}
    for (const row of items) {
      const key = row.verifier ?? 'unknown verifier'
      counts[key] = (counts[key] ?? 0) + 1
    }
    return counts
  }, [items])

  const ratioEmpty = ratio?.state === 'empty'
  const ratioText =
    ratio?.ratio === null || ratio?.ratio === undefined
      ? ratioEmpty
        ? (ratio?.emptyLabel?.trim() || 'No attestation yet')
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
              {assetOptions.length > 0 ? (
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
                        <ListBox.Item key={assetInput} id={assetInput}>{assetInput}</ListBox.Item>
                      ) : null}
                      {assetOptions.map((option) => (
                        <ListBox.Item key={option.id} id={option.id}>{option.label}</ListBox.Item>
                      ))}
                    </ListBox>
                  </Select.Popover>
                </Select>
              ) : (
                <Input
                  aria-label="Asset code"
                  value={assetInput}
                  onChange={(e) => setAssetInput(e.target.value)}
                  placeholder="e.g. TESTUSD"
                />
              )}
            </FilterField>
          </FilterBar>
          <div className="mb-4">
            <Button variant="primary" size="sm" isDisabled={loading || !assetInput.trim()} onPress={() => load(assetInput)}>
              Show reserves
            </Button>
          </div>
      </div>

      {!assetId ? <p className="mb-4 text-sm text-fg-muted">Choose an asset to see its reserve ratio and attestations. No asset is pre-selected.</p> : null}
      {assetId ? (
        <div className="mb-4 grid gap-4 lg:grid-cols-3">
          <MetricsRow className="lg:col-span-2">
            <MetricCard label={`Reserve ratio (${assetOptions.find((o) => o.id === assetId)?.label ?? assetId})`} value={ratioText} />
            <MetricCard
              label="Backed enough?"
              value={ratioEmpty ? 'No attestation yet' : ratio?.sufficient === undefined ? 'unavailable' : ratio.sufficient ? 'Yes' : 'No — below minimum'}
            />
            {(() => {
              const total = scopedCount(summaryCount(attestationsSummary, 'total'), items.length)
              return (
                <>
                  <MetricCard label="Attestations" value={total.value} hint={total.scope === 'full' ? 'All pages' : 'Returned page only'} />
                  <MetricCard label="Verifiers" value={Object.keys(verifierCounts).length} hint="Returned page" />
                </>
              )
            })()}
          </MetricsRow>
          <BreakdownDonut title="Attestations shown by verifier" rows={visible} labelOf={(r) => r.verifier ?? 'unknown verifier'} centreLabel="shown" />
        </div>
      ) : null}

      {ratio ? (
        <LedgerSection className="mb-4" title={<>Latest ratio for {assetOptions.find((o) => o.id === (ratio.symbol ?? ratio.assetId))?.label ?? ratio.symbol ?? ratio.assetId}</>}>
<div>
            <dl className="grid gap-3 text-sm md:grid-cols-4">
              <div><dt className="text-fg-muted">Ratio</dt><dd>{ratioText}</dd></div>
              <div>
                <dt className="text-fg-muted">Reserves held</dt>
                <dd>
                  {ratio.reserveMinor === null || ratio.reserveMinor === undefined
                    ? 'unavailable'
                    : ratio.currency
                      ? <Money amountMinor={ratio.reserveMinor} currency={ratio.currency} />
                      : ratio.reserveMinor.toLocaleString()}
                </dd>
              </div>
              <div>
                <dt className="text-fg-muted">Issued</dt>
                <dd>
                  {ratio.liabilityMinor === null || ratio.liabilityMinor === undefined
                    ? 'unavailable'
                    : ratio.currency
                      ? <Money amountMinor={ratio.liabilityMinor} currency={ratio.currency} />
                      : ratio.liabilityMinor.toLocaleString()}
                </dd>
              </div>
              <div><dt className="text-fg-muted">Verified at</dt><dd>{formatLagosTime(ratio.verifiedAt) ?? 'Not recorded on the ratio'}</dd></div>
            </dl>
          </div>
        </LedgerSection>
      ) : null}

      <RoleGate action="mutate">
        <LedgerSection className="mb-4" title={<>Verify reserves</>}>
<div className="flex flex-col gap-3">
            {verifyConfirm ? (
              <Modal open title="Confirm verification" eyebrow="Reserve evidence" onClose={() => setVerifyConfirm(false)}>
              <div className="flex flex-col gap-2">
                <p className="text-sm">Confirm verification for asset {assetId} against {items.length} attestation(s), ratio {ratioText}. This marks the evidence verified in the audit trail.</p>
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
                  isDisabled={!assetId || loading || items.length === 0 || ratio?.ratio === null || ratio?.ratio === undefined}
                  onPress={() => {
                    setVerifyState(null)
                    setVerifyConfirm(true)
                  }}
                >
                  Review &amp; verify
                </Button>
                {!assetId ? <span className="ml-2 text-sm text-fg-muted">Choose an asset first.</span> : items.length === 0 ? <span className="ml-2 text-sm text-fg-muted">No attestation recorded — there is nothing to verify, so verification is disabled.</span> : ratio?.ratio === null || ratio?.ratio === undefined ? <span className="ml-2 text-sm text-fg-muted">Reserve ratio unavailable — verification is disabled until evidence exists.</span> : null}
              </div>
            )}
            {verifyState ? <DataStateView state={verifyState} /> : null}
            {verifyResult ? (
              <Alert>
                <Alert.Indicator />
                <Alert.Content>
                  <Alert.Title>Verification passed for {verifyResult.assetId ?? assetId}</Alert.Title>
                  <Alert.Description>
                    Ratio {verifyResult.ratio !== undefined ? `${Number(verifyResult.ratio).toFixed(4)}×` : 'unavailable'}
                    {verifyResult.attestedBy ? ` · attested by ${verifyResult.attestedBy}` : ''}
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

      {items.length > 0 ? (
        <>
          <FilterBar>
            <FilterField label="Search attestations">
              <Input aria-label="Search attestations" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Verifier, status or reference" />
            </FilterField>
          </FilterBar>
          <div className="mb-4 grid gap-4 lg:grid-cols-2">
            <ChartCard title="Reserve ratio over time">
              <AreaChart
                valueLabel="Reserve ratio"
                emptyText="No ratio history yet for the attestations shown."
                data={visible.filter((r) => r.ratio !== null && r.ratio !== undefined).map((r) => ({ label: formatLagosTime(r.verifiedAt ?? r.createdAt) ?? r.attestationId, value: Number(r.ratio), valueText: `${Number(r.ratio).toFixed(4)}×` }))}
              />
            </ChartCard>
            <BreakdownDonut title="Attestations shown by status" rows={visible} labelOf={(r) => statusLabel(r.status ?? 'unknown')} centreLabel="shown" />
          </div>
          <ExportShareBar filename={`reserves-${assetId}.csv`} headers={['asset','ratio','reserves held (minor)','issued (minor)','currency','verifier','status','recorded','reference']} rows={visible.map((r) => [r.assetId ?? assetId, r.ratio ?? '', r.reserveMinor ?? '', r.liabilityMinor ?? '', r.currency ?? '', r.verifier ?? '', r.status ?? '', r.verifiedAt ?? r.createdAt ?? '', r.attestationId])} />
          <p className="mb-2 text-sm text-fg-muted">Showing {visible.length} of {items.length} attestations.</p>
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
                      <td>{row.assetId ?? assetId}</td>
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
                      <td>{row.verifier ?? '—'}</td>
                      <td>{row.status ? <StatusBadge status={row.status}>{statusLabel(row.status)}</StatusBadge> : 'Recorded'}</td>
                      <td>{formatLagosTime(row.verifiedAt ?? row.createdAt) ?? '—'}</td>
                      <td><span className="font-mono text-xs">{row.attestationId}</span></td>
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
