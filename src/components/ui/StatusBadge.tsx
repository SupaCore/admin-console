import { cn } from '../../lib/cn'
import { statusBadgeVariants, type StatusBadgeVariant } from '../../lib/variants'

/**
 * Semantic status pills (Wave 1): green success, amber pending or
 * warning, red failed or blocked, purple brand/info, grey neutral.
 * The pill always carries text — meaning is never colour alone.
 */
const STATUS_MAP: Record<string, StatusBadgeVariant> = {
  confirmed: 'success',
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
  not_activated: 'neutral',
  under_development: 'accent',
  configured: 'info',
  connected: 'info',
  verified: 'info',
  deprecated: 'neutral',
  retired: 'neutral',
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
  cancelled: 'neutral',
  unknown: 'neutral',
  inactive: 'neutral',
  low: 'neutral',
  closed: 'neutral',
}

export function statusVariantFor(status: string): StatusBadgeVariant {
  const key = status.toLowerCase()
  const direct = STATUS_MAP[key] ?? STATUS_MAP[key.replace(/_+/g, ' ')]
  if (direct) return direct
  // Compound states take the colour of their leading word:
  // PENDING_KYB is pending (amber), IN_REVIEW is in progress.
  const head = key.split(/[_\s-]+/)[0]
  if (head === 'in') return 'warning'
  return STATUS_MAP[head] ?? 'neutral'
}

const STATUS_ACRONYMS = new Set([
  'KYB',
  'KYC',
  'XRPL',
  'API',
  'EMI',
  'PSP',
  'MFI',
  'AML',
  'FX',
  'USD',
  'NGN',
])

/** Human status label: PENDING_KYB → "Pending KYB", never "Pending Kyb". */
const PLAIN_LIFECYCLE: Record<string, string> = {
  PLANNED: 'Planned — not live',
  NOT_ACTIVATED: 'Not activated',
  UNDER_DEVELOPMENT: 'Under development — not live',
  KYB_APPROVED: 'KYB approved — ready to activate',
  PENDING_KYB: 'Pending KYB',
  CHANGES_REQUESTED: 'More information needed',
  INFO_REQUESTED: 'More information needed',
  EDD_REQUIRED: 'Extra checks needed (EDD)',
  APPROVED_SYNC_FAILED: 'KYB approved — sync failed',
}
export function statusLabel(status: string): string {
  const plain = PLAIN_LIFECYCLE[status.trim().toUpperCase().replace(/[\s-]+/g, '_')]
  if (plain) return plain
  return status
    .split(/[_\s-]+/)
    .filter(Boolean)
    .map((word) =>
      STATUS_ACRONYMS.has(word.toUpperCase())
        ? word.toUpperCase()
        : word.charAt(0).toUpperCase() + word.slice(1).toLowerCase(),
    )
    .join(' ')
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
        'inline-flex items-center gap-1.5 rounded-[2px] border px-2 py-0.5 text-[11.5px] font-bold',
        statusBadgeVariants[resolved],
        className,
      )}
    >
      <span aria-hidden className="h-1.5 w-1.5 shrink-0 rounded-full bg-current" />
      {children ?? (status ? statusLabel(status) : status)}
    </span>
  )
}
