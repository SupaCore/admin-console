import type { ReactNode } from 'react'
import { cn } from '../../lib/cn'

/** Compact empty message for tables / chart panels (not a full card). */
export function EmptyInline({
  children,
  className,
}: {
  children: ReactNode
  className?: string
}) {
  return (
    <p className={cn('py-8 text-center text-sm text-fg-muted', className)} role="status">
      {children}
    </p>
  )
}
