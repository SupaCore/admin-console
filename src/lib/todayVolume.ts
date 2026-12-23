import type { AnalyticsExecutive } from '../api/admin'

/**
 * Settled volume for "today".
 *
 * The backend's `dailyVolume` has been seen as 0 on a day the daily
 * series itself carries volume, so the series point for today wins
 * when present: first the Africa/Lagos calendar day (the console's
 * day — every timestamp on Overview is Lagos time), then the UTC
 * day (the bucket the analytics service has historically used).
 * With no point for either day, `dailyVolume` is shown as reported;
 * with neither, the figure is unavailable — never a fake zero.
 * Backend contract: `dailyVolume` must equal the volume of
 * completed/confirmed settlements for the current day and agree
 * with the matching `daily[]` point.
 */
export function settledVolumeToday(
  executive: AnalyticsExecutive | null | undefined,
  now: Date = new Date(),
): number | undefined {
  const points = (executive?.daily ?? []).filter(
    (point) => point && typeof point.date === 'string' && typeof point.volume === 'number',
  )
  const lagosDay = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Lagos',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now)
  const utcDay = now.toISOString().slice(0, 10)
  for (const day of [lagosDay, utcDay]) {
    const point = points.find((candidate) => candidate.date.slice(0, 10) === day)
    if (point) return point.volume
  }
  return typeof executive?.dailyVolume === 'number' && Number.isFinite(executive.dailyVolume)
    ? executive.dailyVolume
    : undefined
}
