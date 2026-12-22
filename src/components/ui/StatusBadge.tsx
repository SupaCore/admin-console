import { cn } from '../../lib/cn'
import { statusBadgeVariants, type StatusBadgeVariant } from '../../lib/variants'
import { canonicalLabel, NOT_LIVE_LABEL } from '../../lib/labels'

/**
 * Semantic status pills (Wave 1): green success, amber pending or
 * warning, red failed or blocked, purple brand/info, grey neutral.
 * The pill always carries text — meaning is never colour alone.
 */
const STATUS_MAP: Record<string, StatusBadgeVariant> = {
  confirmed: 'success',
  matched: 'success',
  variance: 'danger',
  completed: 'success',
  success: 'success',
  executed: 'success',
  delivered: 'success',
  up: 'success',
  live: 'success',
  healthy: 'success',
  active: 'success',
  approved: 'success',
  kyb_approved: 'success',
  waiting: 'warning',
  additional_info_required: 'warning',
  under_review: 'warning',
  pending_approval: 'warning',
  info_requested: 'warning',
  changes_requested: 'warning',
  edd: 'warning',
  edd_required: 'warning',
  approved_sync_failed: 'danger',
  resolved: 'success',
  accepted: 'info',
  sandbox: 'info',
  testnet: 'info',
  planned: 'accent',
  not_activated: 'accent',
  under_development: 'accent',
  configured: 'info',
  connected: 'info',
  verified: 'info',
  deprecated: 'warning',
  retired: 'accent',
  pending: 'warning',
  awaiting: 'warning',
  warning: 'warning',
  paused: 'warning',
  suspended: 'warning',
  degraded: 'warning',
  open: 'warning',
  high: 'warning',
  medium: 'warning',
  reversed: 'warning',
  failed: 'danger',
  critical: 'danger',
  danger: 'danger',
  down: 'danger',
  blocked: 'danger',
  rejected: 'danger',
  expired: 'danger',
  cancelled: 'accent',
  unknown: 'warning',
  'not-deployed': 'info',
  not_deployed: 'info',
  inactive: 'info',
  low: 'info',
  closed: 'accent',
  registered: 'success',
  deregistered: 'danger',
  frozen: 'warning',
  disabled: 'danger',
  enabled: 'success',
  acknowledged: 'info',
  rotation_due: 'warning',
  rotated: 'success',
  not_reported: 'warning',
  sufficient: 'success',
  posted: 'success',
  settled: 'success',
  processing: 'warning',
  initiated: 'warning',
  insufficient: 'danger',
}

export function statusVariantFor(status: string): StatusBadgeVariant {
  const key = status.toLowerCase()
  if (key === 'runs with differences') return 'danger'
  const direct = STATUS_MAP[key] ?? STATUS_MAP[key.replace(/_+/g, ' ')]
  if (direct) return direct
  // Compound states take the colour of their leading word:
  // PENDING_KYB is pending (amber), IN_REVIEW is in progress.
  const head = key.split(/[_\s-]+/)[0]
  if (head === 'in') return 'warning'
  return STATUS_MAP[head] ?? 'neutral'
}

/** Human status label: PENDING_KYB → "Pending KYB", never "Pending Kyb". */
const PLAIN_LIFECYCLE: Record<string, string> = {
  PLANNED: NOT_LIVE_LABEL,
  NOT_ACTIVATED: NOT_LIVE_LABEL,
  UNDER_DEVELOPMENT: NOT_LIVE_LABEL,
  KYB_APPROVED: 'KYB approved',
  PENDING_KYB: 'Pending KYB',
  CHANGES_REQUESTED: 'More information needed',
  INFO_REQUESTED: 'More information needed',
  EDD_REQUIRED: 'Extra checks needed (EDD)',
  APPROVED_SYNC_FAILED: 'KYB approved — sync failed',
  NOT_DEPLOYED: 'Not deployed in staging',
}
export function statusLabel(status: string): string {
  const plain = PLAIN_LIFECYCLE[status.trim().toUpperCase().replace(/[\s-]+/g, '_')]
  if (plain) return plain
  if (status.trim().toLowerCase() === 'unknown') return 'Not reported'
  // Shouting snake-case (ROTATION_DUE, ACTIVE) is a status, not a
  // code: lower it first so canonical casing title-cases words
  // instead of keeping short all-caps words (Rotation DUE).
  // Acronyms/assets still resolve via canonicalLabel's maps.
  const text = status.trim()
  return canonicalLabel(/^[A-Z0-9_\s-]+$/.test(text) ? text.toLowerCase() : text)
}

export function StatusBadge({
  status,
  variant,
  className,
  children,
}: {
  status?: string
  variant?: StatusBadgeVariant
  className?: string
  children?: React.ReactNode
}) {
  const resolved = variant ?? (status ? statusVariantFor(status) : 'neutral')
  return (
    <span
      className={cn(
        'inline-flex max-w-full shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[2px] border px-2 py-0.5 text-[11.5px] font-bold leading-tight',
        statusBadgeVariants[resolved],
        className,
      )}
    >
      <span aria-hidden className="h-1.5 w-1.5 shrink-0 rounded-full bg-current" />
      {children ?? (status ? statusLabel(status) : status)}
    </span>
  )
}
