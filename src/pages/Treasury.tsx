import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Alert, Card, Table } from '@heroui/react'
import {
  DataStateView,
  Money,
  PageHeader,
  stateForError,
  type DataState,
} from '../components/ui'
import { fetchTreasury, type TreasuryData } from '../api'
import { formatLagosTime } from '../lib/money'

/**
 * A11 Treasury & liquidity (`/treasury`) — Phase A2.
 *
 * Calls E45 `GET /api/v1/admin/treasury`: prefunded balances, credit
 * lines, funding movements, exposure — each movement linked to a ledger
 * journal. A movement with no journal link shows "unlinked — investigate",
 * never as funded.
 *
 * Funding movements are READ-ONLY in this phase: the fund/transfer action
 * is Phase A4 (dual control, E22). No fund or transfer button exists here.
 */
export default function Treasury() {
  const [state, setState] = useState<DataState>({ status: 'loading' })
  const [data, setData] = useState<TreasuryData | null>(null)

  const load = useCallback(() => {
    setState({ status: 'loading' })
    fetchTreasury()
      .then((result) => {
        setData(result)
      })
      .catch((error: unknown) => {
        setState(stateForError(error))
      })
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const positions = data?.positions ?? []
  const movements = data?.movements ?? []
  const hasData = data !== null

  return (
    <>
      <PageHeader
        title="Treasury & liquidity"
        description="Prefunded balances, credit lines, funding movements, exposure — each movement linked to a ledger journal. Funding actions (fund / transfer) are Phase A4, dual control."
      />
      <Alert className="mb-4 max-w-2xl">
        <Alert.Indicator />
        <Alert.Content>
          <Alert.Title>Read-only in Phase A2</Alert.Title>
          <Alert.Description>
            This page shows treasury state. Funding and transfers are not
            offered here — they arrive in Phase A4 under dual control (E22),
            and a funding that fails its ledger post must fail, never show
            as funded.
          </Alert.Description>
        </Alert.Content>
      </Alert>

      {state.status === 'loading' ? <DataStateView state={state} /> : null}
      {state.status !== 'loading' && !hasData ? (
        <DataStateView state={state} onRetry={load} />
      ) : null}

      {hasData ? (
        <>
          <Card className="mb-4 border border-line bg-canvas-elevated">
            <Card.Header>
              <Card.Title>Prefunded balances</Card.Title>
            </Card.Header>
            <Card.Content>
              {positions.length === 0 ? (
                <p className="text-sm text-fg-muted">No prefunded positions returned.</p>
              ) : (
                <Table aria-label="Prefunded balances">
                  <Table.Content>
                    <Table.Header>
                      <Table.Column isRowHeader>Account</Table.Column>
                      <Table.Column>Institution</Table.Column>
                      <Table.Column>Currency</Table.Column>
                      <Table.Column>Available</Table.Column>
                      <Table.Column>Reserved</Table.Column>
                      <Table.Column>Credit line</Table.Column>
                    </Table.Header>
                    <Table.Body>
                      {positions.map((row, index) => (
                        <Table.Row key={row.accountId ?? `${row.currency}-${index}`}>
                          <Table.Cell>
                            <span className="font-mono">{row.accountId ?? '—'}</span>
                          </Table.Cell>
                          <Table.Cell>{row.institutionId ?? '—'}</Table.Cell>
                          <Table.Cell>{row.currency}</Table.Cell>
                          <Table.Cell>
                            {row.availableMinor === null || row.availableMinor === undefined ? (
                              <span className="text-fg-muted">unavailable</span>
                            ) : (
                              <Money amountMinor={row.availableMinor} currency={row.currency} />
                            )}
                          </Table.Cell>
                          <Table.Cell>
                            {row.reservedMinor === null || row.reservedMinor === undefined ? (
                              <span className="text-fg-muted">unavailable</span>
                            ) : (
                              <Money amountMinor={row.reservedMinor} currency={row.currency} />
                            )}
                          </Table.Cell>
                          <Table.Cell>
                            {row.creditLineMinor === null || row.creditLineMinor === undefined ? (
                              <span className="text-fg-muted">unavailable</span>
                            ) : (
                              <Money amountMinor={row.creditLineMinor} currency={row.currency} />
                            )}
                          </Table.Cell>
                        </Table.Row>
                      ))}
                    </Table.Body>
                  </Table.Content>
                </Table>
              )}
            </Card.Content>
          </Card>

          <Card className="mb-4 border border-line bg-canvas-elevated">
            <Card.Header>
              <Card.Title>Funding movements</Card.Title>
            </Card.Header>
            <Card.Content>
              {movements.length === 0 ? (
                <p className="text-sm text-fg-muted">No funding movements returned.</p>
              ) : (
                <Table aria-label="Funding movements">
                  <Table.Content>
                    <Table.Header>
                      <Table.Column isRowHeader>Movement</Table.Column>
                      <Table.Column>Type</Table.Column>
                      <Table.Column>Amount</Table.Column>
                      <Table.Column>Ledger journal</Table.Column>
                      <Table.Column>Status</Table.Column>
                      <Table.Column>When</Table.Column>
                    </Table.Header>
                    <Table.Body>
                      {movements.map((row) => (
                        <Table.Row key={row.movementId}>
                          <Table.Cell>
                            <span className="font-mono">{row.movementId}</span>
                          </Table.Cell>
                          <Table.Cell>{row.type ?? '—'}</Table.Cell>
                          <Table.Cell>
                            {row.amountMinor === null || row.amountMinor === undefined ? (
                              <span className="text-fg-muted">unavailable</span>
                            ) : (
                              <Money amountMinor={row.amountMinor} currency={row.currency ?? 'NGN'} />
                            )}
                          </Table.Cell>
                          <Table.Cell>
                            {row.journalId ? (
                              <Link className="font-mono text-accent underline" to={`/ledger/journals/${encodeURIComponent(row.journalId)}`}>
                                {row.journalId}
                              </Link>
                            ) : (
                              <span className="text-fg">unlinked — investigate</span>
                            )}
                          </Table.Cell>
                          <Table.Cell>{row.status ?? '—'}</Table.Cell>
                          <Table.Cell>{formatLagosTime(row.createdAt) ?? '—'}</Table.Cell>
                        </Table.Row>
                      ))}
                    </Table.Body>
                  </Table.Content>
                </Table>
              )}
              <p className="mt-4 text-sm text-fg-muted">
                A movement with no journal link is flagged “unlinked —
                investigate” and is never shown as funded: prefunding that
                never moved in the ledger is a discrepancy, not a balance.
              </p>
            </Card.Content>
          </Card>

          <Card className="mb-4 border border-line bg-canvas-elevated">
            <Card.Header>
              <Card.Title>Exposure</Card.Title>
            </Card.Header>
            <Card.Content>
              {data.exposure && Object.keys(data.exposure).length > 0 ? (
                <Table aria-label="Treasury exposure">
                  <Table.Content>
                    <Table.Header>
                      <Table.Column isRowHeader>Field</Table.Column>
                      <Table.Column>Value</Table.Column>
                    </Table.Header>
                    <Table.Body>
                      {Object.entries(data.exposure).map(([key, value]) => (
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
              ) : (
                <p className="text-sm text-fg-muted">Exposure unavailable.</p>
              )}
            </Card.Content>
          </Card>
        </>
      ) : null}
    </>
  )
}
