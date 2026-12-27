/**
 * Pending → success/error toast (redesign Wave 1).
 *
 * Every submit shows an optimistic pending toast immediately on click,
 * then the same toast resolves to the server outcome — no stuck
 * spinner, no silent click. Self-contained so Wave 1 pages do not
 * depend on the shell wave's toast wiring; the shell can replace the
 * renderer later without changing call sites.
 */
import type { ToastState } from './usePendingToast'

const KIND_CLASSES: Record<NonNullable<ToastState>['kind'], string> = {
  pending: 'border-warning text-fg',
  success: 'border-success text-fg',
  error: 'border-danger text-fg',
}

const KIND_LABEL: Record<NonNullable<ToastState>['kind'], string> = {
  pending: 'Pending',
  success: 'Done',
  error: 'Failed',
}

export function PendingToast({
  toast,
  onDismiss,
}: {
  toast: ToastState
  onDismiss?: () => void
}) {
  if (!toast) return null
  return (
    <div
      role={toast.kind === 'error' ? 'alert' : 'status'}
      aria-live="polite"
      className={`fixed bottom-4 right-4 z-50 flex max-w-sm items-start gap-3 glass-strong rounded-[var(--radius-panel)] border px-4 py-3 shadow-[var(--shadow)] ${KIND_CLASSES[toast.kind]}`}
    >
      <span className="text-xs font-semibold uppercase tracking-wide">
        {KIND_LABEL[toast.kind]}
      </span>
      <span className="text-sm">{toast.message}</span>
      {onDismiss ? (
        <button
          type="button"
          aria-label="Dismiss notification"
          className="text-sm text-fg-muted"
          onClick={onDismiss}
        >
          ×
        </button>
      ) : null}
    </div>
  )
}
