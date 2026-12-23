import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Alert, Button, Input } from '@heroui/react'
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
  LedgerDl,
  LedgerSection,
  LedgerTable,
  MetricCard,
  Money,
  MetricsRow,
  Modal,
} from '../components/ui'
import { RoleGate } from '../auth/session-context'
import RefreshBar from '../components/RefreshBar'
import {
  createCorrection,
  decideApproval,
  fetchCorrection,
  fetchCorrections,
  newIdempotencyKey,
  type CorrectionRequest,
  type PageInfo,
} from '../api'
import { formatLagosTime } from '../lib/money'
import { plainActor, shortId } from './wave5-plain'
import { summaryCount } from '../lib/summaryCounts'

/**
 * A6 Corrections & reversals (`/ledger/corrections`) — Phase A1.
 *
 * List via E21 `GET /api/v1/admin/ledger/corrections` (original journal,
 * reason, maker, approver, compensating journal). Request form via E19
 * `POST /api/v1/admin/ledger/corrections` (maker only): journalId + reason,
 * confirm-gated, one Idempotency-Key per action. A request never edits the
 * journal — it creates a pending approval.
 *
 * Decision: there is no correction-specific decide endpoint. When a row
 * reports its dual-control approvalId, Approve/Reject here call the same
 * E22 decide endpoint as Approval Detail (confirm modal, reason required,
 * maker cannot approve own — backend enforces). Without an approvalId the
 * row links to the Approvals queue instead of guessing one.
 * Duplicate filings (same journal, reason, maker, status) are grouped
 * visually with a count and first/last filed time; no data is deleted.
 * The users endpoint reports IDs/roles only, no names, so an unnamed maker
 * is labelled by ID honestly.
 */
export default function LedgerCorrections() {
  const { id: detailId } = useParams<{ id: string }>()
  const [detailRow, setDetailRow] = useState<CorrectionRequest | null>(null)
  const [detailError, setDetailError] = useState('')
  useEffect(() => {
    if (!detailId) { setDetailRow(null); return }
    let cancelled = false
    fetchCorrection(detailId)
      .then((row) => { if (!cancelled) { setDetailRow(row); setDetailError('') } })
      .catch(() => { if (!cancelled) setDetailError('Detail could not be loaded.') })
    return () => { cancelled = true }
  }, [detailId])
  const [state, setState] = useState<DataState>({ status: 'loading' })
  const [items, setItems] = useState<CorrectionRequest[]>([])
  const [statusTotals, setStatusTotals] = useState<{ pending: number; approved: number } | null>(null)
  const [page, setPage] = useState<PageInfo>({ page: 1, pageSize: 25, totalItems: 0, totalPages: 0 })
  const [pageNumber, setPageNumber] = useState(1)
  const [pageSize, setPageSize] = useState(25)
  const [loaded, setLoaded] = useState(false)
  const [statusFilter, setStatusFilter] = useState('')
  const [journalFilter, setJournalFilter] = useState('')
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [fetchMs, setFetchMs] = useState<number | null>(null)
  const [loading, setLoading] = useState(true)

  // Latest-request guard + one quiet retry on a transient
  // unavailable (23 Dec defect 5): the page flashed "Service
  // unavailable" and then loaded — a stale/cold first answer was
  // rendered as the state while the real answer was still coming.
  // Now the skeleton (or the data already on screen) stays up
  // through the retry, a stale response can never overwrite a
  // newer one, and "unavailable" only shows when the retry also
  // fails.
  const loadSeq = useRef(0)
  const loadedOnce = useRef(false)
  const load = useCallback(() => {
    const seq = ++loadSeq.current
    const started = Date.now()
    setLoading(true)
    setState({ status: 'loading' })
    if (!loadedOnce.current) setLoaded(false)
    const attempt = (isRetry: boolean) => {
      fetchCorrections(
        { status: statusFilter || undefined, journalId: journalFilter || undefined },
        { page: pageNumber, pageSize },
      )
        .then((result) => {
          if (loadSeq.current !== seq) return
          loadedOnce.current = true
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
          if (loadSeq.current !== seq) return
          const nextState = stateForError(error)
          if (!isRetry && nextState.status === 'unavailable') {
            window.setTimeout(() => {
              if (loadSeq.current === seq) attempt(true)
            }, 600)
            return
          }
          setLoading(false)
          setState(nextState)
        })
    }
    attempt(false)
  }, [statusFilter, journalFilter, pageNumber, pageSize])

  useEffect(() => {
    load()
  }, [load])

  // Full-set pending/approved counts: the list summary's byStatus
  // is page-derived in the backend today, so read each status
  // list's own total (meta.summary.total / page total) instead.
  useEffect(() => {
    let cancelled = false
    setStatusTotals(null)
    const countFor = (status: string) =>
      fetchCorrections(
        { status, journalId: journalFilter || undefined },
        { page: 1, pageSize: 1 },
      ).then((result) => summaryCount(result.meta?.summary, 'total') ?? result.page.totalItems)
    Promise.all([countFor('pending'), countFor('approved')])
      .then(([pending, approved]) => {
        if (!cancelled) setStatusTotals({ pending, approved })
      })
      .catch(() => {
        if (!cancelled) setStatusTotals(null)
      })
    return () => {
      cancelled = true
    }
  }, [journalFilter, items])

  // Request form (E19, maker only) — confirm-gated, one idempotency key per action.
  const [journalId, setJournalId] = useState('')
  const [reason, setReason] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [formState, setFormState] = useState<DataState | null>(null)
  const [formResult, setFormResult] = useState<string | null>(null)
  const [showForm, setShowForm] = useState(false)
  const [search, setSearch] = useState('')
  const [deciding, setDeciding] = useState<{ row: CorrectionRequest; decision: 'approve' | 'reject' } | null>(null)
  const [decisionReason, setDecisionReason] = useState('')
  const [decisionBusy, setDecisionBusy] = useState(false)
  const [decisionError, setDecisionError] = useState('')
  const [decisionResult, setDecisionResult] = useState('')

  const submitDecision = () => {
    if (!deciding?.row.approvalId || decisionBusy) return
    if (!decisionReason.trim()) {
      setDecisionError('A reason is required to approve or reject.')
      return
    }
    setDecisionBusy(true)
    setDecisionError('')
    decideApproval(deciding.row.approvalId, deciding.decision, decisionReason.trim(), {
      idempotencyKey: newIdempotencyKey(),
    })
      .then((updated) => {
        setDecisionResult(
          `Correction request ${shortId(deciding.row.id)} ${updated.status.toLowerCase()}` +
            (updated.executeError ? ` — running it failed: ${updated.executeError}` : '') +
            '.',
        )
        setDeciding(null)
        setDecisionReason('')
        load()
      })
      .catch((error: unknown) => {
        const state = stateForError(error)
        setDecisionError('message' in state && state.message ? state.message : 'The decision could not be recorded. Nothing was decided.')
      })
      .finally(() => setDecisionBusy(false))
  }

  const submitRequest = () => {
    if (!journalId.trim() || !reason.trim()) {
      setFormState({ status: 'error', message: 'Journal ID and a reason are both required.' })
      return
    }
    setFormState({ status: 'loading' })
    createCorrection({ journalId: journalId.trim(), reason: reason.trim() }, { idempotencyKey: newIdempotencyKey() })
      .then((created) => {
        setFormResult(`Correction request created (ID: ${created.id}). Status: pending approval by a different person.`)
        setShowForm(false)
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

  const visibleItems = items.filter((row) => {
    const needle = search.trim().toLowerCase()
    if (!needle) return true
    return [row.reason, row.maker ?? '', row.makerId ?? '', row.status ?? '', row.journalId, row.id]
      .join(' ')
      .toLowerCase()
      .includes(needle)
  })
  const groups = (() => {
    const byKey = new Map<string, CorrectionRequest[]>()
    for (const row of visibleItems) {
      const key = [
        row.journalId,
        row.reason.trim().toLowerCase(),
        (row.makerId ?? row.maker ?? '').toLowerCase(),
        (row.status ?? '').toLowerCase(),
        row.compensatingJournalId ?? '',
      ].join('|')
      byKey.set(key, [...(byKey.get(key) ?? []), row])
    }
    return [...byKey.values()].map((rows) => {
      const times = rows.map((r) => r.createdAt).filter((t): t is string => Boolean(t)).sort()
      return { rows, row: rows[0], first: times[0], last: times[times.length - 1] }
    })
  })()
  const hasData = loaded && items.length > 0

  return (
    <>
      <PageHeader
        title="Ledger — corrections & reversals"
        actions={
          <RoleGate action="mutate">
            <Button variant="primary" size="sm" onPress={() => setShowForm(true)}>
              Request a correction
            </Button>
          </RoleGate>
        }
      />
      <RefreshBar lastUpdated={lastUpdated} fetchMs={fetchMs} loading={loading} onRefresh={load} />

      {showForm ? (
      <Modal open title="Request a correction or reversal (maker only)" eyebrow="Dual-control filing" onClose={() => setShowForm(false)}>
<div className="flex flex-col gap-3">
          <Alert>
            <Alert.Indicator />
            <Alert.Content>
              <Alert.Title>Maker only — a different person approves</Alert.Title>
              <Alert.Description>
                This creates a correction request and a pending approval. It never edits the
                journal. Approval is by a different person than the maker.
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
        </div>
      </Modal>
      ) : null}
      {formResult ? <p className="mb-4 text-sm text-fg">{formResult}</p> : null}
      {decisionResult ? <p className="mb-4 text-sm text-fg" role="status">{decisionResult}</p> : null}
      {loaded ? (
        <MetricsRow>
          <MetricCard label="Requests matching" value={page.totalItems} hint="All pages" />
          <MetricCard
            label="Pending"
            value={statusTotals ? statusTotals.pending : items.filter((r) => (r.status ?? '').toLowerCase() === 'pending').length}
            hint={statusTotals ? 'All pages' : 'On this page'}
          />
          <MetricCard
            label="Approved"
            value={statusTotals ? statusTotals.approved : items.filter((r) => (r.status ?? '').toLowerCase() === 'approved').length}
            hint={statusTotals ? 'All pages' : 'On this page'}
          />
          <MetricCard label="On this page" value={items.length} />
        </MetricsRow>
      ) : null}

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
        <FilterField label="Search reason or maker ID">
          <Input aria-label="Search corrections" placeholder="Reason or maker ID" value={search} onChange={(e) => setSearch(e.target.value)} />
        </FilterField>
        <FilterField label="Journal reference">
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

      {detailId && loaded ? (() => {
        const row = detailRow ?? items.find((r) => r.id === detailId)
        return (
          <LedgerSection className="mb-6" title={<>Correction detail</>} actions={<Link className="text-sm font-semibold text-accent-text underline" to="/ledger/corrections">Back to corrections</Link>}>
            {row ? (
              <LedgerDl rows={[
                { term: 'Reason', value: <span className="whitespace-pre-wrap break-words">{row.reason}</span> },
                { term: 'Status', value: row.status ? <StatusBadge status={row.status} /> : '—' },
                { term: 'Original journal', value: <Link className="font-mono text-accent-text underline" to={`/ledger/journals/${encodeURIComponent(row.journalId)}`}>{shortId(row.journalId)}</Link> },
                { term: 'Maker', value: row.maker ? plainActor(row.maker) : row.makerId ? plainActor(row.makerId) : 'Maker not reported' },
                { term: 'Filed', value: formatLagosTime(row.createdAt) ?? '—' },
                { term: 'Reference', value: <span className="font-mono text-xs">{row.id}</span> },
              ]} />
            ) : (
              <><p className="text-sm text-fg-muted">{detailError || 'Loading correction detail…'}</p><p className="text-sm text-fg-muted">This correction is not on the current page of results. <Link className="font-semibold text-accent-text underline" to="/ledger/corrections">Open the corrections list</Link> and search by its reason or maker.</p></>
            )}
          </LedgerSection>
        )
      })() : null}
      {hasData ? (
        <>
          <div >
          <LedgerTable label="Correction and reversal requests">
            <thead>
<tr>
              <th scope="col">Request</th>
              <th scope="col">Original journal</th>
              <th scope="col">Reason</th>
              <th scope="col">Maker</th>
              <th scope="col">Approver</th>
              <th scope="col">Amount / account impact</th>
              <th scope="col">Compensating journal</th>
              <th scope="col">Status</th>
              <th scope="col">Filed</th>
              <th scope="col">Action</th>
            </tr>
</thead>
            <tbody>
              {groups.map(({ rows, row, first, last }) => {
                const pending = (row.status ?? '').toLowerCase() === 'pending'
                const approver = row.approver ?? row.approverId
                const hasImpact =
                  row.amountMinor != null || row.debitMinor != null || row.creditMinor != null || row.accountId
                return (
                <tr key={row.id}>
                  <td>
                    <span className="font-mono" title={rows.map((r) => r.id).join(', ')}>{shortId(row.id)}</span>
                    {rows.length > 1 ? (
                      <span className="block text-xs font-semibold text-fg-muted">
                        {rows.length} duplicate filings grouped
                      </span>
                    ) : null}
                  </td>
                  <td>
                    <Link className="font-mono text-accent-text underline" title={row.journalId} to={`/ledger/journals/${encodeURIComponent(row.journalId)}`}>
                      {shortId(row.journalId)}
                    </Link>
                  </td>
<td className="max-w-[16rem]"><span className="block truncate" title={row.reason}>{row.reason}</span><Link className="text-xs font-semibold text-accent-text underline" to={row.detailRoute?.startsWith('/ledger/corrections') ? row.detailRoute : `/ledger/corrections/${encodeURIComponent(row.id)}`}>View detail</Link></td>
                  <td>
                    {row.maker ? plainActor(row.maker) : row.makerId ? plainActor(row.makerId) : 'Maker not reported'}
                  </td>
                  <td>
                    {approver ? (
                      <span title={row.approverId ?? undefined}>{plainActor(approver)}</span>
                    ) : pending ? (
                      <span className="text-fg-muted">Awaiting approver</span>
                    ) : (
                      <span className="text-fg-muted">Approver not reported</span>
                    )}
                  </td>
                  <td>
                    {hasImpact ? (
                      <span className="flex flex-col gap-0.5">
                        {row.amountMinor != null ? (
                          <Money amountMinor={row.amountMinor} currency={row.currency ?? undefined} />
                        ) : null}
                        {row.debitMinor != null ? (
                          <span>Debit <Money amountMinor={row.debitMinor} currency={row.currency ?? undefined} /></span>
                        ) : null}
                        {row.creditMinor != null ? (
                          <span>Credit <Money amountMinor={row.creditMinor} currency={row.currency ?? undefined} /></span>
                        ) : null}
                        {row.accountId ? (
                          <Link
                            className="font-mono text-xs text-accent-text underline"
                            title={row.accountId}
                            to={`/ledger?accountId=${encodeURIComponent(row.accountId)}`}
                          >
                            account {shortId(row.accountId)}
                          </Link>
                        ) : null}
                      </span>
                    ) : (
                      <span className="text-fg-muted">
                        Not reported —{' '}
                        <Link className="text-accent-text underline" to={`/ledger/journals/${encodeURIComponent(row.journalId)}`}>
                          open journal
                        </Link>
                      </span>
                    )}
                  </td>
                  <td>
                    {row.compensatingJournalId ? (
                      <Link className="font-mono text-accent-text underline" title={row.compensatingJournalId} to={`/ledger/journals/${encodeURIComponent(row.compensatingJournalId)}`}>
                        {shortId(row.compensatingJournalId)}
                      </Link>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td>
                    {row.status ? <StatusBadge status={row.status} /> : '—'}
                  </td>
                  <td>
                    {rows.length > 1 && first && last && first !== last ? (
                      <>
                        {formatLagosTime(first) ?? '—'}
                        <span className="block text-xs text-fg-muted">to {formatLagosTime(last) ?? '—'}</span>
                      </>
                    ) : (
                      formatLagosTime(row.createdAt) ?? '—'
                    )}
                  </td>
                  <td>
                    {pending && rows.length === 1 && row.approvalId ? (
                      <RoleGate action="decideApproval">
                        <span className="flex flex-wrap gap-2">
                          <Button variant="primary" size="sm" onPress={() => { setDeciding({ row, decision: 'approve' }); setDecisionError('') }}>
                            Approve
                          </Button>
                          <Button variant="secondary" size="sm" onPress={() => { setDeciding({ row, decision: 'reject' }); setDecisionError('') }}>
                            Reject
                          </Button>
                        </span>
                      </RoleGate>
                    ) : pending && row.approvalId ? (
                      <Link
                        className="text-sm font-semibold text-accent-text underline"
                        to={`/approvals/${encodeURIComponent(row.approvalId)}`}
                      >
                        Decide in Approvals
                      </Link>
                    ) : pending ? (
                      <span className="text-sm text-fg-muted">
                        No approval reference reported for this request, so it cannot be opened
                        directly.{' '}
                        <Link className="font-semibold text-accent-text underline" to="/approvals">
                          Search the Approvals queue
                        </Link>{' '}
                        by journal reference {shortId(row.journalId)}.
                      </span>
                    ) : (
                      <span className="text-fg-muted">Decided</span>
                    )}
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
          <p className="mt-4 text-sm text-fg-muted">
            A pending request needs a different person than its maker to decide it. Rows that
            report their approval can be decided here or opened directly in Approvals; rows
            without an approval reference say so instead of linking to a dead end.
            Duplicate filings are grouped for reading only — every request still exists.
          </p>
        </>
      ) : null}
      {deciding ? (
        <Modal
          open
          title={deciding.decision === 'approve' ? 'Approve ledger correction' : 'Reject ledger correction'}
          eyebrow="Dual control"
          onClose={() => { if (!decisionBusy) setDeciding(null) }}
          footer={
            <>
              <Button variant="secondary" size="sm" isDisabled={decisionBusy} onPress={() => setDeciding(null)}>
                Cancel
              </Button>
              <Button variant="primary" size="sm" isDisabled={decisionBusy} onPress={submitDecision}>
                {decisionBusy ? 'Recording…' : deciding.decision === 'approve' ? 'Confirm approval' : 'Confirm rejection'}
              </Button>
            </>
          }
        >
          <div className="flex flex-col gap-3">
            <p className="text-sm">
              {deciding.decision === 'approve' ? 'Approve' : 'Reject'} the correction of journal{' '}
              <span className="font-mono">{shortId(deciding.row.journalId)}</span> — “{deciding.row.reason}”
              {deciding.decision === 'approve'
                ? ' Approving runs the compensating journal; the original journal is never edited.'
                : ' Rejecting leaves the original journal as it stands.'}
              {' '}You cannot approve a request you filed yourself.
            </p>
            <label className="flex flex-col gap-1 text-sm text-fg-muted">
              Decision reason (required)
              <Input
                aria-label="Decision reason"
                value={decisionReason}
                onChange={(e) => setDecisionReason(e.target.value)}
                placeholder="Why approve or reject?"
              />
            </label>
            {decisionError ? (
              <p className="text-sm text-danger-text" role="alert">{decisionError}</p>
            ) : null}
          </div>
        </Modal>
      ) : null}
    </>
  )
}
