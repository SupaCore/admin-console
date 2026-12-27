import { useState } from 'react'
import { cn } from '../../lib/cn'

/**
 * Short reference with copy (acceptance re-walk 22 Dec 2026).
 *
 * Lists and banners show a short ref (`3ebc7f73…`), never a full
 * UUID. The full ID stays available two ways: the title tooltip,
 * and the Copy button, which copies the full value. Detail /
 * advanced panels may still show the full ID in a labelled field.
 */
export function shortRef(id: string | null | undefined): string {
  const clean = (id ?? '').trim()
  if (!clean) return '—'
  return clean.length > 12 ? `${clean.slice(0, 8)}…` : clean
}

export function CopyableRef({
  id,
  label = 'reference',
  className,
}: {
  id: string | null | undefined
  /** What the ID identifies, for the copy button's accessible name. */
  label?: string
  className?: string
}) {
  const [copied, setCopied] = useState(false)
  const clean = (id ?? '').trim()
  if (!clean) return <span className={className}>—</span>
  const copy = () => {
    const done = () => {
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    }
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(clean).then(done).catch(() => undefined)
    }
  }
  return (
    <span className={cn('inline-flex items-center gap-1', className)}>
      <span className="text-xs" title={clean}>
        {shortRef(clean)}
      </span>
      <button
        type="button"
        onClick={copy}
        aria-label={`Copy full ${label}`}
        className="rounded-[var(--radius-control)] px-1 text-caption font-medium text-fg-muted underline-offset-2 hover:text-fg hover:underline"
      >
        {copied ? 'Copied' : 'Copy'}
      </button>
    </span>
  )
}
