/**
 * Canonical plain labels (acceptance re-walk 22 Dec 2026).
 *
 * One place decides casing so the same backend value never renders
 * as "Xrp" in one table, "xrp" in a chart and "XRP" in a filter.
 * Asset / currency codes and known acronyms stay in capitals;
 * everything else is a plain capitalised phrase. Unknown values say
 * so plainly instead of leaking a raw backend token.
 */

const ACRONYMS: Record<string, string> = {
  api: 'API',
  aml: 'AML',
  cbdc: 'CBDC',
  dlt: 'DLT',
  dvp: 'DvP',
  edd: 'EDD',
  emi: 'EMI',
  eur: 'EUR',
  fx: 'FX',
  gbp: 'GBP',
  id: 'ID',
  iso: 'ISO',
  jpy: 'JPY',
  kyb: 'KYB',
  kyc: 'KYC',
  mfi: 'MFI',
  mle: 'MLE',
  mtls: 'mTLS',
  ngn: 'NGN',
  oauth: 'OAuth',
  psp: 'PSP',
  pvp: 'PvP',
  sepa: 'SEPA',
  swift: 'SWIFT',
  usd: 'USD',
  usdc: 'USDC',
  usdt: 'USDT',
  xrp: 'XRP',
  xrpl: 'XRPL',
}

/** Asset codes that must never be title-cased (TESTUSD, not Testusd). */
const ASSET_CODES: Record<string, string> = {
  testusd: 'TESTUSD',
  testzero: 'TESTZERO',
  testngn: 'TESTNGN',
  testeuro: 'TESTEUR',
  btc: 'BTC',
  eth: 'ETH',
  sol: 'SOL',
  xlm: 'XLM',
  matic: 'MATIC',
  avax: 'AVAX',
  mon: 'MON',
}

const RAIL_NAMES: Record<string, string> = {
  ...ACRONYMS,
  base: 'Base',
  circle: 'Circle',
  ethereum: 'Ethereum',
  mastercard: 'Mastercard',
  monad: 'Monad',
  polygon: 'Polygon',
  sandbox: 'Sandbox',
  solana: 'Solana',
  stellar: 'Stellar',
  visa: 'Visa',
}

const ENVIRONMENT_NAMES: Record<string, string> = {
  sandbox: 'Sandbox',
  testnet: 'Testnet',
  staging: 'Staging',
  production: 'Production',
  prod: 'Production',
  live: 'Live',
  local: 'Local',
  development: 'Development',
  dev: 'Development',
  unknown: 'Environment not reported',
  '': 'Environment not reported',
}

/**
 * The one label for a not-yet-live lifecycle state. "Planned" and
 * "not activated" described the same operator fact in different
 * words across tables, charts and filters (22 Dec re-walk); every
 * surface now uses this exact label.
 */
export const NOT_LIVE_LABEL = 'Planned — Not Activated'

const NOT_LIVE_KEYS = new Set([
  'planned',
  'not_activated',
  'not-activated',
  'not activated',
  'under_development',
  'under-development',
])

/**
 * Activation label for a registry row: the backend's
 * `activationLabel` verbatim when present (backend PR #321
 * contract — 'Planned — Not Activated', 'Not Activated',
 * 'Active', …), else the one canonical UI label for the raw
 * status. Never a second planned wording.
 */
export function activationLabelText(
  backendLabel: string | null | undefined,
  status: string | null | undefined,
): string {
  const label = (backendLabel ?? '').trim()
  if (label) return label
  if (isNotLiveStatus(status)) return NOT_LIVE_LABEL
  return canonicalLabel(status, 'Status not reported')
}

export function isNotLiveStatus(value: string | null | undefined): boolean {
  return NOT_LIVE_KEYS.has((value ?? '').trim().toLowerCase())
}

function wordLabel(word: string): string {
  const lower = word.toLowerCase()
  return (
    ASSET_CODES[lower] ??
    ACRONYMS[lower] ??
    // A short all-caps code the backend sent (NG, US, GBP…) is a
    // code, not a word to title-case.
    (/^[A-Z]{2,6}$/.test(word) ? word : word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
  )
}

/** Plain canonical label for a backend token, e.g. `xrp` → `XRP`. */
export function canonicalLabel(value: string | null | undefined, fallback = 'Not reported'): string {
  const text = (value ?? '').trim()
  if (!text || /^(undefined|null|nan)$/i.test(text)) return fallback
  if (isNotLiveStatus(text)) return NOT_LIVE_LABEL
  if (text.toLowerCase() === 'unknown') return fallback === 'Not reported' ? 'Not reported' : fallback
  return text
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[-_./]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map(wordLabel)
    .join(' ')
}

/** Rail / network name with canonical casing (xrp → XRP, xrpl → XRPL). */
export function railLabel(rail: string | null | undefined): string {
  const text = (rail ?? '').trim()
  if (!text) return 'Rail not reported'
  return RAIL_NAMES[text.toLowerCase()] ?? canonicalLabel(text, 'Rail not reported')
}

/** Environment name with canonical casing (sandbox → Sandbox). */
export function environmentLabelText(environment: string | null | undefined): string {
  const text = (environment ?? '').trim().toLowerCase()
  return ENVIRONMENT_NAMES[text] ?? canonicalLabel(environment, 'Environment not reported')
}

/** Currency / asset code, always capitals (testusd → TESTUSD). */
export function assetCodeLabel(code: string | null | undefined): string {
  const text = (code ?? '').trim()
  if (!text) return 'Not reported'
  return ASSET_CODES[text.toLowerCase()] ?? text.toUpperCase()
}
