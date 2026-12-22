import { useMemo, useRef, useState } from 'react'
import { Button } from '@heroui/react'
import { ChartCard } from '../components/charts/ChartCard'
import { DonutChart, type DonutSlice } from '../components/charts/DonutChart'
import type { ChartTone } from '../components/charts/BarChart'
import { mergeCountsByLabel } from '../lib/dedupe'

/**
 * Wave C shared anatomy (Vercel / Mercury / Linear / Stripe guide):
 * one primary action, hairline sections, real charts derived from the
 * rows currently on screen (so search/filter moves the chart), and
 * export/share controls that work on exactly what is visible.
 * No descriptive, planned or backend cards are rendered from here.
 */

export function countsBy<T>(rows: readonly T[], key: (row: T) => string | null | undefined): Array<[string, number]> {
  const counts = new Map<string, number>()
  for (const row of rows) {
    const label = (key(row) ?? '').trim() || 'unknown'
    counts.set(label, (counts.get(label) ?? 0) + 1)
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
}

function toneFor(label: string): ChartTone | undefined {
  const s = label.trim().toLowerCase().replace(/[\s-]+/g, '_')
  // Segment colour must match the legend badge beside it.
  if (/^(active|live|up|healthy|approved|kyb_approved|completed|confirmed|success|executed|delivered|resolved|matched|registered|enabled|current|sufficient|yes|rotated)$/.test(s)) return 'success'
  if (/^(failed|expired|rejected|blocked|down|unhealthy|critical|danger|insufficient|below|variance|break|unacknowledged|stale|approved_sync_failed)$/.test(s)) return 'danger'
  if (/^(pending|pending_kyb|waiting|awaiting|paused|suspended|degraded|open|warning|high|medium|reversed|explained|under_review|in_review|additional_info_required|info_requested|changes_requested|edd|edd_required|pending_approval)$/.test(s)) return 'warning'
  if (/^(accepted|sandbox|testnet|configured|connected|verified)$/.test(s)) return 'info'
  if (/^(cancelled|canceled|closed|not_activated|retired)$/.test(s)) return 'accent'
  if (/^(inactive|low|deprecated)$/.test(s)) return 'info'
  if (/^(unknown|unavailable|not_reported)$/.test(s)) return 'warning'
  if (/^(planned|under_development)$/.test(s)) return 'accent'
  // Currency, type, category and other non-status labels take the
  // distinct palette by position — never one grey for every slice.
  return undefined
}

/** Real donut chart of the visible rows — reactive to search/filter. */
export function BreakdownDonut<T>({
  title,
  rows,
  labelOf,
  centreLabel,
  hrefFor,
}: {
  title: string
  rows: readonly T[]
  labelOf: (row: T) => string | null | undefined
  centreLabel?: string
  hrefFor?: (label: string) => string | undefined
}) {
  const slices: DonutSlice[] = useMemo(
    () =>
      countsBy(rows, labelOf).map(([label, value]) => ({
        label,
        value,
        valueText: String(value),
        tone: toneFor(label),
        href: hrefFor?.(label),
      })),
    // labelOf/hrefFor are inline closures over current rows; rows drive it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rows],
  )
  return (
    <ChartCard title={title}>
      <DonutChart slices={slices} centreLabel={centreLabel ?? 'shown'} emptyText="Nothing shown to chart." />
    </ChartCard>
  )
}

/**
 * Donut from backend full-set grouped counts (`meta.summary.byStatus`
 * etc.) instead of counting page rows, so the chart agrees with the
 * cards beside it across pages. Zero entries are dropped.
 */
export function CountsDonut({
  title,
  counts,
  centreLabel,
  hrefFor,
  labelOf,
}: {
  title: string
  counts: Record<string, number> | null | undefined
  centreLabel?: string
  hrefFor?: (label: string) => string | undefined
  /** Plain display label for a raw group key (href still gets the raw key). */
  labelOf?: (key: string) => string
}) {
  const slices: DonutSlice[] = useMemo(
    () =>
      mergeCountsByLabel(counts, (key) => (labelOf ? labelOf(key) : key))
        .filter(({ value }) => value > 0)
        .map(({ key, label, value }) => ({
          label,
          value,
          valueText: String(value),
          tone: toneFor(key),
          href: hrefFor?.(key),
        })),
    // hrefFor is an inline closure; counts drive it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [counts],
  )
  return (
    <ChartCard title={title}>
      <DonutChart slices={slices} centreLabel={centreLabel ?? 'total'} emptyText="No counts returned yet." />
    </ChartCard>
  )
}

export type CsvCell = string | number | null | undefined

/** CSV text with quoting and spreadsheet formula-injection guard. */
export function csvText(headers: readonly string[], rows: readonly (readonly CsvCell[])[]): string {
  const cell = (value: CsvCell) => {
    let text = value === null || value === undefined ? '' : String(value)
    if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`
    return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
  }
  return [headers.map(cell).join(','), ...rows.map((row) => row.map(cell).join(','))].join('\r\n') + '\r\n'
}

export function downloadCsv(filename: string, headers: readonly string[], rows: readonly (readonly CsvCell[])[]): void {
  const blob = new Blob([csvText(headers, rows)], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 0)
}

export function ExportCsvButton({
  filename,
  headers,
  rows,
  label = 'Export CSV',
}: {
  filename: string
  headers: readonly string[]
  rows: readonly (readonly CsvCell[])[]
  label?: string
}) {
  return (
    <Button
      variant="secondary"
      size="sm"
      isDisabled={rows.length === 0}
      onPress={() => downloadCsv(filename, headers, rows)}
    >
      {label}
    </Button>
  )
}

/** Shareable link: native share sheet where available, else copy URL. */
export function CopyLinkButton({ label = 'Copy link' }: { label?: string }) {
  const [note, setNote] = useState('')
  const share = async () => {
    const url = window.location.href
    try {
      if (navigator.share) {
        await navigator.share({ title: document.title, url })
        setNote('Shared')
        return
      }
      throw new Error('no share sheet')
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return
      try {
        await navigator.clipboard.writeText(url)
        setNote('Link copied')
      } catch {
        setNote(url)
      }
    }
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <Button variant="secondary" size="sm" onPress={() => void share()}>
        {label}
      </Button>
      {note ? (
        <span role="status" className="max-w-64 break-all text-xs text-fg-muted">
          {note}
        </span>
      ) : null}
    </span>
  )
}

export function ExportShareBar(props: {
  filename: string
  headers: readonly string[]
  rows: readonly (readonly CsvCell[])[]
  exportLabel?: string
}) {
  return (
    <div className="mb-3 flex flex-wrap items-center gap-2">
      <ExportCsvButton filename={props.filename} headers={props.headers} rows={props.rows} label={props.exportLabel} />
      <CopyLinkButton />
      <span className="text-xs text-fg-muted">{props.rows.length} row{props.rows.length === 1 ? '' : 's'} shown</span>
    </div>
  )
}

/**
 * Latest-request guard: a slow earlier response must never overwrite a
 * newer one (the settlement list blanked/errored when filter keystrokes
 * raced). begin() stamps a request; only the latest may commit state.
 */
export function useLatestRequest() {
  const seq = useRef(0)
  return useMemo(
    () => ({
      begin: () => ++seq.current,
      isLatest: (id: number) => id === seq.current,
      invalidate: () => {
        seq.current += 1
      },
    }),
    [],
  )
}
