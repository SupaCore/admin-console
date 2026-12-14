import { useCallback, useEffect, useState } from 'react'
import { Button, Card, Input, Table } from '@heroui/react'
import {
  DataStateView,
  FilterBar,
  FilterField,
  Money,
  PageHeader,
  SkeletonTable,
  StatusBadge,
  stateForError,
  type DataState,
} from '../components/ui'
import RefreshBar from '../components/RefreshBar'
import {
  fetchAttestations,
  fetchReserveRatio,
  newIdempotencyKey,
  verifyReserves,
  type Attestation,
  type ReserveRatio,
} from '../api'
import { formatLagosTime } from '../lib/money'

/**
 * A12 Reserves & attestations (`/treasury/reserves`) — Phase A2.
 *
 * Calls E46 `GET /api/v1/reserves/attestations` (list, proxy, EXISTS) and
 * E48 `GET /api/v1/reserves/ratios/{assetId}` (ratio per asset, proxy,
 * EXISTS). Verify is E47 `POST /api/v1/reserves/verify`, confirm-gated.
 * An attestation is a regulated claim: creating one (E49) is dual control
 * in Phase A4, so no create-attestation form exists here.
 */
export default function Reserves() {
  const [state, setState] = useState<DataState>({ status: 'loading' })
  const [items, setItems] = useState<Attestation[]>([])
  const [loaded, setLoaded] = useState(false)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [fetchMs, setFetchMs] = useState<number | null>(null)
  const [loading, setLoading] = useState(true)

  const [assetId, setAssetId] = useState('')
  const [ratio, setRatio] = useState<ReserveRatio | null>(null)
  const [ratioState, setRatioState] = useState<DataState | null>(null)

  const [verifyState, setVerifyState] = useState<DataState | null>(null)
  const [verifyResult, setVerifyResult] = useState<string | null>(null)
  const [verifyConfirm, setVerifyConfirm] = useState(false)

  const load = useCallback(() => {
    const started = Date.now()
    setLoading(true)
    setState({ status: 'loading' })
    setLoaded(false)
    fetchAttestations()
      .then((result) => {
        setItems(result)
        setLoaded(true)
        setLoading(false)
        setLastUpdated(new Date())
        setFetchMs(Date.now() - started)
        if (result.length === 0) {
          setState({
            status: 'empty',
            title: 'No attestations yet',
            description:
              'No reserve attestations have been recorded. An empty list means no attestation exists — it is not evidence that reserves are verified.',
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

  const loadRatio = () => {
    if (!assetId.trim()) {
      setRatioState({ status: 'error', message: 'Enter an asset ID to check its reserve ratio.' })
      return
    }
    setRatioState({ status: 'loading' })
    fetchReserveRatio(assetId)
      .then((result) => {
        setRatio(result)
        setRatioState(null)
      })
      .catch((error: unknown) => {
        setRatioState(stateForError(error))
      })
  }

  const submitVerify = () => {
    setVerifyState({ status: 'loading' })
    verifyReserves({ assetId: assetId || undefined }, { idempotencyKey: newIdempotencyKey() })
      .then(() => {
        setVerifyResult('Reserve verification requested.')
        setVerifyState(null)
        setVerifyConfirm(false)
        load()
      })
      .catch((error: unknown) => {
        setVerifyState(stateForError(error))
      })
  }

  const hasData = loaded && items.length > 0

  return (
    <>
      <PageHeader
        title="Reserves & attestations"
        description="Reserve verification, attestations, ratios per asset. Reserves are evidenced by backend attestations, never asserted by the console."
      />
      <RefreshBar lastUpdated={lastUpdated} fetchMs={fetchMs} loading={loading} onRefresh={load} />

      <Card className="mb-4 border border-line bg-canvas-elevated">
        <Card.Header>
          <Card.Title>Ratio per asset</Card.Title>
        </Card.Header>
        <Card.Content className="flex flex-col gap-3">
          <FilterBar className="mb-0 border-0 bg-transparent p-0">
            <FilterField label="Asset ID">
              <Input aria-label="Asset ID" value={assetId} onChange={(e) => setAssetId(e.target.value)} placeholder="e.g. asset_ngn" />
            </FilterField>
          </FilterBar>
          <div>
            <Button variant="secondary" size="sm" onPress={loadRatio}>Check ratio</Button>
          </div>
          {ratioState ? <DataStateView state={ratioState} /> : null}
          {ratio ? (
            <dl className="grid gap-3 text-sm md:grid-cols-4">
              <div>
                <dt className="text-fg-muted">Asset</dt>
                <dd className="font-mono">{ratio.assetId}</dd>
              </div>
              <div>
                <dt className="text-fg-muted">Ratio</dt>
                <dd>{ratio.ratio ?? 'unavailable'}</dd>
              </div>
              <div>
                <dt className="text-fg-muted">Reserves</dt>
                <dd>
                  {ratio.reserveMinor === null || ratio.reserveMinor === undefined ? (
                    <span className="text-fg-muted">unavailable</span>
                  ) : (
                    <Money amountMinor={ratio.reserveMinor} currency={ratio.currency ?? 'NGN'} />
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-fg-muted">Verified at</dt>
                <dd>{formatLagosTime(ratio.verifiedAt) ?? 'unavailable'}</dd>
              </div>
            </dl>
          ) : null}
        </Card.Content>
      </Card>

      <Card className="mb-4 border border-line bg-canvas-elevated">
        <Card.Header>
          <Card.Title>Verify reserves</Card.Title>
        </Card.Header>
        <Card.Content className="flex flex-col gap-3">
          <p className="text-sm text-fg-muted">
            Runs a reserve verification (E47) for the asset named above, or
            for all assets when the field is blank. Creating an attestation
            (E49) is a regulated claim and dual-controlled in Phase A4 — it
            is not offered here.
          </p>
          {verifyConfirm ? (
            <div className="flex flex-col gap-2">
              <p className="text-sm">
                Confirm reserve verification{assetId ? ` for asset ${assetId}` : ''}. A fresh
                Idempotency-Key is generated for each submission.
              </p>
              <div className="flex gap-2">
                <Button variant="primary" size="sm" onPress={submitVerify}>Confirm verification</Button>
                <Button variant="secondary" size="sm" onPress={() => setVerifyConfirm(false)}>Back</Button>
              </div>
            </div>
          ) : (
            <div>
              <Button variant="primary" size="sm" onPress={() => setVerifyConfirm(true)}>Review &amp; verify</Button>
            </div>
          )}
          {verifyState ? <DataStateView state={verifyState} /> : null}
          {verifyResult ? <p className="text-sm text-fg">{verifyResult}</p> : null}
        </Card.Content>
      </Card>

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
        <div className="overflow-hidden rounded-[var(--radius-panel)] border border-line bg-canvas-elevated">
        <Table aria-label="Reserve attestations">
          <Table.Content>
            <Table.Header>
              <Table.Column isRowHeader>Attestation</Table.Column>
              <Table.Column>Asset</Table.Column>
              <Table.Column>Ratio</Table.Column>
              <Table.Column>Reserves</Table.Column>
              <Table.Column>Liabilities</Table.Column>
              <Table.Column>Verifier</Table.Column>
              <Table.Column>Status</Table.Column>
              <Table.Column>Verified at</Table.Column>
            </Table.Header>
            <Table.Body>
              {items.map((row) => (
                <Table.Row key={row.attestationId}>
                  <Table.Cell>
                    <span className="font-mono">{row.attestationId}</span>
                  </Table.Cell>
                  <Table.Cell>{row.assetId ?? '—'}</Table.Cell>
                  <Table.Cell>{row.ratio ?? 'unavailable'}</Table.Cell>
                  <Table.Cell>
                    {row.reserveMinor === null || row.reserveMinor === undefined ? (
                      <span className="text-fg-muted">unavailable</span>
                    ) : (
                      <Money amountMinor={row.reserveMinor} currency={row.currency ?? 'NGN'} />
                    )}
                  </Table.Cell>
                  <Table.Cell>
                    {row.liabilityMinor === null || row.liabilityMinor === undefined ? (
                      <span className="text-fg-muted">unavailable</span>
                    ) : (
                      <Money amountMinor={row.liabilityMinor} currency={row.currency ?? 'NGN'} />
                    )}
                  </Table.Cell>
                  <Table.Cell>{row.verifier ?? '—'}</Table.Cell>
                  <Table.Cell>
                    {row.status ? <StatusBadge status={row.status} /> : '—'}
                  </Table.Cell>
                  <Table.Cell>{formatLagosTime(row.verifiedAt) ?? '—'}</Table.Cell>
                </Table.Row>
              ))}
            </Table.Body>
          </Table.Content>
        </Table>
        </div>
      ) : null}
    </>
  )
}
