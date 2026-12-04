/**
 * Exact integer ratios for chart bar widths (Phase A1 dashboard graphs).
 *
 * Bar widths come from INTEGER percentages only, so a bar never implies
 * precision the backend did not return. `Math.trunc` + `BigInt` division
 * keeps the ratio exact even for large minor-unit amounts that would lose
 * precision as floats.
 */

/** Exact integer percentage of `value` against `max`: `floor(value*100/max)`. */
export function integerRatioPercent(value: number, max: number): number {
  if (!Number.isFinite(value) || !Number.isFinite(max) || max <= 0 || value <= 0) return 0
  try {
    return Number((BigInt(Math.trunc(value)) * 100n) / BigInt(Math.trunc(max)))
  } catch {
    return Math.round((value * 100) / max)
  }
}
