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

/** Plain label for a raw token; real names/phrases pass through. */
export function plainComplianceText(value?: string | null, fallback = '—'): string {
  const text = value?.trim()
  if (!text) return fallback
  if (/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(text)) return `Name not reported (ref ${text.slice(0, 8)}…)`
  const acronyms: Record<string, string> = { lseg: 'LSEG', trisa: 'TRISA', notabene: 'Notabene', kyb: 'KYB', kyc: 'KYC', aml: 'AML' }
  if (acronyms[text.toLowerCase()]) return acronyms[text.toLowerCase()]
  if (/^[A-Za-z0-9]+(?:[._-][A-Za-z0-9]+)+$/.test(text) || /^[A-Z0-9_]+$/.test(text)) {
    const words = text.toLowerCase().replace(/[._-]+/g, ' ').trim()
    return words ? words.charAt(0).toUpperCase() + words.slice(1) : fallback
  }
  if (/^[a-z][a-z ]*$/.test(text)) return text.charAt(0).toUpperCase() + text.slice(1)
  return text
}
export function shortRef(value?: string | null): string {
  const text = value?.trim()
  if (!text) return '—'
  return text.length > 12 ? `Ref ${text.slice(0, 8)}…` : `Ref ${text}`
}
export function plainPerson(value?: string | null): string {
  const text = value?.trim()
  if (!text) return '—'
  if (text.includes('@')) {
    const local = text.split('@')[0].replace(/[._-]+/g, ' ').trim()
    return local ? local.replace(/\b\w/g, (c) => c.toUpperCase()) : text
  }
  if (/^[A-Za-z0-9]+(?:[-_][A-Za-z0-9]+)+$/.test(text)) return `Name not reported (ref ${text.length > 12 ? `${text.slice(0, 8)}…` : text})`
  return plainComplianceText(text)
}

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
                { term: 'Assignee', value: row.assignee ? plainPerson(row.assignee) : 'Unassigned' },
                ...(row.openedBy ? [{ term: 'Opened by', value: plainPerson(row.openedBy) }] : []),
                { term: 'Opened', value: formatLagosTime(complianceCaseOpenedAt(row)) ?? '—' },
                { term: 'SLA due', value: formatLagosTime(row.slaDueAt) ?? '—' },
                ...(row.escalationLevel
                  ? [{ term: 'Escalation level', value: String(row.escalationLevel) }]
                  : []),
                { term: 'Disposition', value: plainComplianceText(row.disposition, 'No disposition yet') },
                ...(row.dispositionBy ? [{ term: 'Disposition by', value: plainPerson(row.dispositionBy) }] : []),
                ...(row.dispositionNote
                  ? [{ term: 'Disposition note', value: row.dispositionNote }]
                  : []),
                ...(row.approvedBy ? [{ term: 'Approved by', value: plainPerson(row.approvedBy) }] : []),
                ...(row.screeningRef
                  ? [
                      {
                        term: 'Screening reference',
                        value: <span className="font-mono text-xs">{shortRef(row.screeningRef)}</span>,
                      },
                    ]
                  : []),
                ...(row.screeningOutcome
                  ? [{ term: 'Screening outcome', value: plainComplianceText(row.screeningOutcome) }]
                  : []),
                ...(row.alertRef
                  ? [
                      {
                        term: 'Alert reference',
                        value: <span className="font-mono text-xs">{shortRef(row.alertRef)}</span>,
                      },
                    ]
                  : []),
                {
                  term: 'Reference',
                  value: <span className="font-mono text-xs">{shortRef(complianceCaseId(row))}</span>,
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
                      {note.author ? plainPerson(note.author) : 'Author not reported'}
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
                      {[attachment.mimeType ? plainComplianceText(attachment.mimeType.split('/').pop()) : null, attachment.uploadedBy ? plainPerson(attachment.uploadedBy) : null, formatLagosTime(attachment.at)]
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
                      {plainComplianceText(entry.action, 'Case updated')}
                      {entry.from || entry.to
                        ? ` — ${plainComplianceText(entry.from)} → ${plainComplianceText(entry.to)}`
                        : ''}
                    </span>
                    <span className="block text-xs text-fg-muted">
                      {entry.actor ? plainPerson(entry.actor) : 'Actor not reported'}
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
