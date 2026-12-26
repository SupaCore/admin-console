import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Alert, Button, Input } from '@heroui/react'
import { DataStateView, stateForError, type DataState, LedgerSection } from '../components/ui'
import { BarChart, type ChartBar } from '../components/charts/BarChart'
import { ChartCard } from '../components/charts/ChartCard'
import type { ApprovalRecord } from '../api'
import { plainStatus } from './wave3-helpers'
import { mergeCountsByLabel } from '../lib/dedupe'

/**
 * Wave 3 shared pieces for Corridors / Rails / Network / Reserves / Runs.
 * Plain language, names first, every privileged action reason + confirm,
 * pending state on submit, and an honest receipt: a dual-control filing
 * is "waiting for a second admin", never shown as done.
 */

/**
 * Name first, code as a small secondary reference. The code is
 * shown in full and wraps: truncating a corridor code to its
 * first 8 characters ("NGN-USD-…") hid the part that tells
 * corridors apart, and a hover title is not a label.
 */
export function NameCell({ name, code }: { name: string; code?: string }) {
  return (
    <span>
      <span className="font-medium break-words">{name}</span>
      {code && code !== name ? (
        <span className="block font-mono text-xs text-fg-muted [overflow-wrap:anywhere]">
          {code}
        </span>
      ) : null}
    </span>
  )
}

/** Bar chart from a status/count map — real counts only, sorted desc. */
export function CountsChart({
  title,
  counts,
  hrefFor,
  labelOf,
}: {
  title: string
  description?: string
  counts?: Record<string, number> | null
  hrefFor?: (key: string) => string | undefined
  labelOf?: (key: string) => string
}) {
  const entries = mergeCountsByLabel(counts, (key) => (labelOf ? labelOf(key) : plainStatus(key)))
  const bars: ChartBar[] = entries
    .map(({ key, label, value }) => ({
      label,
      value,
      valueText: String(value),
      href: hrefFor?.(key),
      tone: (() => {
        const k = key.trim().toLowerCase().replace(/[\s-]+/g, '_')
        if (['active', 'live', 'up', 'healthy', 'approved', 'completed', 'confirmed', 'resolved'].includes(k)) return 'success' as const
        if (['down', 'failed', 'rejected', 'blocked', 'expired', 'critical'].includes(k)) return 'danger' as const
        if (['suspended', 'paused', 'pending', 'waiting', 'degraded', 'open'].includes(k)) return 'warning' as const
        if (['configured', 'connected', 'verified', 'sandbox', 'testnet'].includes(k)) return 'info' as const
        if (['deprecated', 'retired', 'cancelled', 'unknown', 'not_activated'].includes(k)) return 'muted' as const
        return 'accent' as const
      })(),
    }))
  return (
    <ChartCard title={title}>
      {bars.length ? (
        <BarChart title={title} bars={bars} />
      ) : (
        <p className="text-sm text-fg-muted">No counts returned yet — nothing to chart.</p>
      )}
    </ChartCard>
  )
}

/** Honest receipt for a dual-control filing. */
export function ApprovalReceipt({
  approval,
  what,
}: {
  approval: ApprovalRecord
  what: string
}) {
  return (
    <Alert>
      <Alert.Indicator />
      <Alert.Content>
        <Alert.Title>Filed — waiting for a second admin</Alert.Title>
        <Alert.Description>
          {what} has not happened yet. Request{' '}
          <span className="font-mono" title={approval.approvalId}>
            {approval.approvalId.length > 12 ? `${approval.approvalId.slice(0, 8)}…` : approval.approvalId}
          </span>{' '}
          is{' '}
          {plainStatus(approval.status)}; a different admin must approve it in{' '}
          <Link className="text-accent underline" to="/approvals">
            Approvals
          </Link>{' '}
          before anything changes.
        </Alert.Description>
      </Alert.Content>
    </Alert>
  )
}

/**
 * Reason + confirm panel for one privileged action. Submit is disabled
 * while pending; errors keep the form filled and say what happened.
 */
export function ReasonAction({
  title,
  description,
  buttonLabel,
  confirmLabel,
  onSubmit,
  children,
  disabledReason,
  onCancel,
}: {
  title: string
  description: string
  buttonLabel: string
  confirmLabel: string
  /** Why submit is disabled (empty/invalid form fields), shown beside it. */
  disabledReason?: string | null
  onCancel?: () => void
  /** Resolve with the receipt to show; throw to show the error. */
  onSubmit: (reason: string) => Promise<ReactNode>
  children?: ReactNode
}) {
  const [reason, setReason] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [pending, setPending] = useState(false)
  const [state, setState] = useState<DataState | null>(null)
  const [receipt, setReceipt] = useState<ReactNode>(null)

  const submit = () => {
    if (!reason.trim()) {
      setState({ status: 'error', message: 'Give a reason — it is written to the audit trail.' })
      return
    }
    setPending(true)
    setState(null)
    onSubmit(reason.trim())
      .then((node) => {
        setReceipt(node)
        setConfirming(false)
        setReason('')
      })
      .catch((error: unknown) => setState(stateForError(error)))
      .finally(() => setPending(false))
  }

  return (
    <LedgerSection title={<>{title}</>}>
<div className="flex flex-col gap-3">
        <p className="text-sm text-fg-muted">{description}</p>
        {children}
        <label className="flex flex-col gap-1 text-sm text-fg-muted">
          Reason (written to the audit trail)
          <Input
            aria-label={`${title} reason`}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Why is this being done?"
          />
        </label>
        {disabledReason && !confirming ? <p className="text-sm text-fg-muted">{disabledReason}</p> : null}
        {confirming ? (
          <div className="flex flex-col gap-2">
            <p className="text-sm">
              Confirm: {confirmLabel} — “{reason}”
            </p>
            <div className="flex gap-2">
              <Button variant="primary" size="sm" isDisabled={pending || !reason.trim() || Boolean(disabledReason)} onPress={submit}>
                {pending ? 'Filing…' : 'Confirm'}
              </Button>
              <Button variant="secondary" size="sm" isDisabled={pending} onPress={() => setConfirming(false)}>
                Back
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap gap-2">
            <Button
              variant="primary"
              size="sm"
              isDisabled={pending || !reason.trim() || Boolean(disabledReason)}
              onPress={() => {
                if (!reason.trim()) {
                  setState({ status: 'error', message: 'Give a reason — it is written to the audit trail.' })
                  return
                }
                setState(null)
                setConfirming(true)
              }}
            >
              {buttonLabel}
            </Button>
            {onCancel ? (
              <Button
                variant="secondary"
                size="sm"
                isDisabled={pending}
                onPress={() => {
                  // Cancel clears the untouched/typed state too, so
                  // reopening never shows a stale error or reason.
                  setReason('')
                  setState(null)
                  setConfirming(false)
                  onCancel()
                }}
              >
                Cancel
              </Button>
            ) : null}
          </div>
        )}
        {state ? <DataStateView state={state} /> : null}
        {receipt}
      </div>
    </LedgerSection>
  )
}

/** Labelled text field for the create/edit forms. */
export function FormField({
  label,
  value,
  onChange,
  placeholder,
  hint,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  placeholder?: string
  hint?: string
}) {
  return (
    <label className="flex flex-col gap-1 text-sm text-fg-muted">
      {label}
      <Input aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} />
      {hint ? <span className="text-xs">{hint}</span> : null}
    </label>
  )
}
