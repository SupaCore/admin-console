/**
 * WCAG 2.1 contrast helpers (W4, Stage 1).
 *
 * Pure functions, no DOM. Used by `src/styles/tokens.test.ts` to make the
 * design-token audit executable: a future token change that breaks contrast
 * fails `vitest` instead of shipping a dark-on-light dropdown.
 *
 * Colour parsing covers the formats tokens actually use: `#hex`, `rgb()` /
 * `rgba()` (with alpha compositing over a backdrop), and `oklch()` for
 * HeroUI's published defaults (snow / eclipse / overlay / background).
 */

export type Rgb = { r: number; g: number; b: number }

function clamp255(v: number): number {
  return Math.min(255, Math.max(0, Math.round(v)))
}

/** `#rgb` / `#rrggbb` → 0–255 channels. Throws on anything else. */
export function parseHex(hex: string): Rgb {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim())
  if (!m) throw new Error(`contrast: not a hex colour: ${hex}`)
  const h = m[1]
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h
  return {
    r: parseInt(full.slice(0, 2), 16),
    g: parseInt(full.slice(2, 4), 16),
    b: parseInt(full.slice(4, 6), 16),
  }
}

/** `rgba(r, g, b, a)` → channels + alpha. Throws on anything else. */
export function parseRgba(rgba: string): { rgb: Rgb; alpha: number } {
  const m = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([0-9.]+)\s*)?\)$/i.exec(rgba.trim())
  if (!m) throw new Error(`contrast: not an rgb()/rgba() colour: ${rgba}`)
  return {
    rgb: { r: Number(m[1]), g: Number(m[2]), b: Number(m[3]) },
    alpha: m[4] === undefined ? 1 : Number(m[4]),
  }
}

/**
 * `oklch(L C H)` → sRGB (Björn Ottosson matrices). `L` may be `0–1` or a
 * percentage; `C` is a plain number; `H` is degrees. Output is clamped to
 * the sRGB gamut, matching how browsers render out-of-gamut oklch.
 */
export function oklchToRgb(l: number, c: number, hDeg: number): Rgb {
  const h = (hDeg * Math.PI) / 180
  const a = c * Math.cos(h)
  const b = c * Math.sin(h)
  const l_ = l + 0.3963377774 * a + 0.2158037573 * b
  const m_ = l - 0.1055613458 * a - 0.0638541728 * b
  const s_ = l - 0.0894841775 * a - 1.291485548 * b
  const l3 = l_ ** 3
  const m3 = m_ ** 3
  const s3 = s_ ** 3
  const toSrgb = (x: number): number => {
    const v = x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055
    return clamp255(v * 255)
  }
  return {
    r: toSrgb(4.0767416621 * l3 - 3.3077115913 * m3 + 0.2309699287 * s3),
    g: toSrgb(-1.2684380046 * l3 + 2.6097574011 * m3 - 0.3413193965 * s3),
    b: toSrgb(-0.0041960863 * l3 - 0.7034186147 * m3 + 1.707614701 * s3),
  }
}

function parseOklch(oklch: string): Rgb {
  const m = /^oklch\(\s*([0-9.]+%?)\s+([0-9.]+)\s+([0-9.]+)\s*\)$/i.exec(oklch.trim())
  if (!m) throw new Error(`contrast: not an oklch() colour: ${oklch}`)
  const l = m[1].endsWith('%') ? Number(m[1].slice(0, -1)) / 100 : Number(m[1])
  return oklchToRgb(l, Number(m[2]), Number(m[3]))
}

/** Parse an opaque colour literal: `#hex` or `oklch(...)`. */
export function parseColor(value: string): Rgb {
  const v = value.trim()
  if (v.startsWith('#')) return parseHex(v)
  if (v.startsWith('oklch(')) return parseOklch(v)
  if (v.startsWith('rgb(')) return parseRgba(v).rgb
  throw new Error(`contrast: unsupported colour format: ${value}`)
}

/** Alpha-composite `fg` (with alpha) over opaque `bg`. */
export function compositeOver(fg: Rgb, alpha: number, bg: Rgb): Rgb {
  return {
    r: clamp255(fg.r * alpha + bg.r * (1 - alpha)),
    g: clamp255(fg.g * alpha + bg.g * (1 - alpha)),
    b: clamp255(fg.b * alpha + bg.b * (1 - alpha)),
  }
}

/** WCAG 2.1 relative luminance (0–1) for 0–255 channels. */
export function relativeLuminance({ r, g, b }: Rgb): number {
  const f = (v: number): number => {
    const s = v / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)
}

/** WCAG 2.1 contrast ratio (1–21) between two colours. */
export function contrastRatio(a: Rgb, b: Rgb): number {
  const [hi, lo] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

/** `#rrggbb` for logging / debugging. */
export function toHex({ r, g, b }: Rgb): string {
  const h = (v: number): string => v.toString(16).padStart(2, '0')
  return `#${h(r)}${h(g)}${h(b)}`
}
