import { currencyCode, formatMinor } from '../../lib/money'

/**
 * Render a backend-returned minor-unit amount exactly as returned.
 * A missing amount renders "unavailable" — never a fake zero (BFF contract
 * §2.2: a page must never silently show 0 for a source it could not read).
 */
export function Money({
  amountMinor,
  currency,
}: {
  amountMinor: number | bigint | string | null | undefined
  currency: string | null | undefined
}) {
  const formatted = formatMinor(amountMinor, currency)
  if (formatted === null) {
    const hasAmount = amountMinor !== null && amountMinor !== undefined && amountMinor !== ''
    return (
      <span className="text-fg-muted">
        {hasAmount && !currencyCode(currency) ? 'Unknown currency' : 'unavailable'}
      </span>
    )
  }
  return <span className="font-mono">{formatted}</span>
}
