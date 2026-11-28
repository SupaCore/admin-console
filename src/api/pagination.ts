import type { PageInfo, PageParams } from './types'

/**
 * Pagination helpers (BFF contract §2.3).
 *
 * - `?page=1&pageSize=25`, default `pageSize=25`, maximum `pageSize=100`.
 * - A request above 100 is clamped to 100, not rejected.
 * - No unbounded list fetch, ever: every list call goes through here.
 */
export const DEFAULT_PAGE_SIZE = 25
export const MAX_PAGE_SIZE = 100

export function clampPageSize(pageSize: number | undefined): number {
  if (pageSize === undefined || Number.isNaN(pageSize) || pageSize < 1) {
    return DEFAULT_PAGE_SIZE
  }
  return Math.min(Math.floor(pageSize), MAX_PAGE_SIZE)
}

export function clampPage(page: number | undefined): number {
  if (page === undefined || Number.isNaN(page) || page < 1) return 1
  return Math.floor(page)
}

/** Build the query string for a list call (page params + caller filters). */
export function buildListQuery(
  params: PageParams = {},
  filters: Record<string, string | number | undefined> = {},
): string {
  const query = new URLSearchParams()
  query.set('page', String(clampPage(params.page)))
  query.set('pageSize', String(clampPageSize(params.pageSize)))
  if (params.sort) query.set('sort', params.sort)
  for (const [key, value] of Object.entries(filters)) {
    if (value !== undefined && value !== '') query.set(key, String(value))
  }
  return query.toString()
}

/** Normalise a `page` block from an envelope (missing fields fall back sane). */
export function parsePageInfo(page: Partial<PageInfo> | undefined, fallbackSize: number): PageInfo {
  return {
    page: clampPage(page?.page),
    pageSize: clampPageSize(page?.pageSize ?? fallbackSize),
    totalItems: page?.totalItems ?? 0,
    totalPages: page?.totalPages ?? 0,
  }
}
