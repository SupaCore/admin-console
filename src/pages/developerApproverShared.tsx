import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '@heroui/react'
import { Modal, StatusBadge } from '../components/ui'
import { useSessionUser } from '../auth/session-context'
import { consoleRoles } from '../auth/roles'
import type { EntitlementStatus, GoLiveStatus } from '../api/developerApprover'

/**
 * Shared pieces for the Admin approver screens (developer go-live,
 * production entitlement, revocation approvals).
 *
 * Founder rule: a role-hidden action must explain the role it needs,
 * never silently vanish. Every control on these screens stays visible;
 * when the signed-in person cannot use it, the reason sits next to it
 * in plain words. The backend re-checks admin + MFA on every call —
 * this is explanation, not enforcement.
 */

export const GO_LIVE_LABELS: Record<GoLiveStatus, string> = {
  pending_review: 'Waiting for a decision',
  approved: 'Approved',
  rejected: 'Rejected',
}

export const ENTITLEMENT_LABELS: Record<EntitlementStatus, string> = {
  none: 'No production access yet',
  entitled: 'Production access granted',
  revoked: 'Production access revoked',
}

export function GoLiveBadge({ status }: { status: GoLiveStatus }) {
  return <StatusBadge status={status === 'pending_review' ? 'pending' : status}>{GO_LIVE_LABELS[status]}</StatusBadge>
}

export function EntitlementBadge({ status }: { status: EntitlementStatus }) {
  const badge = status === 'entitled' ? 'active' : status === 'revoked' ? 'rejected' : 'unknown'
  return <StatusBadge status={badge}>{ENTITLEMENT_LABELS[status]}</StatusBadge>
}

export function KeysBadge({ keys }: { keys: 'locked' | 'unlocked' }) {
  return (
    <StatusBadge status={keys === 'unlocked' ? 'active' : 'unknown'}>
      {keys === 'unlocked' ? 'Production keys unlocked' : 'Production keys locked'}
    </StatusBadge>
  )
}

/** Who may decide, in plain words — always shown, never hidden. */
export function useApproverAuthority(): { canDecide: boolean; reason: string | null } {
  const user = useSessionUser()
  const roles = consoleRoles(user?.roles)
  if (!user) return { canDecide: false, reason: 'Sign in with the SupaCore admin role and your authenticator to decide.' }
  if (!roles.includes('admin')) {
    return {
      canDecide: false,
      reason: `Deciding needs the SupaCore admin role. You are signed in as ${roles.length ? roles.join(', ') : 'a role with no Admin access'}, so these buttons are disabled — ask a SupaCore admin to decide.`,
    }
  }
  if (!user.mfaAtLogin) {
    return {
      canDecide: false,
      reason: 'Deciding needs your authenticator (MFA). Sign in again with your authenticator, then these buttons will work.',
    }
  }
  return { canDecide: true, reason: null }
}

export function RoleNotice() {
  const { canDecide, reason } = useApproverAuthority()
  if (canDecide) {
    return (
      <p className="border border-line bg-canvas-subtle px-3 py-2 text-[13px] text-fg-muted" role="note">
        You are signed in as a SupaCore admin with your authenticator, so you can decide here.
        You cannot decide a request you made yourself — another admin must decide that one.
      </p>
    )
  }
  return (
    <p className="border border-warning/50 bg-warning/10 px-3 py-2 text-[13px] text-fg" role="note">
      {reason}
    </p>
  )
}

/** Tabs between the two approver queues (nested routes, not drawers). */
export function ApproverTabs({ active }: { active: 'go-live' | 'revocation' }) {
  const tab = (href: string, label: string, key: typeof active) => (
    <Link
      key={key}
      to={href}
      aria-current={active === key ? 'page' : undefined}
      className={
        'border-b-2 px-3 py-2 text-sm font-semibold transition-colors ' +
        (active === key
          ? 'border-accent text-accent-text'
          : 'border-transparent text-fg-muted hover:text-fg')
      }
    >
      {label}
    </Link>
  )
  return (
    <nav aria-label="Approver queues" className="mb-4 flex gap-1 border-b border-line">
      {tab('/developer-go-live', 'Go-live requests', 'go-live')}
      {tab('/developer-go-live/revocation-approvals', 'Key revocation approvals', 'revocation')}
    </nav>
  )
}

/**
 * One modal shape for every approver decision: plain consequence,
 * note field (required where the backend requires a reason),
 * inline error, busy state. Reactive refresh is the caller's job
 * after `onConfirm` resolves.
 */
export function DecisionModal({
  open,
  title,
  eyebrow,
  consequence,
  noteLabel,
  noteRequired,
  confirmLabel,
  danger,
  onClose,
  onConfirm,
}: {
  open: boolean
  title: string
  eyebrow: string
  consequence: ReactNode
  noteLabel: string
  noteRequired: boolean
  confirmLabel: string
  danger?: boolean
  onClose: () => void
  onConfirm: (note: string) => Promise<void>
}) {
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const confirm = async () => {
    if (noteRequired && !note.trim()) {
      setError('A reason is required — the institution is told this reason.')
      return
    }
    if (note.trim().length > 2000) {
      setError('The note is too long — 2000 characters maximum.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      await onConfirm(note.trim())
      setNote('')
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That did not go through. Nothing was changed — try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={open}
      title={title}
      eyebrow={eyebrow}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" size="sm" isDisabled={busy} onPress={onClose}>
            Cancel
          </Button>
          <Button
            variant={danger ? 'danger' : 'primary'}
            size="sm"
            isDisabled={busy}
            onPress={() => void confirm()}
          >
            {busy ? 'Working…' : confirmLabel}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3 text-sm text-fg">
        <div>{consequence}</div>
        <label className="flex flex-col gap-1 font-medium">
          {noteLabel}
          {noteRequired ? <span className="text-xs font-normal text-fg-muted">Required. The institution sees this.</span> : null}
          <textarea
            aria-label={noteLabel}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={4}
            maxLength={2100}
            className="w-full border border-line-strong bg-canvas px-3 py-2 text-sm text-fg outline-none focus:border-accent"
            placeholder={noteRequired ? 'Say plainly what must change…' : 'Optional note for the record…'}
          />
        </label>
        {error ? (
          <p role="alert" className="border border-danger/50 bg-danger/10 px-3 py-2 text-[13px]">
            {error}
          </p>
        ) : null}
      </div>
    </Modal>
  )
}
