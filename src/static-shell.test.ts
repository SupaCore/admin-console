import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { sessionInstitutionDefault } from './pages/wave5-plain'

describe('static boot loader (no shell flash)', () => {
  const html = readFileSync('index.html', 'utf8')
  it('renders only logo + spinner before JS — no header, sidebar or nav', () => {
    expect(html).toContain('/brand/mark.png')
    expect(html).toContain('boot-logo')
    expect(html).toContain('background:#ffffff')
    expect(html).toContain('boot-spinner')
    expect(html).toContain('#6b2bff')
    expect(html).toContain('Loading…')
    expect(html).not.toContain('<div id="root"></div>')
    // Founder walk 16 Dec 2026: the old static shell painted a fake
    // sidebar/header that then swapped to the real shell (shrink flash).
    expect(html).not.toContain('boot-side')
    expect(html).not.toContain('boot-top')
    expect(html).not.toContain('KYB / KYC')
  })
  it('hard-stops via the external watchdog (CSP script-src self)', () => {
    expect(html).toContain('/boot-watchdog.js')
    const watchdog = readFileSync('public/boot-watchdog.js', 'utf8')
    expect(watchdog).toContain('10000')
    expect(watchdog).toContain('Reload page')
  })
})

describe('session institution default (TEST mismatch)', () => {
  const rows = [{ id: 'test-1', institutionId: 'test-1' }, { id: 'inst-session', institutionId: 'inst-session' }]
  it('defaults to session institution, never first/TEST row', () => {
    expect(sessionInstitutionDefault(rows, 'inst-session')).toBe('inst-session')
  })
  it('stays unselected without a matching session institution', () => {
    expect(sessionInstitutionDefault(rows, null)).toBe('')
    expect(sessionInstitutionDefault(rows, 'missing')).toBe('')
    expect(sessionInstitutionDefault(null, 'inst-session')).toBe('')
  })
})
