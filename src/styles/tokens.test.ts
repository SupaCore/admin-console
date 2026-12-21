import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
// Vitest stubs CSS imports (even `?raw`) to an empty string, so read the
// source file directly: the test asserts on the file's actual contents.
// Vitest always runs with the repo root as cwd (package scripts, CI).
const tokensCss = readFileSync('src/styles/tokens.css', 'utf8')
import { compositeOver, contrastRatio, parseColor, parseHex, parseRgba, toHex } from '../lib/contrast'
import { statusBadgeVariants } from '../lib/variants'

/**
 * Executable contrast audit (W4, Stage 1).
 *
 * Parses the console's own `tokens.css` and asserts every text / filled /
 * focus pair meets its WCAG 2.1 floor (4.5:1 normal text, 3:1 non-text for
 * the focus ring). The audit behind these floors is
 * `evidence/w4/W4-CONTRAST-AUDIT.md`. A future token change that breaks
 * contrast fails here instead of shipping a dark-on-light dropdown.
 *
 * HeroUI constants below are HeroUI v3.2.8's published defaults, converted
 * oklch→sRGB with `src/lib/contrast.ts` (verified against culori 4.0.1):
 * `--snow` oklch(0.9911 0 0) → #fcfcfc, `--eclipse`
 * oklch(0.2103 0.0059 285.89) → #18181b, dark `--background`
 * oklch(12% 0.005 285.823) → #060607.
 */
const SNOW = '#fcfcfc' // HeroUI --snow (overlay / dark foreground)
const ECLIPSE = '#18181b' // HeroUI --eclipse (light foreground)
const HEROUI_DARK_BG = '#060607' // HeroUI dark --background

function stripComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, '')
}

function blockDeclarations(css: string, selector: string): Map<string, string> {
  const clean = stripComments(css)
  const m = new RegExp(`${selector.replace('.', '\\.')}\\s*\\{([^}]*)\\}`, 's').exec(clean)
  if (!m) throw new Error(`tokens.css: no ${selector} block found`)
  const out = new Map<string, string>()
  for (const decl of m[1].split(';')) {
    const kv = /^\s*(--[\w-]+)\s*:\s*(.+?)\s*$/.exec(decl)
    if (kv) out.set(kv[1], kv[2])
  }
  return out
}

const light = blockDeclarations(tokensCss, ':root')
const dark = blockDeclarations(tokensCss, '.dark')

function token(mode: Map<string, string>, name: string): string {
  const v = mode.get(`--${name}`)
  if (v === undefined) throw new Error(`tokens.css: --${name} missing`)
  return v
}

function ratio(fg: string, bg: string): number {
  return contrastRatio(parseColor(fg), parseColor(bg))
}

function expectText(fg: string, bg: string, label: string): void {
  const r = ratio(fg, bg)
  expect(r, `${label}: ${fg} on ${bg} = ${r.toFixed(2)}:1, want ≥ 4.5:1`).toBeGreaterThanOrEqual(4.5)
}

function expectNonText(fg: string, bg: string, label: string): void {
  const r = ratio(fg, bg)
  expect(r, `${label}: ${fg} on ${bg} = ${r.toFixed(2)}:1, want ≥ 3:1`).toBeGreaterThanOrEqual(3)
}

describe('tokens.css — no overlay collision', () => {
  it('never redefines --overlay (HeroUI owns the floating-surface token)', () => {
    expect(light.has('--overlay')).toBe(false)
    expect(dark.has('--overlay')).toBe(false)
  })

  it('defines --scrim for the mobile-nav backdrop in both modes', () => {
    expect(parseRgba(token(light, 'scrim')).alpha).toBeCloseTo(0.4, 5)
    expect(parseRgba(token(dark, 'scrim')).alpha).toBeCloseTo(0.65, 5)
  })

  it('keeps the brand purple untouched', () => {
    expect(token(light, 'accent')).toBe('#6b2bff')
    expect(token(dark, 'accent')).toBe('#6b2bff')
  })
})

describe('tokens.css — light mode text (≥ 4.5:1)', () => {
  it('passes body and muted text on every canvas', () => {
    const canvas = token(light, 'canvas')
    expectText(token(light, 'fg'), canvas, 'fg/canvas')
    expectText(token(light, 'fg-muted'), canvas, 'fg-muted/canvas')
    expectText(token(light, 'fg-muted'), token(light, 'canvas-subtle'), 'fg-muted/subtle')
    // Sidebar is the ink rail in both themes: rail text pairs, not fg-muted.
    expectText(token(light, 'rail-fg'), token(light, 'sidebar'), 'rail-fg/rail')
    expectText(token(light, 'rail-muted'), token(light, 'sidebar'), 'rail-muted/rail')
  })

  it('passes accent text on every canvas (F1 light half)', () => {
    const accentText = token(light, 'accent-text')
    expectText(accentText, token(light, 'canvas'), 'accent-text/canvas')
    expectText(accentText, token(light, 'canvas-subtle'), 'accent-text/subtle')
    // Accent text is never set on the ink rail; the active bar is non-text.
  })

  it('passes status text on canvas (F2: success darkened to #1f7a33)', () => {
    const canvas = token(light, 'canvas')
    expect(token(light, 'success')).toBe('#1f7a33')
    expectText(token(light, 'success'), canvas, 'success/canvas')
    expectText(token(light, 'warning'), canvas, 'warning/canvas')
    expectText(token(light, 'danger'), canvas, 'danger/canvas')
    expectText(token(light, 'info'), canvas, 'info/canvas')
  })

  it('passes snow text on every primary fill (F3/F4: light success/warning foregrounds are snow)', () => {
    expect(token(light, 'success-foreground')).toBe('#fdfdfd')
    expect(token(light, 'warning-foreground')).toBe('#fdfdfd')
    const snow = '#fdfdfd'
    expectText(snow, token(light, 'success'), 'snow/success')
    expectText(snow, token(light, 'warning'), 'snow/warning')
    expectText(snow, token(light, 'accent'), 'snow/accent')
    expectText(snow, token(light, 'danger'), 'snow/danger')
    expectText(snow, token(light, 'accent-deep'), 'snow/accent-deep')
  })
})

describe('tokens.css — dark mode text (≥ 4.5:1)', () => {
  it('passes body and muted text on canvas', () => {
    const canvas = token(dark, 'canvas')
    expectText(token(dark, 'fg'), canvas, 'fg/canvas')
    expectText(token(dark, 'fg-muted'), canvas, 'fg-muted/canvas')
    expectText(token(dark, 'fg-muted'), token(dark, 'canvas-elevated'), 'fg-muted/elevated')
    expectText(token(dark, 'fg-muted'), token(dark, 'canvas-subtle'), 'fg-muted/subtle')
    expectText(token(dark, 'rail-fg'), token(dark, 'sidebar'), 'rail-fg/sidebar')
    expectText(token(dark, 'rail-muted'), token(dark, 'sidebar'), 'rail-muted/sidebar')
  })

  it('passes accent text on every canvas (F1: #9d7bff, not brand #6b2bff)', () => {
    expect(token(dark, 'accent-text')).toBe('#9d7bff')
    const accentText = token(dark, 'accent-text')
    expectText(accentText, token(dark, 'canvas'), 'accent-text/canvas')
    expectText(accentText, token(dark, 'canvas-elevated'), 'accent-text/elevated')
    expectText(accentText, token(dark, 'canvas-subtle'), 'accent-text/subtle')
  })

  it('passes status text on canvas (F5: danger is #de3024 — thin margins, pinned here)', () => {
    expect(token(dark, 'danger')).toBe('#de3024')
    const canvas = token(dark, 'canvas')
    expectText(token(dark, 'success'), canvas, 'success/canvas')
    expectText(token(dark, 'warning'), canvas, 'warning/canvas')
    expectText(token(dark, 'danger-text'), canvas, 'danger-text/canvas')
    expectText(token(dark, 'info'), canvas, 'info/canvas')
  })

  it('passes text on every primary fill in dark mode', () => {
    // Light-mode foreground flips stay light-only; dark keeps HeroUI's
    // eclipse default for success/warning and snow for accent/danger.
    expect(dark.has('--success-foreground')).toBe(false)
    expect(dark.has('--warning-foreground')).toBe(false)
    expectText('#fdfdfd', token(dark, 'accent'), 'snow/accent')
    expectText('#fdfdfd', token(dark, 'danger'), 'snow/danger')
    expectText(ECLIPSE, token(dark, 'success'), 'eclipse/success')
    expectText(ECLIPSE, token(dark, 'warning'), 'eclipse/warning')
  })

  it('keeps the accent soft badge legible (variants.ts accent entry)', () => {
    expect(statusBadgeVariants.accent).toContain('text-accent-text')
    expect(statusBadgeVariants.accent).not.toMatch(/(^|\s)text-accent(\s|$)/)
    for (const [mode, canvas] of [
      ['light', token(light, 'canvas')],
      ['dark', token(dark, 'canvas')],
    ] as const) {
      const tokens = mode === 'light' ? light : dark
      const tint = compositeOver(parseHex(token(tokens, 'accent')), 0.1, parseHex(canvas))
      expectText(token(tokens, 'accent-text'), toHex(tint), `${mode} accent badge`)
    }
  })
})

describe('tokens.css — focus ring and restored overlay', () => {
  it('passes the 3:1 non-text floor for the focus ring (F6)', () => {
    expectNonText(token(light, 'focus'), token(light, 'canvas'), 'light focus/canvas')
    expectNonText(token(dark, 'focus'), token(dark, 'canvas'), 'dark focus/canvas')
    expectNonText(token(dark, 'focus'), HEROUI_DARK_BG, 'dark focus/HeroUI background')
  })

  it('restores solid HeroUI overlay pairs now that --overlay is deleted', () => {
    // Light: white surface + eclipse text; dark: eclipse surface + snow text.
    expectText(ECLIPSE, '#ffffff', 'light overlay text')
    expectText(SNOW, ECLIPSE, 'dark overlay text')
  })
})
