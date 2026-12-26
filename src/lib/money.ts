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
  return MINOR_DIGITS[currency.trim().toUpperCase()] ?? 2
}

/** Normalised currency code, or null when missing/placeholder. XXX is
 * the ISO placeholder for "no currency" — never shown as money. */
export function currencyCode(currency: string | null | undefined): string | null {
  const code = currency?.trim().toUpperCase()
  if (!code || code === 'XXX' || code === '—' || code === '-') return null
  return code
}

/** Plain currency label: normalised code, or an honest unknown. */
export function currencyLabel(currency: string | null | undefined): string {
  return currencyCode(currency) ?? 'Currency not reported'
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
  const code = currencyCode(currency)
  if (!code) return null
  let value: bigint
  try {
    value = typeof amountMinor === 'bigint' ? amountMinor : BigInt(amountMinor)
  } catch {
    return null
  }
  const digits = minorDigitsFor(code)
  const negative = value < 0n
  const abs = negative ? -value : value
  const divisor = 10n ** BigInt(digits)
  const major = abs / divisor
  const minor = abs % divisor
  const majorPart = groupIntegerPart(major.toString())
  const minorPart = digits === 0 ? '' : `.${minor.toString().padStart(digits, '0')}`
  return `${negative ? '-' : ''}${code} ${majorPart}${minorPart}`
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

/**
 * Parse a major-unit amount the user typed (e.g. "10.50") into exact
 * minor units for `currency`. Users never enter minor units.
 * Zero-decimal currencies (JPY) reject decimals; three-decimal
 * currencies (KWD) allow three. Returns null for anything invalid,
 * negative, or too large to send exactly as a JSON number.
 */
export function parseMajorToMinor(
  input: string,
  currency: string | null | undefined,
): number | null {
  const text = input.trim().replace(/,/g, '')
  if (!text || !currency) return null
  const digits = minorDigitsFor(currency)
  const match = /^(\d+)(?:\.(\d+))?$/.exec(text)
  if (!match) return null
  const frac = match[2] ?? ''
  if (frac.length > digits) return null
  const minor =
    BigInt(match[1]) * 10n ** BigInt(digits) +
    (digits === 0 ? 0n : BigInt(frac.padEnd(digits, '0') || '0'))
  if (minor > BigInt(Number.MAX_SAFE_INTEGER)) return null
  return Number(minor)
}

/** Major-unit text for pre-filling a form from a minor-unit value. */
export function majorTextFromMinor(
  amountMinor: number | null | undefined,
  currency: string | null | undefined,
): string {
  if (amountMinor === null || amountMinor === undefined || !currency) return ''
  const digits = minorDigitsFor(currency)
  const value = BigInt(amountMinor)
  const negative = value < 0n
  const abs = negative ? -value : value
  const divisor = 10n ** BigInt(digits)
  const major = abs / divisor
  const minor = abs % divisor
  const frac = digits === 0 ? '' : `.${minor.toString().padStart(digits, '0')}`
  return `${negative ? '-' : ''}${major.toString()}${frac}`
}

/**
 * Parse a percentage the user typed (e.g. "0.25" meaning 0.25%) into
 * basis points (25). Exact decimal math, at most two decimal places
 * (0.01% = 1 bp). Returns null when invalid or not positive.
 */
export function parsePercentToBps(input: string): number | null {
  const text = input.trim().replace(/%$/, '').trim()
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(text)
  if (!match) return null
  const bps = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0') || '0')
  return bps > 0 ? bps : null
}

/** Percentage text for pre-filling a form from basis points. */
export function percentTextFromBps(bps: number | null | undefined): string {
  if (bps === null || bps === undefined) return ''
  const whole = Math.trunc(bps / 100)
  const frac = Math.abs(bps % 100)
  return frac === 0 ? String(whole) : `${whole}.${String(frac).padStart(2, '0').replace(/0$/, '')}`
}
