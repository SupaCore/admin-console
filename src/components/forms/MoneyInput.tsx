import { decimalsFor, formatMinorWithDecimals, parseMajorToMinor } from '../../lib/moneyInput'

/**
 * Major-unit amount field (redesign Wave 1).
 *
 * The operator types a normal amount (10.50); the denomination comes
 * from the currency/asset — JPY takes whole amounts, KWD takes three
 * decimals. Conversion to minor units happens on submit via
 * parseMajorToMinor; this field only previews the formatted amount and
 * flags excess precision inline. Users never enter minor units.
 */
export function MoneyInput({
  label,
  value,
  onChange,
  currency,
  decimals,
  disabled,
  ariaLabel,
  allowZero = false,
  required,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  /** Currency/asset code shown with the amount, e.g. USD, JPY, KWD. */
  currency: string
  /** Explicit asset denomination; defaults to the currency exponent. */
  decimals?: number
  disabled?: boolean
  /** Override the accessible name (default "<label> in <currency>"). */
  ariaLabel?: string
  /** Opening-balance fields may legitimately be exactly zero. */
  allowZero?: boolean
  required?: boolean
}) {
  const code = currency.trim().toUpperCase()
  const noCurrency = code === '' || code === '—'
  const resolvedDecimals = decimals ?? decimalsFor(currency)
  const parsed = noCurrency || value.trim() === '' ? null : parseMajorToMinor(value, resolvedDecimals, { allowZero })
  const preview =
    parsed?.ok === true
      ? `${formatMinorWithDecimals(parsed.minor, currency, resolvedDecimals)} — files as ${Number(parsed.minor).toLocaleString('en-US')} minor units; you never type minor units.`
      : null
  const hint = noCurrency
    ? 'Choose a currency first — decimal places depend on it.'
    : resolvedDecimals === 0
      ? `${code} has no minor unit — whole amounts only.`
      : `Up to ${resolvedDecimals} decimal place${resolvedDecimals === 1 ? '' : 's'}.`

  return (
    <label className="flex flex-col gap-1 text-sm">
      <span className="font-semibold text-fg">
        {noCurrency ? label : `${label} (${code})`}
        {required ? <span aria-hidden className="text-danger-text"> *</span> : null}
      </span>
      <input
        aria-label={ariaLabel ?? (noCurrency ? label : `${label} in ${code}`)}
        className="rounded-[var(--radius-control)] border border-line-strong bg-canvas-elevated px-3 py-2 font-mono text-fg disabled:cursor-not-allowed disabled:bg-canvas-subtle disabled:text-fg-muted"
        disabled={disabled || noCurrency}
        inputMode="decimal"
        placeholder={noCurrency ? 'Choose currency first' : resolvedDecimals === 0 ? '500' : `10.${'0'.repeat(resolvedDecimals)}`}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
      {parsed && !parsed.ok ? (
        <span className="text-xs text-danger-text">{parsed.error}</span>
      ) : preview ? (
        <span className="text-xs text-fg-muted">{preview}</span>
      ) : (
        <span className="text-xs text-fg-muted">{hint}</span>
      )}
    </label>
  )
}
