import { cn } from '../../lib/cn'

export type SectionTab = {
  id: string
  label: string
  count?: number
}

/**
 * In-page section tabs for megapages (Treasury, Alerts, Oncall, Events, Users).
 * Controlled — parent owns active tab state (and may sync to URL hash/search).
 */
export function SectionTabs({
  tabs,
  activeId,
  onChange,
  className,
}: {
  tabs: SectionTab[]
  activeId: string
  onChange: (id: string) => void
  className?: string
}) {
  return (
    <div
      role="tablist"
      aria-label="Page sections"
      className={cn('mb-4 flex gap-1 overflow-x-auto border-b border-line', className)}
    >
      {tabs.map((tab) => {
        const active = tab.id === activeId
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={active}
            id={`section-tab-${tab.id}`}
            onClick={() => onChange(tab.id)}
            className={cn(
              'relative shrink-0 px-3 py-2.5 text-sm font-medium transition-colors',
              active ? 'text-fg' : 'text-fg-muted hover:text-fg',
            )}
          >
            {tab.label}
            {tab.count !== undefined ? (
              <span className="ml-1.5 tabular-nums text-fg-muted">({tab.count.toLocaleString('en-GB')})</span>
            ) : null}
            {active ? (
              <span className="absolute inset-x-0 -bottom-px h-0.5 bg-accent" aria-hidden />
            ) : null}
          </button>
        )
      })}
    </div>
  )
}
