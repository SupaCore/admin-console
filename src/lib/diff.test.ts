import { describe, expect, it } from 'vitest'
import { diffFields } from './diff'

describe('diffFields — checker diff, changed fields only', () => {
  it('lists only changed fields with plain labels', () => {
    const rows = diffFields(
      { rateBps: 10, currency: 'NGN', capFee: 500 },
      { rateBps: 25, currency: 'NGN', capFee: 500 },
      [
        { key: 'rateBps', label: 'Fee rate' },
        { key: 'currency', label: 'Currency' },
        { key: 'capFee', label: 'Highest fee' },
      ],
    )
    expect(rows).toEqual([{ key: 'rateBps', label: 'Fee rate', before: '10', after: '25' }])
  })

  it('shows Not set for a new value and formats money', () => {
    const rows = diffFields(null, { maxExposure: 1050 }, [
      { key: 'maxExposure', label: 'Highest exposure', format: (v) => `USD ${Number(v) / 100}` },
    ])
    expect(rows[0]).toEqual({ key: 'maxExposure', label: 'Highest exposure', before: 'Not set', after: 'USD 10.5' })
  })
})
