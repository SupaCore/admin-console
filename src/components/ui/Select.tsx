import { useEffect, useState, type ComponentProps, type ReactElement, type ReactNode } from 'react'
import { ListBox, Select as HeroSelect } from '@heroui/react'
import { canonicalLabel, plainLabel } from '../../lib/labels'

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
 * An opaque id is never a label: a UUID, a long hex string, or a
 * prefixed id carrying digits (`inst_9f3ka82mz`). Readable keys
 * (`pending_review`, `NG-US`, `TESTUSD`, `25`, `P1`) are labels
 * in waiting and are plain-labelled at once instead.
 */
function isOpaqueKey(key: string): boolean {
  const text = key.trim()
  if (UUID_LIKE.test(text)) return true
  if (/^[0-9a-f]{16,}$/i.test(text)) return true
  return (
    text.length >= 8 &&
    !/\s/.test(text) &&
    /[a-z]/i.test(text) &&
    /\d/.test(text) &&
    /[-_]/.test(text)
  )
}

/** Plain label for a readable key: PENDING_KYB → "Pending KYB". */
function readableKeyLabel(key: string): string {
  const text = key.trim()
  // A corridor / jurisdiction pair is a code, not two words:
  // NG-US must not become "Ng us" or "NG US".
  if (/^[A-Z]{2}-[A-Z]{2}$/.test(text)) return text
  if (text.includes('@')) return text
  // A shouting status word is not a code: ACTIVE / FAILED / OPEN
  // lower first (canonicalLabel keeps short all-caps as codes,
  // which is right for NG / GBP / SOL but not for a status).
  // Asset codes still resolve through canonicalLabel's map
  // (testusd → TESTUSD, matic → MATIC).
  if (/^[A-Z0-9_-]+$/.test(text) && !/^[A-Z]{2,3}$/.test(text)) {
    return canonicalLabel(text.toLowerCase())
  }
  return canonicalLabel(text.replace(/:/g, ' '))
}

const RAW_TOKEN =
  /^(?:[A-Z0-9]+(?:[_-][A-Z0-9]+)*|[a-z0-9]+(?:[_-][a-z0-9]+)+|[a-z]+|[a-z]+(?:[A-Z][a-z]+)+)$/

/**
 * The selected option's own label, plain-labelled when the call
 * site echoed the backend token as the label ("open",
 * "timing-difference", "PENDING"). A proper name ("Beta Bank")
 * and a plain phrase pass through verbatim.
 */
function plainSelectedText(text: string): string {
  const trimmed = text.trim()
  return RAW_TOKEN.test(trimmed) ? readableKeyLabel(trimmed) : plainLabel(text)
}

/**
 * Placeholder-ish text a call site may echo while its own list
 * loads. It is never a chosen name: when the selected option's
 * real name is known it must win over every one of these, and a
 * short ref must never shadow a known name either.
 */
const PLACEHOLDER_LABEL =
  /^(?:loading choice|selected name unavailable|name unavailable|loading|unavailable|selected \(ref [^)]*\)|ref \S+…?)[.…]*$/i
function isPlaceholderLabel(text: string): boolean {
  return PLACEHOLDER_LABEL.test(text.trim())
}

type ValueRenderProps = {
  selectedText: string
  isPlaceholder: boolean
  defaultChildren?: ReactNode
  state?: {
    selectedKey?: unknown
    value?: unknown
    selectionManager?: { selectedKeys?: Iterable<unknown> }
  }
}

function selectedKeyOf(state: ValueRenderProps['state']): unknown {
  return (
    state?.selectedKey ??
    state?.value ??
    (state?.selectionManager?.selectedKeys
      ? [...state.selectionManager.selectedKeys][0]
      : undefined)
  )
}

/**
 * Value label (re-walk 23 Dec, defect 1). Rules, in order:
 *
 * - A call-site render prop / static label wins, unless it echoes
 *   the raw key or a raw backend token — then it is sanitised
 *   like the default label. (PaginationControls' "25 per page"
 *   is a real label and is kept.)
 * - No selection: the call site's placeholder ("Choose an
 *   asset", "Loading assets…") via React Aria's
 *   `defaultChildren`. The old wrapper ignored it and always
 *   showed a generic "Select an option".
 * - A selected option's label is shown plain-labelled, never as
 *   the raw token the option echoed.
 * - While the option list is still loading, React Aria has no
 *   label for the selected key. A readable key is plain-labelled
 *   at once; an opaque id shows "Loading choice…" and, if the
 *   name never lands, settles on a short ref — never the full
 *   id, and never spinning forever. The loading window is per
 *   selection: changing to a new unloaded id restarts it (the
 *   old mount-only timer showed the ref label immediately for
 *   any selection made more than 3s after mount).
 */
function SelectValueLabel({
  selectedText,
  isPlaceholder,
  defaultChildren,
  state,
  userChildren,
}: ValueRenderProps & { userChildren?: ReactNode | ((props: never) => ReactNode) }) {
  const selectedKey = selectedKeyOf(state)
  const keyText =
    selectedKey === null || selectedKey === undefined ? '' : String(selectedKey).trim()
  const hasSelection = keyText !== ''
  const opaque = hasSelection && isOpaqueKey(keyText)

  // Per-selection loading window (state adjusted during render
  // when the key changes, so the first paint for a new key is
  // already "Loading choice…", not a stale ref label).
  const [windowFor, setWindowFor] = useState<{ key: string; timedOut: boolean }>({
    key: keyText,
    timedOut: false,
  })
  if (windowFor.key !== keyText) {
    setWindowFor({ key: keyText, timedOut: false })
  }
  useEffect(() => {
    if (!opaque) return
    const timer = window.setTimeout(
      () => setWindowFor({ key: keyText, timedOut: true }),
      3000,
    )
    return () => window.clearTimeout(timer)
  }, [keyText, opaque])
  const timedOut = windowFor.key === keyText && windowFor.timedOut

  const fallback = (): ReactNode => {
    const text = selectedText?.trim() ?? ''
    if (text && !isOpaqueKey(text) && !isPlaceholderLabel(text)) return plainSelectedText(text)
    // A selection whose option has not landed also reports
    // isPlaceholder (no selected item yet) — the selection wins
    // over the placeholder, or an unloaded id would read as
    // "Select an item" instead of loading.
    if (hasSelection) {
      if (opaque) {
        return timedOut ? `Selected (ref ${keyText.slice(0, 8)}…)` : 'Loading choice…'
      }
      return readableKeyLabel(keyText)
    }
    if (isPlaceholder) {
      return defaultChildren ?? 'Select an option'
    }
    return defaultChildren ?? 'Select an option'
  }

  if (typeof userChildren === 'function') {
    const result = (userChildren as (props: ValueRenderProps) => ReactNode)({
      selectedText,
      isPlaceholder,
      defaultChildren,
      state,
    })
    if (typeof result !== 'string') return <>{result}</>
    const text = result.trim()
    // Keep a real label; sanitise an echo of the key / raw token.
    if (text && text !== keyText && !isOpaqueKey(text) && !isPlaceholderLabel(text) && !RAW_TOKEN.test(text)) {
      return <>{result}</>
    }
    return <>{fallback()}</>
  }
  if (userChildren !== undefined && userChildren !== null) {
    // A static label is kept only when it is a real label: a
    // placeholder/ref/raw token echoed by the call site must not
    // shadow the chosen option's known name.
    if (typeof userChildren === 'string') {
      const text = userChildren.trim()
      if (!text || isPlaceholderLabel(text) || isOpaqueKey(text) || RAW_TOKEN.test(text)) {
        return <>{fallback()}</>
      }
      return <>{plainLabel(userChildren)}</>
    }
    return <>{userChildren}</>
  }
  return <>{fallback()}</>
}

function ConsoleSelectValue(props: ComponentProps<typeof HeroSelect.Value>) {
  const { children, ...rest } = props
  return (
    <HeroSelect.Value {...rest}>
      {(renderProps: ValueRenderProps) => (
        <SelectValueLabel
          {...renderProps}
          userChildren={children as ReactNode | ((props: never) => ReactNode)}
        />
      )}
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
