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
  const { pageSize, totalItems } = page
  // totalItems is the truth: a stale totalPages (0 items yet
  // 5 pages) must not render "Page 1 of 5" with Next enabled.
  // Clamp to the computed page count; no items is one page.
  const totalPages =
    totalItems > 0 && pageSize > 0 ? Math.ceil(totalItems / pageSize) : 1
  const current = Math.min(Math.max(page.page, 1), Math.max(totalPages, 1))
  // One text node: JSX fragments around expressions rendered as
  // "Page1of1" in the acceptance walk — spacing must not depend
  // on how the fragments collapse.
  const pageText =
    `Page ${current.toLocaleString('en-GB')} of ${Math.max(totalPages, 1).toLocaleString('en-GB')}` +
    (totalItems > 0
      ? ` — showing ${((current - 1) * pageSize + 1).toLocaleString('en-GB')}–${Math.min(current * pageSize, totalItems).toLocaleString('en-GB')} of ${totalItems.toLocaleString('en-GB')} items`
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
      <span className="min-w-0 flex-1 text-sm text-fg-muted sm:flex-none" aria-live="polite">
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
      <label className="flex items-center gap-2 text-sm text-fg-muted sm:ml-auto">
        Per page
        <Select
          aria-label="Items per page"
          selectedKey={String(pageSize)}
          onSelectionChange={(key) => {
            const next = Number(key)
            if (Number.isFinite(next)) onPageSizeChange(next)
          }}
          className="w-32"
        >
          <Select.Trigger>
            <Select.Value>
              {({ selectedText }: { selectedText?: string }) =>
                `${selectedText?.trim() || pageSize} per page`
              }
            </Select.Value>
            <Select.Indicator />
          </Select.Trigger>
          <Select.Popover>
            <ListBox>
              {[25, 50, 100].map((size) => (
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
