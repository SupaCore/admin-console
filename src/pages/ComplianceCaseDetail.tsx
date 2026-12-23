import { useCallback, useEffect, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import {
  DataStateView,
  LedgerDl,
  LedgerSection,
  PageHeader,
  SkeletonTable,
  StatusBadge,
  stateForError,
  type DataState,
} from '../components/ui'
import RefreshBar from '../components/RefreshBar'
import {
  complianceCaseId,
  complianceCaseOpenedAt,
  fetchComplianceCase,
  type ComplianceCase,
} from '../api'
import { formatLagosTime } from '../lib/money'
import { cleanDisplayName } from './kybShared'
import {
  complianceCaseSubjectName,
  complianceCaseTitleText,
  plainComplianceLabel,
} from './complianceShared'

/**
 * Compliance case detail (`/compliance/cases/:caseId`) — the
 * dedicated page behind Compliance → case View (23 Dec defect 1;
 * this was a modal). Full case record: status, subject, people,
 * disposition, screening/alert references, notes, attachments
 * and history. View only — case decisions are made in the
 * Compliance Console.
 */
export default function ComplianceCaseDetail() {
  const { caseId = '' } = useParams()
  const [searchParams] = useSearchParams()
  const institutionId = searchParams.get('institutionId') ?? ''
  const [row, setRow] = useState<ComplianceCase | null>(null)
  const [state, setState] = useState<DataState>({ status: 'loading' })
  const [loading, setLoading] = useState(true)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)

  const load = useCallback(() => {
    setLoading(true)
    setState({ status: 'loading' })
    fetchComplianceCase(caseId)
      .then((result) => {
        setRow(result)
        setState({ status: 'empty', title: '', description: '' })
      })
      .catch((error: unknown) => setState(stateForError(error)))
      .finally(() => {
        setLoading(false)
        setLastUpdated(new Date())
      })
  }, [caseId])

  useEffect(() => {
    load()
  }, [load])

  const title = row ? complianceCaseTitleText(row) : 'Compliance case'
  const backTo = institutionId
    ? `/compliance/institutions/${encodeURIComponent(institutionId)}`
    : '/compliance'
  const backLabel = institutionId ? '← Back to institution compliance' : '← Back to Compliance'
  const statusText = row ? plainComplianceLabel(row.statusLabel, row.status) : undefined

  return (
    <>
      <PageHeader
        title={title}
        breadcrumbs={[
          { label: 'Compliance', href: '/compliance' },
          ...(institutionId
            ? [{ label: 'Institution', href: backTo }]
            : []),
          { label: 'Case' },
        ]}
        actions={
          row && statusText ? (
            <StatusBadge status={row.status ?? statusText}>{statusText}</StatusBadge>
          ) : undefined
        }
      />
      <p className="mb-4">
        <Link className="text-sm font-semibold text-accent-text underline" to={backTo}>
          {backLabel}
        </Link>
      </p>
      <RefreshBar lastUpdated={lastUpdated} fetchMs={null} loading={loading} onRefresh={load} />

      {state.status === 'loading' && !row ? (
        <SkeletonTable cols={2} />
      ) : state.status !== 'loading' && state.status !== 'empty' ? (
        <DataStateView state={state} onRetry={load} />
      ) : null}

      {row ? (
        <>
          <LedgerSection className="mb-4" title={<>Case</>}>
            <LedgerDl
              rows={[
                {
                  term: 'Status',
                  value: statusText ? (
                    <StatusBadge status={row.status ?? statusText}>{statusText}</StatusBadge>
                  ) : (
                    '—'
                  ),
                },
                { term: 'Source', value: plainComplianceLabel(row.sourceLabel, row.source) ?? '—' },
                { term: 'Subject', value: complianceCaseSubjectName(row) },
                ...(row.institutionVerified &&
                cleanDisplayName(row.institutionName, [row.institutionId])
                  ? [
                      {
                        term: 'Institution',
                        value: cleanDisplayName(row.institutionName, [row.institutionId]),
                      },
                    ]
                  : []),
                ...(plainComplianceLabel(row.priorityLabel, row.priority)
                  ? [{ term: 'Priority', value: plainComplianceLabel(row.priorityLabel, row.priority) }]
                  : []),
                { term: 'Assignee', value: row.assignee ?? 'Unassigned' },
                ...(row.openedBy ? [{ term: 'Opened by', value: row.openedBy }] : []),
                { term: 'Opened', value: formatLagosTime(complianceCaseOpenedAt(row)) ?? '—' },
                { term: 'SLA due', value: formatLagosTime(row.slaDueAt) ?? '—' },
                ...(row.escalationLevel
                  ? [{ term: 'Escalation level', value: String(row.escalationLevel) }]
                  : []),
                { term: 'Disposition', value: row.disposition ?? 'No disposition yet' },
                ...(row.dispositionBy ? [{ term: 'Disposition by', value: row.dispositionBy }] : []),
                ...(row.dispositionNote
                  ? [{ term: 'Disposition note', value: row.dispositionNote }]
                  : []),
                ...(row.approvedBy ? [{ term: 'Approved by', value: row.approvedBy }] : []),
                ...(row.screeningRef
                  ? [
                      {
                        term: 'Screening reference',
                        value: <span className="font-mono text-xs">{row.screeningRef}</span>,
                      },
                    ]
                  : []),
                ...(row.screeningOutcome
                  ? [{ term: 'Screening outcome', value: row.screeningOutcome }]
                  : []),
                ...(row.alertRef
                  ? [
                      {
                        term: 'Alert reference',
                        value: <span className="font-mono text-xs">{row.alertRef}</span>,
                      },
                    ]
                  : []),
                {
                  term: 'Reference',
                  value: <span className="font-mono text-xs">{complianceCaseId(row) || '—'}</span>,
                },
              ]}
            />
            <p className="mt-3 text-sm text-fg-muted">
              View only — case decisions are made in the Compliance Console.
              {row.actionsNote ? ` ${row.actionsNote}` : ''}
            </p>
          </LedgerSection>

          <LedgerSection
            className="mb-4"
            title={<>Notes{row.notesCount != null ? ` (${row.notesCount})` : ''}</>}
          >
            {row.notes === undefined ? (
              <p className="text-sm text-fg-muted">Notes were not reported for this case.</p>
            ) : row.notes.length === 0 ? (
              <p className="text-sm text-fg-muted">No notes recorded.</p>
            ) : (
              <ul className="flex flex-col gap-3">
                {row.notes.map((note, index) => (
                  <li key={note.id ?? index} className="text-sm">
                    <span className="block">{note.body ?? '—'}</span>
                    <span className="block text-xs text-fg-muted">
                      {note.author ?? 'Author not reported'}
                      {formatLagosTime(note.at) ? ` · ${formatLagosTime(note.at)}` : ''}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </LedgerSection>

          {row.attachments && row.attachments.length > 0 ? (
            <LedgerSection
              className="mb-4"
              title={<>Attachments ({row.attachmentsCount ?? row.attachments.length})</>}
            >
              <ul className="flex flex-col gap-2 text-sm">
                {row.attachments.map((attachment, index) => (
                  <li key={attachment.id ?? index}>
                    {attachment.name ?? 'Unnamed attachment'}
                    <span className="block text-xs text-fg-muted">
                      {[attachment.mimeType, attachment.uploadedBy, formatLagosTime(attachment.at)]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </li>
                ))}
              </ul>
            </LedgerSection>
          ) : null}

          <LedgerSection className="mb-4" title={<>History</>}>
            {row.history === undefined ? (
              <p className="text-sm text-fg-muted">History was not reported for this case.</p>
            ) : row.history.length === 0 ? (
              <p className="text-sm text-fg-muted">No history recorded.</p>
            ) : (
              <ul className="flex flex-col gap-3">
                {row.history.map((entry, index) => (
                  <li key={index} className="text-sm">
                    <span className="block">
                      {entry.action ?? 'Case updated'}
                      {entry.from || entry.to
                        ? ` — ${entry.from ?? '—'} → ${entry.to ?? '—'}`
                        : ''}
                    </span>
                    <span className="block text-xs text-fg-muted">
                      {entry.actor ?? 'Actor not reported'}
                      {formatLagosTime(entry.at) ? ` · ${formatLagosTime(entry.at)}` : ''}
                      {entry.reason ? ` · ${entry.reason}` : ''}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </LedgerSection>
        </>
      ) : null}
    </>
  )
}
