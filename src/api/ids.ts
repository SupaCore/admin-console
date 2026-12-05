/**
 * UUID generation for request tracing and idempotency (BFF contract §2.1).
 *
 * - `newRequestId()` — one per call; sent as `X-Request-ID`.
 * - `newCorrelationId()` — one per user action; sent as `X-Correlation-ID` and
 *   shared across every call that action makes.
 * - `newIdempotencyKey()` — one per SUBMIT, generated inside the submit
 *   handler at the moment of submission; sent as `Idempotency-Key` on
 *   every mutation. A key generated once per component mount and reused
 *   across distinct submissions lets the backend's idempotency dedupe
 *   return the first action's result for a second, distinct action — so
 *   callers must never stash a key in component state. Replaying the
 *   same key returns the original result, never a second effect.
 *
 * Uses `crypto.randomUUID()` where available with a non-cryptographic
 * fallback for older environments. These IDs are traceability, not secrets.
 */

function fallbackUuid(): string {
  const hex = (n: number) => Math.floor(Math.random() * n).toString(16)
  const segment = (length: number) => Array.from({ length }, () => hex(16)).join('')
  return `${segment(8)}-${segment(4)}-4${segment(3)}-${['8', '9', 'a', 'b'][Math.floor(Math.random() * 4)]}${segment(3)}-${segment(12)}`
}

export function newUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return fallbackUuid()
}

/** True when `value` is a UUID (8-4-4-4-12 hex digits, any version, case-insensitive). */
export function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
}

export const newRequestId = newUuid
export const newCorrelationId = newUuid
export const newIdempotencyKey = newUuid
