import { cn } from '../../lib/cn'
import { statusBadgeVariants, type StatusBadgeVariant } from '../../lib/variants'

const STATUS_MAP: Record<string, StatusBadgeVariant> = {
  confirmed: 'success',
  success: 'success',
  up: 'success',
  healthy: 'success',
  active: 'success',
  approved: 'success',
  accepted: 'info',
  pending: 'warning',
  warning: 'warning',
  paused: 'warning',
  degraded: 'warning',
  failed: 'danger',
  danger: 'danger',
  down: 'danger',
  rejected: 'danger',
  cancelled: 'neutral',
  reversed: 'warning',
  unknown: 'neutral',
  inactive: 'neutral',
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
        'inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium capitalize',
        statusBadgeVariants[resolved],
        className,
      )}
    >
      {children ?? status}
    </span>
  )
}
