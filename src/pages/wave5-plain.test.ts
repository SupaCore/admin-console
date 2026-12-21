import { describe, expect, it } from 'vitest'
import { formatFigureValue, plainAction, plainActor, plainEventType, plainFigureLabel, plainServiceName, shortId, cleanText, displayText, isValidEmail, maskPii, signoffLabel, expiryLabel } from './wave5-plain'

describe('wave5 plain-language helpers', () => {
  it('shortens IDs to a secondary reference', () => {
    expect(shortId('3ebc7f73-1234-5678-9abc-def012345678')).toBe('3ebc7f73…')
    expect(shortId('abc')).toBe('abc')
    expect(shortId(null)).toBe('—')
    expect(shortId(undefined)).toBe('—')
  })

  it('labels known actions in plain language', () => {
    expect(plainAction('settlement.retry')).toBe('Retry a settlement')
    expect(plainAction('month-end.close')).toBe('Close the month')
    expect(plainAction('admin.settings.updated')).toBe('Settings updated')
    expect(plainAction('settlement.initiated')).toBe('Settlement initiated')
    expect(plainAction(undefined)).toBe('Action not reported')
  })

  it('shows actors name-first without inventing names', () => {
    expect(plainActor('praise.folorunso@example.com')).toBe('Praise Folorunso')
    expect(plainActor('settlement-engine')).toBe('Settlements')
    expect(plainActor('3ebc7f73-1234-5678-9abc-def012345678')).toBe('Name not reported (ref 3ebc7f73…)')
    expect(plainActor(null)).toBe('Not reported')
    expect(plainActor('')).toBe('Not reported')
  })

  it('names services in plain language', () => {
    expect(plainServiceName('ledger-engine')).toBe('Ledger')
    expect(plainServiceName('api-gateway')).toBe('API gateway')
    expect(plainServiceName('some-new-service')).toBe('Some new service')
    expect(plainServiceName(undefined)).toBe('Service not reported')
  })

  it('never renders undefined or [object Object] for figures', () => {
    expect(formatFigureValue(undefined)).toBe('unavailable')
    expect(formatFigureValue(null)).toBe('unavailable')
    expect(formatFigureValue(0)).toBe('0')
    expect(formatFigureValue(1250000)).toBe('1,250,000')
    expect(formatFigureValue([{ date: '2026-12-01' }])).toBe('1 entry')
    expect(formatFigureValue({ total: 1 })).toBe('see detail below')
    expect(plainFigureLabel('totalVolume')).toContain('Total settled volume')
    expect(plainFigureLabel('openBreaks')).toBe('Open reconciliation breaks')
  })

  it('labels event types plainly', () => {
    expect(plainEventType('settlement.completed.v1')).toBe('Settlement completed')
    expect(plainEventType(undefined)).toBe('Event type not reported')
  })
})


describe('walkthrough 21 Dec helpers', () => {
  it('cleans placeholder strings and masks PII', () => {
    expect(cleanText('undefined')).toBeNull()
    expect(cleanText('[object Object]')).toBeNull()
    expect(displayText(null)).toBe('Not reported')
    expect(isValidEmail('a@example.com')).toBe(true)
    expect(isValidEmail('not-an-email')).toBe(false)
    expect(maskPii('praise@example.com')).toBe('p***@example.com')
    expect(maskPii('+234 801 234 5678')).toBe('***5678')
  })
  it('sign-off and expiry labels never print undefined', () => {
    expect(signoffLabel([{ by: 'u1' }], 0, undefined, () => 'Maker')).toContain('total not reported')
    expect(signoffLabel([{ by: 'u1' }], 2, ['admin'], () => 'Maker')).toContain('role not reported')
    expect(signoffLabel([], 2, ['admin', 'compliance'], () => 'Maker')).toContain('0 of 2 sign-offs')
    expect(expiryLabel(undefined, 'pending')).toBe('No expiry reported')
    expect(expiryLabel('2020-01-01T00:00:00Z', 'pending')).toContain('Expired')
  })
})
