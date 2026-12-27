import { useMemo, useState } from 'react'
import { plainLabel } from '../../lib/labels'

/**
 * Name-first picker (redesign Wave 1 structured forms).
 *
 * Operators search and pick by NAME — institution, asset, account —
 * never by typing a raw UUID. The selected id rides behind the label;
 * the id is shown small in the option detail only, for disambiguation.
 * Filtering is instant/local over the already-loaded reference list.
 */
export type NamePickerOption = {
  id: string
  label: string
  detail?: string
}

export function NamePicker({
  label,
  options,
  value,
  onChange,
  placeholder,
  disabled,
  required,
  error,
  emptyText = 'No matches. Try a different name.',
}: {
  label: string
  options: NamePickerOption[]
  value: string
  onChange: (id: string) => void
  placeholder?: string
  disabled?: boolean
  required?: boolean
  error?: string | null
  emptyText?: string
}) {
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const selected = options.find((option) => option.id === value)
  // The chosen name is remembered: if the option list reloads or
  // is briefly empty, the picker keeps showing the name the
  // operator chose — never a blank, a raw id or a loading label.
  // A different value from outside never inherits the stale name.
  const [remembered, setRemembered] = useState<{ id: string; label: string } | null>(null)
  if (selected && (remembered?.id !== selected.id || remembered.label !== selected.label)) {
    setRemembered({ id: selected.id, label: selected.label })
  }
  const chosenLabel = selected
    ? plainLabel(selected.label)
    : remembered && remembered.id === value && value
      ? plainLabel(remembered.label)
      : undefined
  const matches = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (!needle) return options
    return options.filter(
      (option) =>
        option.label.toLowerCase().includes(needle) ||
        (option.detail ?? '').toLowerCase().includes(needle),
    )
  }, [options, query])

  return (
    <div className="relative flex flex-col gap-1 text-sm">
      <span className="text-fg-muted">
        {label}
        {required ? <span aria-hidden className="text-danger-text"> *</span> : null}
      </span>
      <input
        aria-label={label}
        aria-required={required || undefined}
        aria-invalid={error ? true : undefined}
        className="rounded-[var(--radius-control)] border border-line bg-canvas-elevated px-3 py-2 text-fg disabled:cursor-not-allowed disabled:bg-canvas-subtle disabled:text-fg-muted"
        disabled={disabled}
        placeholder={placeholder ?? `Search ${label.toLowerCase()} by name`}
        value={open ? query : (chosenLabel ?? query)}
        onFocus={() => {
          setOpen(true)
          setQuery('')
        }}
        onBlur={() => {
          // Delay so an option click registers before the list closes.
          window.setTimeout(() => setOpen(false), 150)
        }}
        onChange={(event) => {
          setQuery(event.target.value)
          setOpen(true)
          if (value) onChange('')
        }}
      />
      {error ? <span className="text-xs font-medium text-danger-text" role="alert">{error}</span> : null}
      {open && !disabled ? (
        <ul
          aria-label={`${label} options`}
          className="glass-strong absolute top-full z-20 mt-1 max-h-56 w-full min-w-0 overflow-auto rounded-[var(--radius-inner)] border border-line shadow-[var(--shadow)]"
        >
          {matches.length === 0 ? (
            <li className="px-3 py-2 text-fg-muted">{emptyText}</li>
          ) : (
            matches.map((option) => (
              <li key={option.id}>
                <button
                  type="button"
                  className="flex w-full flex-col items-start px-3 py-2 text-left hover:bg-canvas-subtle"
                  onMouseDown={(event) => {
                    // mousedown fires before the input blur that closes
                    // the list, so the pick cannot be lost to the blur.
                    event.preventDefault()
                    onChange(option.id)
                    setRemembered({ id: option.id, label: option.label })
                    setQuery('')
                    setOpen(false)
                  }}
                >
                  <span className="min-w-0 break-words text-fg">{plainLabel(option.label)}</span>
                  {option.detail ? (
                    <span className="text-xs text-fg-muted">{option.detail}</span>
                  ) : null}
                </button>
              </li>
            ))
          )}
        </ul>
      ) : null}
    </div>
  )
}
