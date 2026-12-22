import { useEffect, useState, type ComponentProps, type ReactElement } from 'react'
import { ListBox, Select as HeroSelect } from '@heroui/react'

/**
 * Shared Select (W4, Stage 1 — design system).
 *
 * HeroUI v3's `Select` with one pin: the dropdown popover always carries
 * the solid floating-surface classes (`bg-overlay
 * text-overlay-foreground`). HeroUI's `.select__popover` already renders on
 * `var(--overlay)`, and the console's `tokens.css` no longer redefines
 * `--overlay` (it used to mean the mobile-nav scrim — that is `--scrim`
 * now), so the token fix alone corrects the rendering. This wrapper is
 * belt-and-braces: it makes the surface explicit, gives the popover a
 * testable class, and gives every Select in the console one import to use.
 *
 * All Select usages (PaginationControls, ThemeToggle, Settlements,
 * LedgerCorrections) import from here, never directly from '@heroui/react'.
 * `ListBox` is re-exported alongside so call sites need only this import.
 *
 * Implementation note: the wrapper is a NEW function component with the
 * HeroUI statics copied onto it. It deliberately does NOT
 * `Object.assign(HeroSelect, …)` — that would mutate HeroUI's shared
 * `Select` object, and replacing `HeroSelect.Popover` in place would make
 * the wrapper render itself (infinite recursion → OOM).
 */
function ConsoleSelectPopover(props: ComponentProps<typeof HeroSelect.Popover>) {
  const { className, ...rest } = props
  return (
    <HeroSelect.Popover
      {...rest}
      className={['bg-overlay text-overlay-foreground', className].filter(Boolean).join(' ')}
    />
  )
}

type ConsoleSelectProps = ComponentProps<typeof HeroSelect>

function ConsoleSelectInner(props: ConsoleSelectProps): ReactElement {
  return <HeroSelect {...props} />
}

const UUID_LIKE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Value with one pin: while the option list is still loading, React
 * Aria falls back to showing the selected KEY — for institution /
 * asset pickers that key is a raw UUID flashing on screen. Show a
 * plain loading label instead; the name replaces it when options land.
 */
function ConsoleSelectValue(props: ComponentProps<typeof HeroSelect.Value>) {
  const { children, ...rest } = props
  // "Loading choice…" must always resolve: if the option list
  // landed without the selected key (or never lands), the label
  // settles on an honest unavailable text instead of spinning
  // forever. The selection itself is untouched.
  const [timedOut, setTimedOut] = useState(false)
  useEffect(() => {
    const timer = window.setTimeout(() => setTimedOut(true), 3000)
    return () => window.clearTimeout(timer)
  }, [])
  if (children) return <HeroSelect.Value {...rest}>{children}</HeroSelect.Value>
  return (
    <HeroSelect.Value {...rest}>
      {({ selectedText, state }) => {
        const st = state as
          | {
              selectedKey?: unknown
              value?: unknown
              selectionManager?: { selectedKeys?: Iterable<unknown> }
            }
          | undefined
        const selectedKey =
          st?.selectedKey ??
          st?.value ??
          (st?.selectionManager?.selectedKeys
            ? [...st.selectionManager.selectedKeys][0]
            : undefined)
        const hasSelection = selectedKey !== null && selectedKey !== undefined && selectedKey !== ''
        if (hasSelection && (!selectedText?.trim() || UUID_LIKE.test(selectedText.trim()))) {
          const keyText = String(selectedKey).trim()
          // A plain readable key IS the label (per-page "25", a
          // status code): show it at once instead of loading /
          // "name unavailable" forever.
          if (keyText && !UUID_LIKE.test(keyText)) {
            return /^[A-Z][A-Z0-9_\s-]+$/.test(keyText)
              ? keyText.toLowerCase().replace(/[_-]+/g, ' ').replace(/^\w/, (c) => c.toUpperCase())
              : keyText
          }
          return timedOut ? `Selected (ref ${keyText.slice(0, 8)}…)` : 'Loading choice…'
        }
        return selectedText?.trim() ? selectedText : 'Select an option'
      }}
    </HeroSelect.Value>
  )
}

type ConsoleSelect = typeof ConsoleSelectInner & {
  Trigger: typeof HeroSelect.Trigger
  Value: typeof ConsoleSelectValue
  Indicator: typeof HeroSelect.Indicator
  Popover: typeof ConsoleSelectPopover
}

export const Select = ConsoleSelectInner as ConsoleSelect
Select.Trigger = HeroSelect.Trigger
Select.Value = ConsoleSelectValue
Select.Indicator = HeroSelect.Indicator
Select.Popover = ConsoleSelectPopover

export { ListBox }
