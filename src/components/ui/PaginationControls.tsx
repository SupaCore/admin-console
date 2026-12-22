import { Button } from '@heroui/react'
import { ListBox, Select } from './Select'
import type { PageInfo } from '../../api'

/**
 * Pagination controls for every list (BFF contract §2.3): pageSize 25
 * default, maximum 100, no unbounded fetch. The page owns the state; this
 * component only renders the controls.
 */
export function PaginationControls({
  page,
  onPageChange,
  onPageSizeChange,
}: {
  page: PageInfo
  onPageChange: (page: number) => void
  onPageSizeChange: (pageSize: number) => void
}) {
  // Defensive normalisation (rewalk23 defect 11): a caller/backend
  // page block with NaN, zero or negative values must never render
  // "Page NaN", "showing 1–0 of 5 items", or enable Next into NaN.
  // totalItems is the truth: a stale totalPages (0 items yet
  // 5 pages) must not render "Page 1 of 5" with Next enabled.
  const pageSize =
    Number.isFinite(page.pageSize) && page.pageSize > 0
      ? Math.floor(page.pageSize)
      : 25
  const totalItems =
    Number.isFinite(page.totalItems) && page.totalItems > 0
      ? Math.floor(page.totalItems)
      : 0
  const totalPages = totalItems > 0 ? Math.ceil(totalItems / pageSize) : 1
  const requestedPage =
    Number.isFinite(page.page) && page.page > 0 ? Math.floor(page.page) : 1
  const current = Math.min(requestedPage, totalPages)
  // A non-standard page size a caller actually uses (10, 20, …) is
  // a real option, not a selected key with no matching item.
  const pageSizeOptions = [...new Set([25, 50, 100, pageSize])].sort(
    (a, b) => a - b,
  )
  // One text node: JSX fragments around expressions rendered as
  // "Page1of1" in the acceptance walk — spacing must not depend
  // on how the fragments collapse.
  const pageText =
    `Page ${current.toLocaleString('en-GB')} of ${totalPages.toLocaleString('en-GB')}` +
    (totalItems > 0
      ? ` — showing ${((current - 1) * pageSize + 1).toLocaleString('en-GB')}–${Math.min(current * pageSize, totalItems).toLocaleString('en-GB')} of ${totalItems.toLocaleString('en-GB')} item${totalItems === 1 ? '' : 's'}`
      : ' — no items')
  return (
    <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-3 border-t border-line px-1 pt-4">
      <Button
        variant="secondary"
        size="sm"
        isDisabled={current <= 1}
        onPress={() => onPageChange(current - 1)}
      >
        Previous
      </Button>
      <span
        className="min-w-0 flex-1 break-words text-sm text-fg-muted sm:flex-none"
        aria-live="polite"
      >
        {pageText}
      </span>
      <Button
        variant="secondary"
        size="sm"
        isDisabled={current >= totalPages}
        onPress={() => onPageChange(current + 1)}
      >
        Next
      </Button>
      <label className="flex min-w-0 flex-wrap items-center gap-2 text-sm text-fg-muted sm:ml-auto">
        Per page
        <Select
          aria-label="Items per page"
          selectedKey={String(pageSize)}
          onSelectionChange={(key) => {
            const next = Number(key)
            if (Number.isFinite(next) && next > 0) onPageSizeChange(next)
          }}
          className="w-28 max-w-full sm:w-32"
        >
          <Select.Trigger>
            <Select.Value>
              {() => `${pageSize} per page`}
            </Select.Value>
            <Select.Indicator />
          </Select.Trigger>
          <Select.Popover>
            <ListBox>
              {pageSizeOptions.map((size) => (
                <ListBox.Item key={String(size)} id={String(size)} textValue={`${size} per page`}>
                  {`${size} per page`}
                </ListBox.Item>
              ))}
            </ListBox>
          </Select.Popover>
        </Select>
      </label>
    </div>
  )
}
