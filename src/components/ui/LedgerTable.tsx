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
 * region genuinely overflows, at any width. Long unbroken tokens
 * (refs, addresses, JSON-ish detail a page failed to plain-label)
 * wrap inside their cell (`overflow-wrap: anywhere` affects
 * min-content sizing, unlike `break-word`, so one token cannot
 * force the whole table wider), headers wrap instead of clipping,
 * and nowrap badges wrap at their spaces rather than forcing the
 * column wide.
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
          className="ledger-table [overflow-wrap:anywhere] [&_.whitespace-nowrap]:whitespace-normal [&_td]:[overflow-wrap:anywhere] [&_thead_th]:whitespace-normal [&_thead_th]:[overflow-wrap:anywhere]"
          aria-label={label}
        >
          {children}
        </table>
      </div>
    </div>
  )
}
