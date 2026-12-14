import { describe, expect, it } from 'vitest'
import {
  formatMinorWithDecimals,
  minorToWireNumber,
  parseMajorToMinor,
} from './moneyInput'

describe('parseMajorToMinor — users type major units, wire gets minor', () => {
  it('USD 10.50 → 1050', () => {
    expect(parseMajorToMinor('10.50', 'USD')).toEqual({ ok: true, minor: '1050' })
    expect(parseMajorToMinor('10.5', 'USD')).toEqual({ ok: true, minor: '1050' })
    expect(parseMajorToMinor('1,250.00', 'NGN')).toEqual({ ok: true, minor: '125000' })
  })

  it('JPY 500 → 500 (zero-decimal, no minor unit)', () => {
    expect(parseMajorToMinor('500', 'JPY')).toEqual({ ok: true, minor: '500' })
    expect(parseMajorToMinor('500', 0)).toEqual({ ok: true, minor: '500' })
  })

  it('KWD 1.234 → 1234 (three-decimal)', () => {
    expect(parseMajorToMinor('1.234', 'KWD')).toEqual({ ok: true, minor: '1234' })
    expect(parseMajorToMinor('1.2', 'KWD')).toEqual({ ok: true, minor: '1200' })
  })

  it('rejects excess precision instead of rounding', () => {
    expect(parseMajorToMinor('10.505', 'USD').ok).toBe(false)
    expect(parseMajorToMinor('500.5', 'JPY').ok).toBe(false)
    expect(parseMajorToMinor('1.2345', 'KWD').ok).toBe(false)
  })

  it('rejects empty, zero, negative and non-numeric amounts', () => {
    expect(parseMajorToMinor('', 'USD').ok).toBe(false)
    expect(parseMajorToMinor('0', 'USD').ok).toBe(false)
    expect(parseMajorToMinor('0.00', 'USD').ok).toBe(false)
    expect(parseMajorToMinor('-5', 'USD').ok).toBe(false)
    expect(parseMajorToMinor('abc', 'USD').ok).toBe(false)
    expect(parseMajorToMinor('0', 'USD', { allowZero: true })).toEqual({
      ok: true,
      minor: '0',
    })
  })

  it('stays exact for large amounts via BigInt', () => {
    expect(parseMajorToMinor('90071992547409.93', 'USD')).toEqual({
      ok: true,
      minor: '9007199254740993',
    })
  })
})

describe('minorToWireNumber', () => {
  it('converts safe integers and refuses unsafe ones', () => {
    expect(minorToWireNumber('1050')).toBe(1050)
    expect(minorToWireNumber('9007199254740993')).toBeNull()
    expect(minorToWireNumber('not-a-number')).toBeNull()
  })
})

describe('formatMinorWithDecimals', () => {
  it('formats by asset denomination', () => {
    expect(formatMinorWithDecimals(500, 'JPY', 0)).toBe('JPY 500')
    expect(formatMinorWithDecimals(1234, 'KWD', 3)).toBe('KWD 1.234')
    expect(formatMinorWithDecimals('125000', 'TESTUSD', 2)).toBe('TESTUSD 1,250.00')
    expect(formatMinorWithDecimals(null, 'USD', 2)).toBeNull()
  })
})
