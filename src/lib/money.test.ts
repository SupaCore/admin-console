import { describe, expect, it } from 'vitest'
import { formatLagosTime, formatMinor, majorTextFromMinor, minorDigitsFor, parseMajorToMinor, parsePercentToBps, percentTextFromBps } from './money'

describe('formatMinor — exact minor-unit money, never floats', () => {
  it('formats NGN minor units with grouping and two decimals', () => {
    expect(formatMinor(125000, 'NGN')).toBe('NGN 1,250.00')
    expect(formatMinor(0, 'NGN')).toBe('NGN 0.00')
    expect(formatMinor(5, 'NGN')).toBe('NGN 0.05')
    expect(formatMinor(100, 'USD')).toBe('USD 1.00')
  })

  it('keeps the sign on negative amounts', () => {
    expect(formatMinor(-125000, 'NGN')).toBe('-NGN 1,250.00')
  })

  it('uses zero minor digits for JPY and three for KWD', () => {
    expect(minorDigitsFor('JPY')).toBe(0)
    expect(minorDigitsFor('KWD')).toBe(3)
    expect(formatMinor(500, 'JPY')).toBe('JPY 500')
    expect(formatMinor(1500, 'KWD')).toBe('KWD 1.500')
  })

  it('stays exact above Number.MAX_SAFE_INTEGER via BigInt', () => {
    // 9,007,199,254,740,993 minor units — a float division would lose the 3.
    expect(formatMinor(9007199254740993n, 'NGN')).toBe('NGN 90,071,992,547,409.93')
    expect(formatMinor('9007199254740993', 'NGN')).toBe('NGN 90,071,992,547,409.93')
  })

  it('returns null for a missing amount — the caller renders "unavailable", never a fake zero', () => {
    expect(formatMinor(null, 'NGN')).toBeNull()
    expect(formatMinor(undefined, 'NGN')).toBeNull()
    expect(formatMinor('', 'NGN')).toBeNull()
  })

  it('returns null for a missing currency instead of crashing', () => {
    expect(formatMinor(125000, null)).toBeNull()
    expect(formatMinor(125000, undefined)).toBeNull()
    expect(minorDigitsFor(null)).toBe(2)
  })
})

describe('formatLagosTime', () => {
  it('renders a UTC timestamp in Africa/Lagos', () => {
    // 08:00 UTC = 09:00 WAT.
    expect(formatLagosTime('2026-11-27T08:00:00Z')).toContain('09:00')
  })

  it('returns null for missing or invalid timestamps', () => {
    expect(formatLagosTime(null)).toBeNull()
    expect(formatLagosTime('not-a-date')).toBeNull()
  })
})

describe('major-unit input — users never enter minor units', () => {
  it('converts USD 10.50 to 1050, JPY 500 to 500, KWD 1.234 to 1234', () => {
    expect(parseMajorToMinor('10.50', 'USD')).toBe(1050)
    expect(parseMajorToMinor('500', 'JPY')).toBe(500)
    expect(parseMajorToMinor('1.234', 'KWD')).toBe(1234)
    expect(parseMajorToMinor('1,250', 'NGN')).toBe(125000)
  })
  it('rejects too many decimals, negatives and junk', () => {
    expect(parseMajorToMinor('10.5', 'JPY')).toBeNull()
    expect(parseMajorToMinor('10.505', 'USD')).toBeNull()
    expect(parseMajorToMinor('-5', 'USD')).toBeNull()
    expect(parseMajorToMinor('abc', 'USD')).toBeNull()
    expect(parseMajorToMinor('', 'USD')).toBeNull()
  })
  it('round-trips prefill text', () => {
    expect(majorTextFromMinor(1050, 'USD')).toBe('10.50')
    expect(majorTextFromMinor(500, 'JPY')).toBe('500')
    expect(majorTextFromMinor(1234, 'KWD')).toBe('1.234')
  })
  it('converts percent to basis points exactly', () => {
    expect(parsePercentToBps('0.25')).toBe(25)
    expect(parsePercentToBps('1')).toBe(100)
    expect(parsePercentToBps('0')).toBeNull()
    expect(percentTextFromBps(25)).toBe('0.25')
  })
})
