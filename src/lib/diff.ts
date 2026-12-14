/**
 * Plain-language diff for checker review: compare the current values
 * with the proposed values and list only what changes, with a human
 * label and formatted values. The checker approves this diff — never
 * a raw JSON blob.
 */
export type DiffField = {
  key: string
  label: string
  format?: (value: unknown) => string
}

export type DiffRow = { key: string; label: string; before: string; after: string }

function display(value: unknown, format?: (value: unknown) => string): string {
  if (value === null || value === undefined || value === '') return 'Not set'
  if (format) return format(value)
  if (typeof value === 'boolean') return value ? 'Yes' : 'No'
  return String(value)
}

export function diffFields(
  current: Record<string, unknown> | null | undefined,
  proposed: Record<string, unknown>,
  fields: DiffField[],
): DiffRow[] {
  const rows: DiffRow[] = []
  for (const field of fields) {
    const before = current?.[field.key]
    const after = proposed[field.key]
    if (after === undefined) continue
    if (JSON.stringify(before ?? null) === JSON.stringify(after ?? null)) continue
    rows.push({
      key: field.key,
      label: field.label,
      before: display(before, field.format),
      after: display(after, field.format),
    })
  }
  return rows
}
