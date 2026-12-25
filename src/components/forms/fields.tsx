/**
 * Structured form fields (redesign Wave 1): labelled text/select inputs
 * with plain-language labels. No raw JSON, no free-text status codes —
 * every constrained value is a picker. Required fields carry a marker
 * and inline validation errors render under the field.
 */
import { plainLabel } from '../../lib/labels'

export function TextField({
  label,
  value,
  onChange,
  placeholder,
  disabled,
  hint,
  required,
  error,
  type,
  onBlur,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  placeholder?: string
  disabled?: boolean
  hint?: string
  required?: boolean
  error?: string | null
  type?: string
  onBlur?: () => void
}) {
  return (
    <label className="flex flex-col gap-1 text-sm">
      <span className="font-semibold text-fg">
        {label}
        {required ? (
          <span aria-hidden className="text-danger-text">
            {' *'}
          </span>
        ) : null}
      </span>
      <input
        aria-label={label}
        aria-required={required || undefined}
        aria-invalid={error ? true : undefined}
        type={type}
        className="rounded-[var(--radius-control)] border border-line-strong bg-canvas-elevated px-3 py-2 text-fg disabled:cursor-not-allowed disabled:bg-canvas-subtle disabled:text-fg-muted"
        disabled={disabled}
        placeholder={placeholder}
        value={value}
        onBlur={onBlur}
        onChange={(event) => onChange(event.target.value)}
      />
      {error ? (
        <span className="text-xs font-medium text-danger-text" role="alert">
          {error}
        </span>
      ) : hint ? (
        <span className="text-xs text-fg-muted">{hint}</span>
      ) : null}
    </label>
  )
}

export function SelectField({
  label,
  value,
  onChange,
  options,
  disabled,
  required,
  error,
  onBlur,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  options: { value: string; label: string }[]
  disabled?: boolean
  required?: boolean
  error?: string | null
  onBlur?: () => void
}) {
  return (
    <label className="flex flex-col gap-1 text-sm">
      <span className="font-semibold text-fg">
        {label}
        {required ? (
          <span aria-hidden className="text-danger-text">
            {' *'}
          </span>
        ) : null}
      </span>
      <select
        aria-label={label}
        aria-required={required || undefined}
        aria-invalid={error ? true : undefined}
        className="w-full min-w-0 rounded-[var(--radius-control)] border border-line-strong bg-canvas-elevated px-3 py-2 text-fg disabled:cursor-not-allowed disabled:bg-canvas-subtle disabled:text-fg-muted"
        disabled={disabled}
        value={value}
        onBlur={onBlur}
        onChange={(event) => onChange(event.target.value)}
      >
        {/* A chosen value whose option has not loaded yet still
            shows its own (plain) label — a native select would
            otherwise display the first option's name, which is a
            different choice than the one made. */}
        {value && !options.some((option) => option.value === value) ? (
          <option value={value}>{plainLabel(value)}</option>
        ) : null}
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {plainLabel(option.label)}
          </option>
        ))}
      </select>
      {error ? (
        <span className="text-xs font-medium text-danger-text" role="alert">
          {error}
        </span>
      ) : null}
    </label>
  )
}
