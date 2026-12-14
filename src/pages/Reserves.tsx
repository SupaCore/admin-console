import { useCallback, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Alert, Button, Card, Input, Table } from '@heroui/react'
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
} from '../components/ui'
import RefreshBar from '../components/RefreshBar'
import { RoleGate } from '../auth/session-context'
import {
  fetchAttestations,
  fetchReserveRatio,
  newIdempotencyKey,
  verifyReserves,
  type Attestation,
  type ReserveRatio,
  type ReserveVerifyResult,
} from '../api'
import { formatLagosTime } from '../lib/money'
import { CountsChart } from './wave3'
import { plainStatus } from './wave3-helpers'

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
      Promise.allSettled([fetchAttestations(trimmed), fetchReserveRatio(trimmed)]).then(
        ([attestations, ratioResult]) => {
          setLoading(false)
          setLastUpdated(new Date())
          setFetchMs(Date.now() - started)
          if (attestations.status === 'fulfilled') {
            setItems(attestations.value)
            setState(
              attestations.value.length === 0
                ? {
                    status: 'empty',
                    title: `No attestations for ${trimmed}`,
                    description:
                      'No reserve attestation has been recorded for this asset. That is not evidence reserves are verified — it means there is nothing to verify yet.',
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

  const ratioText =
    ratio?.ratio === null || ratio?.ratio === undefined
      ? 'unavailable'
      : `${Number(ratio.ratio).toFixed(4)}×`

  return (
    <>
      <PageHeader
        title="Reserves"
        description="Proof that issued assets are backed: attestations and the reserve ratio, one asset at a time. The console never asserts reserves itself — it shows the backend evidence."
      />
      <RefreshBar
        lastUpdated={lastUpdated}
        fetchMs={fetchMs}
        loading={loading}
        onRefresh={() => assetId && load(assetId)}
      />

      <Card className="mb-4 border border-line bg-canvas-elevated">
        <Card.Header><Card.Title>Choose an asset</Card.Title></Card.Header>
        <Card.Content className="flex flex-col gap-3">
          <p className="text-sm text-fg-muted">
            Reserves are recorded per asset, so pick one first. Nothing loads — and nothing
            spins — until you do.
          </p>
          <FilterBar className="mb-0 border-0 bg-transparent p-0">
            <FilterField label="Asset code">
              <Input
                aria-label="Asset code"
                value={assetInput}
                onChange={(e) => setAssetInput(e.target.value)}
                placeholder="e.g. USD"
              />
            </FilterField>
          </FilterBar>
          <div>
            <Button variant="primary" size="sm" isDisabled={loading} onPress={() => load(assetInput)}>
              {loading ? 'Loading…' : 'Show reserves'}
            </Button>
          </div>
        </Card.Content>
      </Card>

      {!assetId && !state ? (
        <Alert className="mb-4 max-w-2xl">
          <Alert.Indicator />
          <Alert.Content>
            <Alert.Title>No asset chosen yet</Alert.Title>
            <Alert.Description>Enter an asset code above to see its attestations and ratio.</Alert.Description>
          </Alert.Content>
        </Alert>
      ) : null}

      {assetId ? (
        <div className="mb-4 grid gap-4 lg:grid-cols-3">
          <MetricsRow className="lg:col-span-2">
            <MetricCard label={`Reserve ratio (${assetId})`} value={ratioText} />
            <MetricCard
              label="Backed enough?"
              value={ratio?.sufficient === undefined ? 'unavailable' : ratio.sufficient ? 'Yes' : 'No — below minimum'}
            />
            <MetricCard label="Attestations" value={items.length} />
          </MetricsRow>
          <CountsChart title="Attestations by verifier" counts={items.length ? verifierCounts : null} />
        </div>
      ) : null}

      {ratio ? (
        <Card className="mb-4 border border-line bg-canvas-elevated">
          <Card.Header><Card.Title>Latest ratio for {ratio.assetId}</Card.Title></Card.Header>
          <Card.Content>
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
          </Card.Content>
        </Card>
      ) : null}

      <RoleGate action="mutate">
        <Card className="mb-4 border border-line bg-canvas-elevated">
          <Card.Header><Card.Title>Verify reserves</Card.Title></Card.Header>
          <Card.Content className="flex flex-col gap-3">
            <p className="text-sm text-fg-muted">
              Re-checks the latest attestation for the chosen asset: its signature, and the
              independent source where one is configured. Creating a new attestation is a
              signed, dual-controlled claim and is not offered here.
            </p>
            {verifyConfirm ? (
              <div className="flex flex-col gap-2">
                <p className="text-sm">Confirm verification for asset {assetId}.</p>
                <div className="flex gap-2">
                  <Button variant="primary" size="sm" isDisabled={verifyPending} onPress={submitVerify}>
                    {verifyPending ? 'Verifying…' : 'Confirm verification'}
                  </Button>
                  <Button variant="secondary" size="sm" isDisabled={verifyPending} onPress={() => setVerifyConfirm(false)}>Back</Button>
                </div>
              </div>
            ) : (
              <div>
                <Button
                  variant="primary"
                  size="sm"
                  isDisabled={!assetId}
                  onPress={() => {
                    setVerifyState(null)
                    setVerifyConfirm(true)
                  }}
                >
                  Review &amp; verify
                </Button>
                {!assetId ? <span className="ml-2 text-sm text-fg-muted">Choose an asset first.</span> : null}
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
          </Card.Content>
        </Card>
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
          <p className="mb-2 text-sm text-fg-muted">Showing {visible.length} of {items.length} attestations.</p>
          <div className="overflow-hidden rounded-[var(--radius-panel)] border border-line bg-canvas-elevated">
            <Table aria-label="Reserve attestations">
              <Table.Content>
                <Table.Header>
                  <Table.Column isRowHeader>Asset</Table.Column>
                  <Table.Column>Ratio</Table.Column>
                  <Table.Column>Reserves held</Table.Column>
                  <Table.Column>Issued</Table.Column>
                  <Table.Column>Verifier</Table.Column>
                  <Table.Column>Status</Table.Column>
                  <Table.Column>Recorded</Table.Column>
                  <Table.Column>Reference</Table.Column>
                </Table.Header>
                <Table.Body>
                  {visible.map((row) => (
                    <Table.Row key={row.attestationId}>
                      <Table.Cell>{row.assetId ?? assetId}</Table.Cell>
                      <Table.Cell>{row.ratio === null || row.ratio === undefined ? 'unavailable' : `${Number(row.ratio).toFixed(4)}×`}</Table.Cell>
                      <Table.Cell>
                        {row.reserveMinor === null || row.reserveMinor === undefined
                          ? 'unavailable'
                          : row.currency
                            ? <Money amountMinor={row.reserveMinor} currency={row.currency} />
                            : row.reserveMinor.toLocaleString()}
                      </Table.Cell>
                      <Table.Cell>
                        {row.liabilityMinor === null || row.liabilityMinor === undefined
                          ? 'unavailable'
                          : row.currency
                            ? <Money amountMinor={row.liabilityMinor} currency={row.currency} />
                            : row.liabilityMinor.toLocaleString()}
                      </Table.Cell>
                      <Table.Cell>{row.verifier ?? '—'}</Table.Cell>
                      <Table.Cell>{row.status ? <StatusBadge status={row.status}>{plainStatus(row.status)}</StatusBadge> : 'Recorded'}</Table.Cell>
                      <Table.Cell>{formatLagosTime(row.verifiedAt ?? row.createdAt) ?? '—'}</Table.Cell>
                      <Table.Cell><span className="font-mono text-xs">{row.attestationId}</span></Table.Cell>
                    </Table.Row>
                  ))}
                </Table.Body>
              </Table.Content>
            </Table>
          </div>
        </>
      ) : null}
    </>
  )
}
