import { useEffect, useRef, type ReactNode } from 'react'

/**
 * Ledger modal: centred, square corners, serif title over a heavy
 * rule, optional step strip for multi-step filings. Esc / scrim
 * close; focus in on open, returned on close.
 */
export function Modal({
  open,
  title,
  eyebrow,
  steps,
  step,
  onClose,
  children,
  footer,
}: {
  open: boolean
  title: string
  eyebrow?: string
  steps?: string[]
  /** 1-based current step, when `steps` is given. */
  step?: number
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
    <div className="fixed inset-0 z-[60] grid place-items-center p-4">
      <button
        type="button"
        aria-label="Close dialog"
        className="absolute inset-0 bg-scrim"
        onClick={onClose}
      />
      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="ledger-modal relative max-h-[92dvh] w-full max-w-[620px] overflow-y-auto rounded-[var(--radius-modal)] bg-canvas-elevated shadow-[0_24px_64px_rgba(16,10,36,0.3)] outline-none"
      >
        <div className="border-b-2 border-fg px-6 pb-3 pt-5">
          {eyebrow ? (
            <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-fg-muted">{eyebrow}</p>
          ) : null}
          <h2 className="text-[20px] tracking-[-0.01em] font-semibold leading-tight text-fg">{title}</h2>
        </div>
        <div className="px-6 py-4">
          {steps && steps.length > 0 ? (
            <ol className="mb-4 flex overflow-hidden rounded-[var(--radius-control)] border border-line-strong" aria-label="Progress">
              {steps.map((label, index) => {
                const current = (step ?? 1) === index + 1
                return (
                  <li
                    key={label}
                    aria-current={current ? 'step' : undefined}
                    className={
                      'flex-1 border-l border-line px-3 py-1.5 text-xs font-semibold first:border-l-0 ' +
                      (current ? 'bg-rail text-white' : 'text-fg-muted')
                    }
                  >
                    {index + 1}. {label}
                  </li>
                )
              })}
            </ol>
          ) : null}
          {children}
        </div>
        {footer ? (
          <div className="flex flex-wrap justify-end gap-2 border-t border-line-strong px-6 py-3.5">
            {footer}
          </div>
        ) : null}
      </div>
    </div>
  )
}
