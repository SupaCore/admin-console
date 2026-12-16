import type { ReactNode } from 'react'
import { isApiError } from '../../api'

/**
 * Data states every Admin data screen handles (BFF contract §2.4, ProdGrade
 * spec §3 bar 9): loading, empty (with a next action), error (backend
 * message + retry), 403, 404, service-unavailable. No blank screen, no
 * infinite spinner, no fake zero.
 *
 * `stateForError` maps a thrown value to the state to render; pages render
 * the matching component from `./ApiState`. A 403 shows a plain message and
 * no data — never a partial list. A missing backend shows "unavailable —
 * backend not ready", never a fabricated number.
 */
export type DataState =
  | { status: 'loading' }
  | { status: 'empty'; title: string; description: string; action?: ReactNode }
  | { status: 'error'; message: string; onRetry?: () => void; requestId?: string | null }
  | { status: 'forbidden'; message?: string }
  | { status: 'not-found'; message?: string }
  | { status: 'unavailable'; detail: string; onRetry?: () => void; requestId?: string | null }
  | { status: 'not-configured'; message: string }

/** Strip raw UUIDs from backend messages before operators see them. */
export function plainErrorMessage(message: string): string {
  return message
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, 'another institution')
    .replace(/\s+/g, ' ')
    .trim()
}

export function stateForError(error: unknown): DataState {
  if (isApiError(error)) {
    switch (error.kind) {
      case 'config':
        return { status: 'not-configured', message: plainErrorMessage(error.message) }
      case 'unauthorized':
        // 401 `missing claims` / `session expired`: no session, or the
        // session expired. The client normally redirects to `/login`
        // before page code sees the 401 (B-03); reaching this state means
        // the redirect did not fire (e.g. the session probe itself).
        // Show the unavailable state with a sign-in action, never a loop.
        return {
          status: 'unavailable',
          detail:
            'No admin session exists, or the session expired. Sign in again to continue.',
          requestId: error.requestId,
        }
      case 'forbidden':
        return { status: 'forbidden', message: plainErrorMessage(error.message) }
      case 'not-found':
        return { status: 'not-found', message: plainErrorMessage(error.message) }
      case 'network':
      case 'service-unavailable':
        return {
          status: 'unavailable',
          detail:
            'The Admin API (api-gateway) could not be reached or reported itself unavailable. The data is unknown — it is not zero.' +
            (error.message && !/service unavailable/i.test(error.message)
              ? ` Backend said: ${plainErrorMessage(error.message)}`
              : ''),
          requestId: error.requestId,
        }
      default:
        return { status: 'error', message: plainErrorMessage(error.message), requestId: error.requestId }
    }
  }
  return {
    status: 'error',
    message: error instanceof Error ? plainErrorMessage(error.message) : 'An unexpected error occurred.',
  }
}
