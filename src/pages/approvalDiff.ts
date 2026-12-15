import type { ApprovalRecord } from '../api'
import { diffFields, type DiffRow } from '../lib/diff'
import { formatMinor } from '../lib/money'

/** Filed parameters as a plain before -> after diff for the checker. */
export function approvalDiff(record: ApprovalRecord): DiffRow[] {
  const payload = record.payload
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return []
  const obj = payload as Record<string, unknown>
  const before =
    obj.before && typeof obj.before === 'object' && !Array.isArray(obj.before)
      ? (obj.before as Record<string, unknown>)
      : obj.current && typeof obj.current === 'object' && !Array.isArray(obj.current)
        ? (obj.current as Record<string, unknown>)
        : null
  const after =
    obj.after && typeof obj.after === 'object' && !Array.isArray(obj.after)
      ? (obj.after as Record<string, unknown>)
      : obj
  const currency =
    typeof obj.currency === 'string'
      ? obj.currency
      : typeof obj.openingLimitCurrency === 'string'
        ? obj.openingLimitCurrency
        : undefined
  const fields = Object.keys(after)
    .filter((key) => !['before', 'current', 'after'].includes(key))
    .map((key) => ({
      key,
      label: key
        .replace(/([a-z])([A-Z])/g, '$1 $2')
        .replace(/[_-]+/g, ' ')
        .replace(/^./, (c) => c.toUpperCase()),
      format: (value: unknown) => {
        if (/minor$/i.test(key) && currency && (typeof value === 'number' || typeof value === 'string')) {
          return formatMinor(value as number, currency) ?? String(value)
        }
        if (value && typeof value === 'object') return JSON.stringify(value)
        return String(value)
      },
    }))
  return diffFields(before, after, fields).map((row) =>
    before ? row : { ...row, before: '— (new)' },
  )
}
