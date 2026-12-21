import { useEffect, useRef, type ReactNode } from 'react'
import { cn } from '../../lib/cn'

/**
 * Ledger detail drawer: right slide-over, hairline header rule,
 * serif title, Esc / scrim close, focus moved in on open and
 * returned on close. Full-screen under 640px.
 */
export function Drawer({
  open,
  title,
  eyebrow,
  onClose,
  children,
  footer,
}: {
  open: boolean
  title: string
  eyebrow?: string
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
}) {
  const panelRef = useRef<HTMLDivElement>(null)
  const returnFocus = useRef<Element | null>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  useEffect(() => {
    if (!open) return
    returnFocus.current = document.activeElement
    panelRef.current?.focus()
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCloseRef.current()
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      if (returnFocus.current instanceof HTMLElement) returnFocus.current.focus()
    }
  }, [open])

  if (!open) return null
  return (
    <div className="fixed inset-0 z-50">
      <button
        type="button"
        aria-label="Close detail"
        className="absolute inset-0 bg-scrim"
        onClick={onClose}
      />
      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="ledger-drawer absolute right-0 top-0 flex h-full w-full flex-col bg-canvas-elevated shadow-[-18px_0_44px_rgba(16,10,36,0.22)] outline-none sm:w-[500px]"
      >
        <div className="border-b-2 border-fg px-5 pb-3 pt-4">
          {eyebrow ? (
            <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-fg-muted">{eyebrow}</p>
          ) : null}
          <div className="flex items-start justify-between gap-3">
            <h2 className="text-[20px] tracking-[-0.01em] font-semibold leading-tight text-fg">{title}</h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="shrink-0 rounded-[var(--radius-control)] border border-line-strong px-2 py-1 text-sm text-fg hover:bg-canvas-subtle"
            >
              ✕
            </button>
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer ? (
          <div className="flex flex-wrap justify-end gap-2 border-t border-line-strong bg-canvas-elevated px-5 py-3">
            {footer}
          </div>
        ) : null}
      </div>
    </div>
  )
}

/** Definition list with hairline rows — the drawer body anatomy. */
export function LedgerDl({ rows }: { rows: Array<{ term: string; value: ReactNode }> }) {
  return (
    <dl className="grid grid-cols-[minmax(96px,150px)_minmax(0,1fr)]">
      {rows.map((row) => (
        <div key={row.term} className="contents">
          <dt className="border-b border-line py-2 text-xs text-fg-muted">{row.term}</dt>
          <dd className="m-0 min-w-0 border-b border-line py-2 font-medium text-fg [overflow-wrap:anywhere]">{row.value}</dd>
        </div>
      ))}
    </dl>
  )
}

export function drawerButtonClass(kind: 'primary' | 'secondary' | 'danger' = 'secondary'): string {
  return cn(
    'rounded-[var(--radius-control)] border px-3.5 py-2 text-[13px] font-semibold transition-colors disabled:cursor-not-allowed disabled:border-line-strong disabled:bg-canvas-subtle disabled:text-fg-muted',
    kind === 'primary' && 'border-accent bg-accent text-accent-fg hover:bg-accent-deep',
    kind === 'secondary' && 'border-line-strong bg-canvas-elevated text-fg hover:bg-canvas-subtle',
    kind === 'danger' && 'border-danger bg-canvas-elevated text-danger-text hover:bg-danger/10',
  )
}
