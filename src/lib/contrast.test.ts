import { describe, expect, it } from 'vitest'
import { compositeOver, contrastRatio, parseColor, parseHex, parseRgba } from '../lib/contrast'

describe('contrast helpers', () => {
  it('parses 3-digit and 6-digit hex', () => {
    expect(parseHex('#6b2bff')).toEqual({ r: 107, g: 43, b: 255 })
    expect(parseHex('#fff')).toEqual({ r: 255, g: 255, b: 255 })
    expect(() => parseHex('6b2bff')).toThrow()
  })

  it('parses rgba() with and without alpha', () => {
    expect(parseRgba('rgba(0, 0, 0, 0.4)')).toEqual({ rgb: { r: 0, g: 0, b: 0 }, alpha: 0.4 })
    expect(parseRgba('rgb(10, 20, 30)')).toEqual({ rgb: { r: 10, g: 20, b: 30 }, alpha: 1 })
  })

  it('converts oklch() to the spec-correct sRGB value', () => {
    // Verified against culori 4.0.1 (independent implementation), 4 Dec 2026.
    expect(parseColor('oklch(0.9911 0 0)')).toEqual({ r: 252, g: 252, b: 252 }) // HeroUI --snow
    expect(parseColor('oklch(0.2103 0.0059 285.89)')).toEqual({ r: 24, g: 24, b: 27 }) // HeroUI --eclipse
    expect(parseColor('oklch(12% 0.005 285.823)')).toEqual({ r: 6, g: 6, b: 7 }) // HeroUI dark --background
    expect(parseColor('oklch(0.8203 0.1388 76.34)')).toEqual({ r: 247, g: 183, b: 80 }) // HeroUI dark --warning
    expect(parseColor('oklch(0.594 0.1967 24.63)')).toEqual({ r: 219, g: 59, b: 62 }) // HeroUI dark --danger
  })

  it('composites translucent black over white', () => {
    expect(compositeOver({ r: 0, g: 0, b: 0 }, 0.4, { r: 255, g: 255, b: 255 })).toEqual({
      r: 153,
      g: 153,
      b: 153,
    })
  })

  it('gives black-on-white 21:1 and same-colour 1:1', () => {
    expect(contrastRatio(parseHex('#000000'), parseHex('#ffffff'))).toBeCloseTo(21, 1)
    expect(contrastRatio(parseHex('#6b2bff'), parseHex('#6b2bff'))).toBeCloseTo(1, 5)
  })
})
