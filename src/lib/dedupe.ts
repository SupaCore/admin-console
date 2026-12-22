/**
 * Display dedupe helpers (acceptance re-walk 22 Dec 2026).
 *
 * Several list endpoints have returned the same record twice
 * (join fan-out), and the console rendered both rows. The backend
 * fix is tracked separately; the UI must never show the same
 * record twice in the meantime. Dedupe is by identity only —
 * rows without an id are always kept, and distinct records that
 * merely look alike are never merged or summed here.
 */

/** Keep the first row per non-empty identity key; id-less rows stay. */
export function dedupeBy<T>(
  rows: readonly T[] | null | undefined,
  keyOf: (row: T) => string | null | undefined,
): T[] {
  const seen = new Set<string>()
  const out: T[] = []
  for (const row of rows ?? []) {
    const key = keyOf(row)?.trim()
    if (key) {
      if (seen.has(key)) continue
      seen.add(key)
    }
    out.push(row)
  }
  return out
}

/** Drop rows that are exact duplicates on every given field. */
export function dedupeExact<T>(
  rows: readonly T[] | null | undefined,
  fieldsOf: (row: T) => readonly unknown[],
): T[] {
  return dedupeBy(rows, (row) => JSON.stringify(fieldsOf(row)))
}

/**
 * Merge grouped counts whose plain labels collide (e.g. backend
 * synonyms `matched` + `completed` both labelled "Matched", or
 * `planned` + `not_activated` both "Planned — not live") so a
 * chart never shows two slices with the same label. The first
 * raw key wins for links/filters.
 */
export function mergeCountsByLabel(
  counts: Record<string, number> | null | undefined,
  labelOf: (key: string) => string,
): Array<{ key: string; label: string; value: number }> {
  const byLabel = new Map<string, { key: string; label: string; value: number }>()
  for (const [key, value] of Object.entries(counts ?? {})) {
    if (typeof value !== 'number' || !Number.isFinite(value)) continue
    const label = labelOf(key)
    const existing = byLabel.get(label)
    if (existing) existing.value += value
    else byLabel.set(label, { key, label, value })
  }
  return [...byLabel.values()].sort((a, b) => b.value - a.value || a.label.localeCompare(b.label))
}
