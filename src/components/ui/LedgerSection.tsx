import type { ReactNode } from 'react'
import { cn } from '../../lib/cn'

/**
 * Panel section (Mercury/Vercel): white panel, hairline border,
 * 8px radius, title + actions row. No descriptive subtitle —
 * `description`/`eyebrow` are accepted for call-site compatibility
 * during Waves B/C and are intentionally not rendered.
 */
export function LedgerSection({
  title,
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
    <section
      id={id}
      className={cn(
        'panel glass mt-6 h-auto min-w-0 self-start rounded-[var(--radius-panel)] border border-line p-4 shadow-[var(--shadow)] first:mt-0 md:p-5',
        className,
      )}
    >
      {title || actions ? (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          {title ? <h2 className="text-base font-semibold leading-tight text-fg">{title}</h2> : <span />}
          {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
        </div>
      ) : null}
      {children}
    </section>
  )
}
