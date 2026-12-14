/**
 * Structured form fields (redesign Wave 1): labelled text/select inputs
 * with plain-language labels. No raw JSON, no free-text status codes —
 * every constrained value is a picker.
 */

export function TextField({
  label,
  value,
  onChange,
  placeholder,
  disabled,
  hint,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  placeholder?: string
  disabled?: boolean
  hint?: string
}) {
  return (
    <label className="flex flex-col gap-1 text-sm">
      <span className="font-semibold text-fg">{label}</span>
      <input
        aria-label={label}
        className="rounded-[var(--radius-control)] border border-line-strong bg-canvas-elevated px-3 py-2 text-fg disabled:opacity-50"
        disabled={disabled}
        placeholder={placeholder}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
      {hint ? <span className="text-xs text-fg-muted">{hint}</span> : null}
    </label>
  )
}

export function SelectField({
  label,
  value,
  onChange,
  options,
  disabled,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  options: { value: string; label: string }[]
  disabled?: boolean
}) {
  return (
    <label className="flex flex-col gap-1 text-sm">
      <span className="font-semibold text-fg">{label}</span>
      <select
        aria-label={label}
        className="rounded-[var(--radius-control)] border border-line-strong bg-canvas-elevated px-3 py-2 text-fg disabled:opacity-50"
        disabled={disabled}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  )
}
