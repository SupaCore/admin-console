import { describe, expect, it } from 'vitest'
import { isUuid, newUuid } from './ids'

describe('isUuid', () => {
  it('accepts a UUID and a generated UUID', () => {
    expect(isUuid('66a09501-0674-4891-9078-bd1454f8cc16')).toBe(true)
    expect(isUuid('1c629b6a-a1a9-481e-a09c-0cd836903a01')).toBe(true)
    expect(isUuid('66A09501-0674-4891-9078-BD1454F8CC16')).toBe(true)
    expect(isUuid(newUuid())).toBe(true)
  })

  it('rejects empty, malformed, and non-UUID strings', () => {
    expect(isUuid('')).toBe(false)
    expect(isUuid('not-a-uuid')).toBe(false)
    expect(isUuid('66a09501-0674-4891-9078-bd1454f8cc1')).toBe(false)
    expect(isUuid('66a09501067448919078bd1454f8cc16')).toBe(false)
    expect(isUuid('66a09501-0674-4891-9078-bd1454f8cc16-extra')).toBe(false)
  })
})
