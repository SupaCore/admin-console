import { describe, expect, it } from 'vitest'
import {
  allReturned,
  groupCount,
  groupTotal,
  isOpenAlert,
  isOpenBreak,
  isPendingKyb,
  pendingKybCount,
  scopedCount,
  summaryCount,
} from './summaryCounts'

describe('summaryCounts', () => {
  it('reads numeric fields and treats absent/null as undefined', () => {
    expect(summaryCount({ open: 7 }, 'open')).toBe(7)
    expect(summaryCount({ kybPending: null }, 'kybPending')).toBeUndefined()
    expect(summaryCount(undefined, 'total')).toBeUndefined()
    expect(summaryCount({}, 'total')).toBeUndefined()
  })

  it('sums grouped counts case-insensitively; missing key in a present group is zero', () => {
    const byStatus = { ACTIVE: 3, suspended: 1, pending: 2 }
    expect(groupCount(byStatus, 'active')).toBe(3)
    expect(groupCount(byStatus, 'active', 'Suspended')).toBe(4)
    expect(groupCount(byStatus, 'revoked')).toBe(0)
    expect(groupCount(null, 'active')).toBeUndefined()
    expect(groupCount(undefined, 'active')).toBeUndefined()
    expect(groupTotal(byStatus)).toBe(6)
    expect(groupTotal(null)).toBeUndefined()
  })

  it('open alert = not resolved and not suppressed (acknowledged counts)', () => {
    expect(isOpenAlert({ status: 'open' })).toBe(true)
    expect(isOpenAlert({ status: 'acknowledged' })).toBe(true)
    expect(isOpenAlert({ status: 'firing' })).toBe(true)
    expect(isOpenAlert({})).toBe(true)
    expect(isOpenAlert({ status: 'resolved' })).toBe(false)
    expect(isOpenAlert({ status: 'suppressed' })).toBe(false)
    expect(isOpenAlert({ status: 'open', suppressed: true })).toBe(false)
  })

  it('open break = not resolved (explained counts)', () => {
    expect(isOpenBreak('open')).toBe(true)
    expect(isOpenBreak('explained')).toBe(true)
    expect(isOpenBreak('resolved')).toBe(false)
    expect(isOpenBreak('RESOLVED')).toBe(false)
  })

  it('pending KYB = pending + waiting + additional-info, one definition', () => {
    expect(
      pendingKybCount({ pending: 2, waiting: 3, additional_info_required: 4, approved: 9 }),
    ).toBe(9)
    expect(pendingKybCount({ additional_info: 1 })).toBe(1)
    expect(pendingKybCount({ approved: 9 })).toBe(0)
    expect(pendingKybCount(null)).toBeUndefined()
    expect(pendingKybCount(undefined)).toBeUndefined()
    expect(isPendingKyb('WAITING')).toBe(true)
    expect(isPendingKyb('ADDITIONAL_INFO_REQUIRED')).toBe(true)
    expect(isPendingKyb('APPROVED')).toBe(false)
  })

  it('allReturned trusts summary total, then page.totalItems, then length < cap', () => {
    expect(allReturned({ summaryTotal: 120, returned: 100 })).toBe(false)
    expect(allReturned({ summaryTotal: 80, returned: 80 })).toBe(true)
    expect(allReturned({ pageTotalItems: 120, returned: 100 })).toBe(false)
    expect(allReturned({ pageTotalItems: 2, returned: 2 })).toBe(true)
    // Absent summary and absent/zero page block: the 100-row cap decides.
    expect(allReturned({ returned: 100 })).toBe(false)
    expect(allReturned({ pageTotalItems: 0, returned: 100 })).toBe(false)
    expect(allReturned({ returned: 99 })).toBe(true)
    expect(allReturned({ returned: 2 })).toBe(true)
  })

  it('prefers full-set value and labels the fallback as page scope', () => {
    expect(scopedCount(42, 5)).toEqual({ value: 42, scope: 'full' })
    expect(scopedCount(0, 5)).toEqual({ value: 0, scope: 'full' })
    expect(scopedCount(undefined, 5)).toEqual({ value: 5, scope: 'page' })
  })
})
