import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {Alert, Button, Card, Input, Table} from '@heroui/react'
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
  createCorrection,
  fetchCorrections,
  newIdempotencyKey,
  type CorrectionRequest,
  type PageInfo,
} from '../api'
import { formatLagosTime } from '../lib/money'

/**
 * A6 Corrections & reversals (`/ledger/corrections`) — Phase A1.
 *
 * List via E21 `GET /api/v1/admin/ledger/corrections` (original journal,
 * reason, maker, approver, compensating journal). Request form via E19
 * `POST /api/v1/admin/ledger/corrections` (maker only): journalId + reason,
 * confirm-gated, one Idempotency-Key per action. A request never edits the
 * journal — it creates a pending approval.
 *
 * Approval UI is Phase A4: requests show as "pending approval" with NO
 * approve button in this phase. The approver column shows "pending
 * approval" until the A4 dual-control flow lands.
 */
export default function LedgerCorrections() {
  const [state, setState] = useState<DataState>({ status: 'loading' })
  const [items, setItems] = useState<CorrectionRequest[]>([])
  const [page, setPage] = useState<PageInfo>({ page: 1, pageSize: 25, totalItems: 0, totalPages: 0 })
  const [pageNumber, setPageNumber] = useState(1)
  const [pageSize, setPageSize] = useState(25)
  const [loaded, setLoaded] = useState(false)
  const [statusFilter, setStatusFilter] = useState('')
  const [journalFilter, setJournalFilter] = useState('')
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [fetchMs, setFetchMs] = useState<number | null>(null)
  const [loading, setLoading] = useState(true)

  const load = useCallback(() => {
    const started = Date.now()
    setLoading(true)
    setState({ status: 'loading' })
    setLoaded(false)
    fetchCorrections(
      { status: statusFilter || undefined, journalId: journalFilter || undefined },
      { page: pageNumber, pageSize },
    )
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
            title: 'No correction or reversal requests',
            description: 'No requests match these filters. Request one below to correct a journal — the journal itself is never edited.',
          })
        } else {
          setState({ status: 'empty', title: '', description: '' })
        }
      })
      .catch((error: unknown) => {
        setLoading(false)
        setState(stateForError(error))
      })
  }, [statusFilter, journalFilter, pageNumber, pageSize])

  useEffect(() => {
    load()
  }, [load])

  // Request form (E19, maker only) — confirm-gated, one idempotency key per action.
  const [journalId, setJournalId] = useState('')
  const [reason, setReason] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [formState, setFormState] = useState<DataState | null>(null)
  const [formResult, setFormResult] = useState<string | null>(null)

  const submitRequest = () => {
    if (!journalId.trim() || !reason.trim()) {
      setFormState({ status: 'error', message: 'Journal ID and a reason are both required.' })
      return
    }
    setFormState({ status: 'loading' })
    createCorrection({ journalId: journalId.trim(), reason: reason.trim() }, { idempotencyKey: newIdempotencyKey() })
      .then((created) => {
        setFormResult(`Correction request created (ID: ${created.id}). Status: pending approval — approval is Phase A4.`)
        setFormState(null)
        setConfirming(false)
        setJournalId('')
        setReason('')
        load()
      })
      .catch((error: unknown) => {
        setFormState(stateForError(error))
      })
  }

  const hasData = loaded && items.length > 0

  return (
    <>
      <PageHeader
        title="Ledger — corrections & reversals"
        description="Controlled reversal/correction requests with the original journal, reason, maker, approver and compensating journal. No direct edit of a journal, ever."
      />
      <RefreshBar lastUpdated={lastUpdated} fetchMs={fetchMs} loading={loading} onRefresh={load} />

      <Card className="mb-4 border border-line bg-canvas-elevated">
        <Card.Header>
          <Card.Title>Request a correction or reversal (maker only)</Card.Title>
        </Card.Header>
        <Card.Content className="flex flex-col gap-3">
          <Alert>
            <Alert.Indicator />
            <Alert.Content>
              <Alert.Title>Maker only — approval is Phase A4</Alert.Title>
              <Alert.Description>
                This creates a correction request and a pending approval (E19). It never edits the
                journal. Approval — by a different person than the maker — is Phase A4 dual control
                (E22). A fresh Idempotency-Key is generated for each submission.
              </Alert.Description>
            </Alert.Content>
          </Alert>
          <div className="grid gap-3 md:grid-cols-2">
            <label className="flex flex-col gap-1 text-sm text-fg-muted">
              Journal ID
              <Input aria-label="Journal ID" value={journalId} onChange={(e) => setJournalId(e.target.value)} placeholder="journal_…" />
            </label>
            <label className="flex flex-col gap-1 text-sm text-fg-muted">
              Reason
              <Input aria-label="Correction reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why must this journal be corrected?" />
            </label>
          </div>
          {confirming ? (
            <div className="flex flex-col gap-2">
              <p className="text-sm">
                Confirm correction request for journal <span className="font-mono">{journalId}</span>: “{reason}”.
                The journal itself is not changed by this request.
              </p>
              <div className="flex gap-2">
                <Button variant="primary" size="sm" onPress={submitRequest}>Confirm request</Button>
                <Button variant="secondary" size="sm" onPress={() => setConfirming(false)}>Back</Button>
              </div>
            </div>
          ) : (
            <div>
              <Button variant="primary" size="sm" onPress={() => setConfirming(true)}>Review &amp; confirm</Button>
            </div>
          )}
          {formState ? <DataStateView state={formState} /> : null}
          {formResult ? <p className="text-sm text-fg">{formResult}</p> : null}
        </Card.Content>
      </Card>

      <FilterBar>
        <FilterField label="Status">
          <Select
            aria-label="Status filter"
            selectedKey={statusFilter}
            onSelectionChange={(key) => setStatusFilter(key == null ? '' : String(key))}
          >
            <Select.Trigger>
              <Select.Value />
              <Select.Indicator />
            </Select.Trigger>
            <Select.Popover>
              <ListBox>
                {['', 'pending', 'approved', 'rejected', 'expired', 'executed'].map((s) => (
                  <ListBox.Item key={s} id={s}>
                    {s === '' ? 'All statuses' : s}
                  </ListBox.Item>
                ))}
              </ListBox>
            </Select.Popover>
          </Select>
        </FilterField>
        <FilterField label="Journal ID">
          <Input aria-label="Journal ID filter" value={journalFilter} onChange={(e) => setJournalFilter(e.target.value)} />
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
          <Table aria-label="Correction and reversal requests">
            <Table.Content>
            <Table.Header>
              <Table.Column isRowHeader>Request</Table.Column>
              <Table.Column>Original journal</Table.Column>
              <Table.Column>Reason</Table.Column>
              <Table.Column>Maker</Table.Column>
              <Table.Column>Approver</Table.Column>
              <Table.Column>Compensating journal</Table.Column>
              <Table.Column>Status</Table.Column>
              <Table.Column>Created</Table.Column>
            </Table.Header>
            <Table.Body>
              {items.map((row) => (
                <Table.Row key={row.id}>
                  <Table.Cell>
                    <span className="font-mono">{row.id}</span>
                  </Table.Cell>
                  <Table.Cell>
                    <Link className="font-mono text-accent-text underline" to={`/ledger/journals/${encodeURIComponent(row.journalId)}`}>
                      {row.journalId}
                    </Link>
                  </Table.Cell>
                  <Table.Cell>{row.reason}</Table.Cell>
                  <Table.Cell>{row.maker ?? row.makerId ?? '—'}</Table.Cell>
                  <Table.Cell>
                    {row.approver ?? row.approverId ? (
                      row.approver ?? row.approverId
                    ) : (
                      <span className="text-fg-muted">pending approval</span>
                    )}
                  </Table.Cell>
                  <Table.Cell>
                    {row.compensatingJournalId ? (
                      <Link className="font-mono text-accent-text underline" to={`/ledger/journals/${encodeURIComponent(row.compensatingJournalId)}`}>
                        {row.compensatingJournalId}
                      </Link>
                    ) : (
                      '—'
                    )}
                  </Table.Cell>
                  <Table.Cell>
                    {row.status ? <StatusBadge status={row.status} /> : '—'}
                  </Table.Cell>
                  <Table.Cell>{formatLagosTime(row.createdAt) ?? '—'}</Table.Cell>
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
          <p className="mt-4 text-sm text-fg-muted">
            Approval is Phase A4 dual control (E22) — there is no approve button in this phase. A
            request stays “pending approval” until a different authenticated user approves it there.
          </p>
        </>
      ) : null}
    </>
  )
}
