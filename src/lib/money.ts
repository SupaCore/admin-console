/**
 * Exact minor-unit money formatting (BFF contract §2.1, roadmap A1).
 *
 * All amounts are minor-unit integers (`amountMinor`), never floats. This
 * module formats them without ever dividing by a float: the split into
 * major/minor units is done on `BigInt`, so values above `Number.MAX_SAFE_INTEGER`
 * and values with more than two decimal places stay exact. The frontend
 * never calculates FX, fees or totals — it only renders what the backend
 * returned, formatted.
 *
 * A missing amount (`null` / `undefined`) is NOT zero: callers render
 * "unavailable" for it, never a formatted zero.
 */

/** Minor-unit digits per currency (ISO 4217). Default 2 for anything unlisted. */
const MINOR_DIGITS: Record<string, number> = {
  JPY: 0,
  KRW: 0,
  VND: 0,
  CLP: 0,
  BHD: 3,
  IQD: 3,
  JOD: 3,
  KWD: 3,
  LYD: 3,
  OMR: 3,
  TND: 3,
}

export function minorDigitsFor(currency: string | null | undefined): number {
  if (!currency) return 2
  return MINOR_DIGITS[currency.toUpperCase()] ?? 2
}

function groupIntegerPart(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

/**
 * Format a minor-unit integer as `CODE major.minor`, e.g. `NGN 1,250.00`.
 * `amountMinor` may be a `number` (safe integer) or a `bigint`/string for
 * values beyond the safe-integer range. Negative amounts keep their sign.
 * Returns `null` when the amount is missing — the caller renders
 * "unavailable", never a fake zero.
 */
export function formatMinor(
  amountMinor: number | bigint | string | null | undefined,
  currency: string | null | undefined,
): string | null {
  if (amountMinor === null || amountMinor === undefined || amountMinor === '') return null
  if (!currency) return null
  let value: bigint
  try {
    value = typeof amountMinor === 'bigint' ? amountMinor : BigInt(amountMinor)
  } catch {
    return null
  }
  const digits = minorDigitsFor(currency)
  const negative = value < 0n
  const abs = negative ? -value : value
  const divisor = 10n ** BigInt(digits)
  const major = abs / divisor
  const minor = abs % divisor
  const majorPart = groupIntegerPart(major.toString())
  const minorPart = digits === 0 ? '' : `.${minor.toString().padStart(digits, '0')}`
  return `${negative ? '-' : ''}${currency.toUpperCase()} ${majorPart}${minorPart}`
}

/** Format a UTC RFC 3339 timestamp in Africa/Lagos (contract §2.1). */
export function formatLagosTime(iso: string | null | undefined): string | null {
  if (!iso) return null
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return null
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Lagos',
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date)
}
