import { describe, expect, it } from 'vitest'
import { plainComplianceText, plainPerson, shortRef } from './ComplianceInstitutionDetail'

describe('Compliance institution detail plain labels (re-walk fix)', () => {
  it('raw tokens, vendors and ids become plain name-first text', () => {
    expect(plainComplianceText('vendor-live')).toBe('Vendor live')
    expect(plainComplianceText('notabene')).toBe('Notabene')
    expect(plainPerson('ops_alice')).toContain('Name not reported')
    expect(shortRef('acct_123456789')).toBe('Ref acct_123…')
  })
})
