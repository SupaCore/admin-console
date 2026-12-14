import { minorDigitsFor } from './money'

/**
 * Major-unit money input → exact minor-unit integer (redesign Wave 1).
 *
 * Users always type normal amounts (10.50). Conversion to minor units
 * happens here, on strings/BigInt only — never floats. Denomination
 * comes from the asset/currency, never a hardcoded 100:
 *   USD (2 decimals)  10.50 → "1050"
 *   JPY (0 decimals)  500   → "500"
 *   KWD (3 decimals)  1.234 → "1234"
 * Excess precision is rejected, never rounded: typing 10.505 for USD or
 * 500.5 for JPY is a validation error the form shows inline.
 */

export type MajorParseResult =
  | { ok: true; minor: string }
  | { ok: false; error: string }

/** Decimals for a currency code, or an explicit asset denomination. */
export function decimalsFor(currencyOrDecimals: string | number): number {
  if (typeof currencyOrDecimals === 'number') return currencyOrDecimals
  return minorDigitsFor(currencyOrDecimals)
}

export function parseMajorToMinor(
  value: string,
  currencyOrDecimals: string | number,
  options: { allowZero?: boolean } = {},
): MajorParseResult {
  const decimals = decimalsFor(currencyOrDecimals)
  const label =
    typeof currencyOrDecimals === 'string' ? currencyOrDecimals.toUpperCase() : 'this asset'
  const trimmed = value.trim().replace(/,/g, '')
  if (trimmed === '') return { ok: false, error: 'Enter an amount.' }
  if (!/^\d+(\.\d+)?$/.test(trimmed)) {
    return { ok: false, error: 'Enter a positive amount using digits and at most one decimal point.' }
  }
  const [whole, fraction = ''] = trimmed.split('.')
  if (fraction.length > decimals) {
    return {
      ok: false,
      error:
        decimals === 0
          ? `${label} has no minor unit — enter a whole amount, with no decimals.`
          : `${label} allows at most ${decimals} decimal place${decimals === 1 ? '' : 's'}.`,
    }
  }
  const minor = BigInt(whole + fraction.padEnd(decimals, '0')).toString()
  if (minor === '0' && !options.allowZero) {
    return { ok: false, error: 'Amount must be greater than zero.' }
  }
  return { ok: true, minor }
}

/**
 * Minor string → JSON number for wire fields typed int64, refusing
 * anything beyond the safe-integer range instead of silently losing
 * precision through a float.
 */
export function minorToWireNumber(minor: string): number | null {
  try {
    const value = BigInt(minor)
    if (value > BigInt(Number.MAX_SAFE_INTEGER) || value < BigInt(Number.MIN_SAFE_INTEGER)) {
      return null
    }
    return Number(value)
  } catch {
    return null
  }
}

/** Format a minor integer with an explicit denomination (asset decimals). */
export function formatMinorWithDecimals(
  minor: number | bigint | string | null | undefined,
  code: string,
  decimals: number,
): string | null {
  if (minor === null || minor === undefined || minor === '') return null
  let value: bigint
  try {
    value = typeof minor === 'bigint' ? minor : BigInt(minor)
  } catch {
    return null
  }
  const negative = value < 0n
  const abs = negative ? -value : value
  const divisor = 10n ** BigInt(decimals)
  const major = (abs / divisor).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  const fraction =
    decimals === 0 ? '' : `.${(abs % divisor).toString().padStart(decimals, '0')}`
  return `${negative ? '-' : ''}${code.toUpperCase()} ${major}${fraction}`
}

/** Currencies offered in structured denomination pickers (ISO exponent table). */
export const DENOMINATION_CURRENCIES = [
  'USD',
  'EUR',
  'GBP',
  'NGN',
  'JPY',
  'KRW',
  'KWD',
  'BHD',
  'AED',
  'KES',
  'GHS',
  'ZAR',
] as const
