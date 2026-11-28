import { describe, expect, it } from 'vitest'
import {
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  buildListQuery,
  clampPage,
  clampPageSize,
  parsePageInfo,
} from './pagination'

describe('pagination', () => {
  it('defaults to page 1 and pageSize 25', () => {
    expect(clampPage(undefined)).toBe(1)
    expect(clampPageSize(undefined)).toBe(DEFAULT_PAGE_SIZE)
    expect(DEFAULT_PAGE_SIZE).toBe(25)
  })

  it('clamps pageSize to the 100 maximum instead of rejecting', () => {
    expect(clampPageSize(500)).toBe(MAX_PAGE_SIZE)
    expect(MAX_PAGE_SIZE).toBe(100)
    expect(clampPageSize(100)).toBe(100)
  })

  it('clamps invalid page/pageSize to the defaults', () => {
    expect(clampPage(0)).toBe(1)
    expect(clampPage(-3)).toBe(1)
    expect(clampPageSize(0)).toBe(25)
    expect(clampPageSize(Number.NaN)).toBe(25)
  })

  it('builds a list query with page params and filters, omitting empties', () => {
    const query = buildListQuery({ page: 2, pageSize: 50, sort: 'updatedAt:desc' }, {
      status: 'failed',
      rail: '',
      institutionId: undefined,
      q: 'abc',
    })
    const params = new URLSearchParams(query)
    expect(params.get('page')).toBe('2')
    expect(params.get('pageSize')).toBe('50')
    expect(params.get('sort')).toBe('updatedAt:desc')
    expect(params.get('status')).toBe('failed')
    expect(params.get('q')).toBe('abc')
    expect(params.has('rail')).toBe(false)
    expect(params.has('institutionId')).toBe(false)
  })

  it('clamps an oversized pageSize inside the built query', () => {
    const params = new URLSearchParams(buildListQuery({ pageSize: 1000 }))
    expect(params.get('pageSize')).toBe('100')
  })

  it('normalises a page block with sane fallbacks', () => {
    expect(parsePageInfo(undefined, 25)).toEqual({ page: 1, pageSize: 25, totalItems: 0, totalPages: 0 })
    expect(parsePageInfo({ page: 3, pageSize: 10, totalItems: 95, totalPages: 10 }, 25)).toEqual({
      page: 3,
      pageSize: 10,
      totalItems: 95,
      totalPages: 10,
    })
  })
})
