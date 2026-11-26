import { Spinner } from '@heroui/react'

export function LoadingPage({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="flex min-h-[40vh] flex-col items-center justify-center gap-3 text-fg-muted">
      <Spinner color="accent" aria-label={label} />
      <p className="text-sm">{label}</p>
    </div>
  )
}