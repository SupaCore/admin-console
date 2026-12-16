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
  resolved: 'success',
  accepted: 'info',
  sandbox: 'info',
  testnet: 'info',
  planned: 'accent',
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
export function statusLabel(status: string): string {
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
