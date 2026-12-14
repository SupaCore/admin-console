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
  return STATUS_MAP[status.toLowerCase()] ?? 'neutral'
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
        'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-semibold capitalize',
        statusBadgeVariants[resolved],
        className,
      )}
    >
      {children ?? (status ? status.replace(/_+/g, ' ').toLowerCase() : status)}
    </span>
  )
}
