import type { DiffRow } from '../../lib/diff'

/**
 * Before -> after diff for checker review. Plain labels and
 * formatted values only — never a raw JSON blob.
 */
export function DiffView({ rows, emptyText }: { rows: DiffRow[]; emptyText?: string }) {
  if (rows.length === 0) {
    return (
      <p className="border border-line-strong px-3 py-2.5 text-sm text-fg-muted">
        {emptyText ?? 'No filed parameters were returned with this request.'}
      </p>
    )
  }
  return (
    <div className="overflow-hidden rounded-[var(--radius-control)] border border-line-strong">
      <div className="grid grid-cols-[130px_1fr_1fr] border-b border-line-strong bg-canvas-subtle text-[11px] font-semibold uppercase tracking-[0.1em] text-fg-muted">
        <span className="px-3 py-1.5">Field</span>
        <span className="px-3 py-1.5">Before</span>
        <span className="px-3 py-1.5">After</span>
      </div>
      {rows.map((row) => (
        <div key={row.key} className="grid grid-cols-[130px_1fr_1fr] border-b border-line last:border-b-0">
          <span className="px-3 py-2 text-sm font-medium text-fg">{row.label}</span>
          <span className="bg-danger/10 px-3 py-2 font-mono text-[12.5px] text-fg">{row.before}</span>
          <span className="bg-success/10 px-3 py-2 font-mono text-[12.5px] text-fg">{row.after}</span>
        </div>
      ))}
    </div>
  )
}
