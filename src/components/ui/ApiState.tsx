import type { ReactNode } from 'react'
import { Button } from '@heroui/react'
import { LedgerSection } from './LedgerSection'
import { LoadingPage } from './LoadingPage'
import type { DataState } from './dataState'

/**
 * Components for the data states every Admin data screen handles (BFF
 * contract §2.4, ProdGrade spec §3 bar 9). The state type and the
 * error-to-state mapping live in `./dataState` (this file exports components
 * only). A 403 shows a plain message and no data — never a partial list.
 * A missing backend shows an honest unavailable state, never a
 * fabricated number.
 */

function StateCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <LedgerSection className="max-w-2xl" title={title}>
      <div className="flex flex-col gap-4">{children}</div>
    </LedgerSection>
  )
}

function RequestIdNote({ requestId }: { requestId?: string | null }) {
  if (!requestId) return null
  return (
    <p className="text-xs text-fg-muted">
      Request ID: <span className="font-mono">{requestId}</span> — quote this when reporting the failure.
    </p>
  )
}

export function LoadingState({ label = 'Loading…' }: { label?: string }) {
  return <LoadingPage label={label} />
}

export function EmptyState({ title, description, action }: { title: string; description: string; action?: ReactNode }) {
  return (
    <StateCard title={title}>
      <p className="text-sm text-fg-muted">{description}</p>
      {action}
    </StateCard>
  )
}

export function ErrorState({ message, onRetry, requestId }: { message: string; onRetry?: () => void; requestId?: string | null }) {
  return (
    <StateCard title="Something went wrong">
      <p className="text-sm text-fg-muted">{message}</p>
      <RequestIdNote requestId={requestId} />
      {onRetry ? (
        <div>
          <Button variant="secondary" size="sm" onPress={onRetry}>
            Retry
          </Button>
        </div>
      ) : null}
    </StateCard>
  )
}

export function ForbiddenState({ message }: { message?: string }) {
  return (
    <StateCard title="Access denied">
      <p className="text-sm text-fg-muted">
        {message ?? 'Admin Console requires the admin role.'}
      </p>
    </StateCard>
  )
}

export function NotFoundState({ message }: { message?: string }) {
  return (
    <StateCard title="Not found">
      <p className="text-sm text-fg-muted">
        {message ?? 'The requested record does not exist, or you do not have the role to see it.'}
      </p>
    </StateCard>
  )
}

export function ServiceUnavailableState({ detail, onRetry, requestId }: { detail: string; onRetry?: () => void; requestId?: string | null }) {
  return (
    <StateCard title="Service unavailable">
      <p className="text-sm text-fg-muted">{detail}</p>
      <RequestIdNote requestId={requestId} />
      {onRetry ? (
        <div>
          <Button variant="secondary" size="sm" onPress={onRetry}>
            Retry
          </Button>
        </div>
      ) : null}
    </StateCard>
  )
}

export function NotConfiguredState({ message }: { message: string }) {
  return (
    <StateCard title="Admin API not configured">
      <p className="text-sm text-fg-muted">{message}</p>
    </StateCard>
  )
}

/** Render a `DataState` with the matching component. */
export function DataStateView({ state, onRetry }: { state: DataState; onRetry?: () => void }) {
  switch (state.status) {
    case 'loading':
      return <LoadingState />
    case 'empty':
      return <EmptyState title={state.title} description={state.description} action={state.action} />
    case 'error':
      return <ErrorState message={state.message} onRetry={onRetry ?? state.onRetry} requestId={state.requestId} />
    case 'forbidden':
      return <ForbiddenState message={state.message} />
    case 'not-found':
      return <NotFoundState message={state.message} />
    case 'unavailable':
      return <ServiceUnavailableState detail={state.detail} onRetry={onRetry ?? state.onRetry} requestId={state.requestId} />
    case 'not-configured':
      return <NotConfiguredState message={state.message} />
  }
}
