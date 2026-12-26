import { describe, expect, it } from 'vitest'
import { plainComplianceText, plainPerson, shortRef } from './ComplianceCaseDetail'

describe('Compliance case detail plain labels (re-walk fix)', () => {
  it('dispositions, people and references are plain', () => {
    expect(plainComplianceText('TRUE_MATCH')).toBe('True match')
    expect(plainPerson('12345678-1234-4234-8234-123456789abc')).toContain('Name not reported')
    expect(shortRef('12345678-1234-4234-8234-123456789abc')).toBe('Ref 12345678…')
  })
})
