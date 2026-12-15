import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { sessionInstitutionDefault } from './pages/wave5-plain'

describe('static shell never blank', () => {
  const html = readFileSync('index.html', 'utf8')
  it('renders logo, name, purple, nav and loading before JS', () => {
    expect(html).toContain('/brand/mark.png')
    expect(html).toContain('boot-logo')
    expect(html).toContain('background:#ffffff')
    expect(html).toContain('SupaCore')
    expect(html).toContain('#6b2bff')
    expect(html).toContain('KYB / KYC')
    expect(html).toContain('Loading…')
    expect(html).not.toContain('<div id="root"></div>')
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
