import { useEffect, useRef, useState, type ReactNode } from 'react'
import { cn } from '../../lib/cn'

/**
 * Dense table (Linear): own scroll region so the sticky header
 * sticks to the region top (top: 0 in index.css) and can never
 * overlap the first data row. Column/cell markup stays with the
 * page; this owns the anatomy.
 *
 * Rewalk23 defect 11: the sideways-scroll hint used to render only
 * below the `sm` breakpoint, yet the 640px-minimum table also
 * overflows narrow desktop columns (sidebar + content), where the
 * clipped columns had no hint at all. The hint — and the keyboard
 * focus stop for the scroll region — now appear only when the
 * region genuinely overflows, at any width. Cells wrap at word
 * boundaries (`overflow-wrap: break-word`, never `anywhere`:
 * anywhere breaks ordinary words mid-word in narrow columns).
 * Only a genuinely unbroken token longer than its column may
 * break, headers wrap instead of clipping, nowrap badges wrap at
 * their spaces, and the last action column stays pinned visible
 * while the rest scrolls (index.css).
 */
export function LedgerTable({
  label,
  children,
  className,
}: {
  label: string
  children: ReactNode
  className?: string
}) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const [scrollable, setScrollable] = useState(false)

  useEffect(() => {
    const region = scrollRef.current
    if (!region) return
    const measure = () =>
      setScrollable(region.scrollWidth > region.clientWidth + 1)
    measure()
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(measure)
      observer.observe(region)
      if (region.firstElementChild) observer.observe(region.firstElementChild)
      return () => observer.disconnect()
    }
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [children])

  return (
    <div className="min-w-0 max-w-full">
      {scrollable ? (
        <p className="mb-1 text-xs text-fg-muted" aria-hidden>
          Scroll sideways to see every column →
        </p>
      ) : null}
      <div
        ref={scrollRef}
        className={cn('table-scroll max-w-full', className)}
        tabIndex={scrollable ? 0 : undefined}
        role="region"
        aria-label={`${label} — scrollable table`}
      >
        <table
          className="ledger-table [overflow-wrap:break-word] [word-break:normal] [&_.whitespace-nowrap]:whitespace-normal [&_td]:[overflow-wrap:break-word] [&_td]:[word-break:normal] [&_thead_th]:whitespace-normal [&_thead_th]:[overflow-wrap:break-word]"
          aria-label={label}
        >
          {children}
        </table>
      </div>
    </div>
  )
}
