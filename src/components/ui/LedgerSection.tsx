import type { ReactNode } from 'react'
import { cn } from '../../lib/cn'

/**
 * Ledger section anatomy (master redesign waves 3+): a heavy top rule,
 * serif title, plain description — never a floating rounded card.
 * Every remaining route section (tables, filings, detail panels) uses
 * this instead of HeroUI Card so light/dark, density and hairlines
 * stay identical to Overview/Institutions/Approvals.
 */
export function LedgerSection({
  title,
  eyebrow,
  description,
  actions,
  id,
  className,
  children,
}: {
  title?: ReactNode
  eyebrow?: string
  description?: ReactNode
  actions?: ReactNode
  id?: string
  className?: string
  children: ReactNode
}) {
  return (
    <section id={id} className={cn('mt-6 border-t-2 border-fg pt-3', className)}>
      {title || actions || eyebrow ? (
        <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            {eyebrow ? (
              <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-fg-muted">
                {eyebrow}
              </p>
            ) : null}
            {title ? (
              <h2 className="font-serif text-[19px] font-semibold leading-tight text-fg">{title}</h2>
            ) : null}
            {description ? <p className="mt-1 max-w-3xl text-sm text-fg-muted">{description}</p> : null}
          </div>
          {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
        </div>
      ) : description ? (
        <p className="mb-3 max-w-3xl text-sm text-fg-muted">{description}</p>
      ) : null}
      {children}
    </section>
  )
}

/**
 * Honest planned surface: named, labelled Planned, never shown as a
 * working control and never filled with mock data.
 */
export function PlannedNote({
  title,
  children,
  className,
}: {
  title: string
  children: ReactNode
  className?: string
}) {
  return (
    <div
      className={cn(
        'mt-4 border-l-2 border-accent bg-canvas-subtle px-4 py-3',
        className,
      )}
      role="note"
    >
      <p className="font-mono text-[11px] font-bold uppercase tracking-[0.12em] text-accent-text">
        Planned — not live
      </p>
      <p className="mt-1 text-sm font-semibold text-fg">{title}</p>
      <p className="mt-0.5 max-w-3xl text-sm text-fg-muted">{children}</p>
    </div>
  )
}
