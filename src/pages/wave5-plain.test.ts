import { describe, expect, it } from 'vitest'
import {
  formatFigureValue,
  plainAction,
  plainActor,
  plainEventType,
  plainFigureLabel,
  plainServiceName,
  shortId,
} from './wave5-plain'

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
    expect(plainAction(undefined)).toBe('—')
  })

  it('shows actors name-first without inventing names', () => {
    expect(plainActor('praise.folorunso@example.com')).toBe('Praise Folorunso')
    expect(plainActor('settlement-engine')).toBe('Settlements')
    expect(plainActor('3ebc7f73-1234-5678-9abc-def012345678')).toBe('3ebc7f73…')
    expect(plainActor(null)).toBe('System')
    expect(plainActor('')).toBe('System')
  })

  it('names services in plain language', () => {
    expect(plainServiceName('ledger-engine')).toBe('Ledger')
    expect(plainServiceName('api-gateway')).toBe('API gateway')
    expect(plainServiceName('some-new-service')).toBe('Some new service')
    expect(plainServiceName(undefined)).toBe('Unknown service')
  })

  it('never renders undefined or [object Object] for figures', () => {
    expect(formatFigureValue(undefined)).toBe('unavailable')
    expect(formatFigureValue(null)).toBe('unavailable')
    expect(formatFigureValue(0)).toBe('0')
    expect(formatFigureValue(1250000)).toBe('1,250,000')
    expect(formatFigureValue([{ date: '2026-12-01' }])).toBe('1 entry')
    expect(formatFigureValue({ total: 1 })).toBe('see detail below')
    expect(plainFigureLabel('totalVolume')).toContain('Total settled volume')
    expect(plainFigureLabel('openBreaks')).toBe('Open Breaks')
  })

  it('labels event types plainly', () => {
    expect(plainEventType('settlement.completed.v1')).toBe('Settlement completed')
    expect(plainEventType(undefined)).toBe('Event')
  })
})
