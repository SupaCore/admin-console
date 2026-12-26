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
  ach: 'ACH',
  csv: 'CSV',
  dns: 'DNS',
  hsm: 'HSM',
  iban: 'IBAN',
  json: 'JSON',
  jwt: 'JWT',
  kms: 'KMS',
  kpi: 'KPI',
  mfa: 'MFA',
  otp: 'OTP',
  pdf: 'PDF',
  rtgs: 'RTGS',
  sla: 'SLA',
  sms: 'SMS',
  sql: 'SQL',
  sso: 'SSO',
  tls: 'TLS',
  url: 'URL',
  utc: 'UTC',
  xml: 'XML',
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
  doge: 'DOGE',
  link: 'LINK',
  usdc: 'USDC',
  usdt: 'USDT',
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
    // code, not a word to title-case. A 4+ letter all-caps word
    // (ACTIVE, OPEN, CLOSED, FAILED) is a status word and is
    // title-cased; known codes/acronyms resolve via the maps above.
    (/^[A-Z]{2,3}$/.test(word) ? word : word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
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

const RAW_LABEL_TOKEN =
  /^(?:[A-Z0-9]+(?:[_-][A-Z0-9]+)*|[a-z0-9]+(?:[_-][a-z0-9]+)+|[a-z]+|[a-z]+(?:[A-Z][a-z]+)+)$/

/**
 * Plain label for a chosen/selected value, whatever spelling the
 * call site echoed. A raw backend token ("pending_review",
 * "timing-difference", "ACTIVE", "open") is humanised; a proper
 * name ("Beta Bank") and a plain phrase the call site chose
 * ("Waiting for a decision", "25 per page") pass through verbatim;
 * an all-lowercase phrase ("waiting for a decision") is
 * sentence-cased with acronyms kept. A corridor pair (NG-US) and
 * an email stay exactly as recorded.
 */
export function plainLabel(value: string | null | undefined, fallback = 'Not reported'): string {
  const text = (value ?? '').trim()
  if (!text || /^(undefined|null|nan)$/i.test(text)) return fallback
  if (/^[A-Z]{2}-[A-Z]{2}$/.test(text) || text.includes('@')) return text
  if (RAW_LABEL_TOKEN.test(text)) {
    // A shouting token is a status, not a code: lower it first so
    // canonical casing title-cases words (ACTIVE -> Active), while
    // asset/acronym maps still win (TESTUSD, KYB).
    return canonicalLabel(/^[A-Z0-9_-]+$/.test(text) ? text.toLowerCase() : text, fallback)
  }
  if (/^[a-z][a-z\s-]*$/.test(text)) {
    return text
      .split(/(\s+|-)/)
      .map((part, index) => {
        if (/^\s+$/.test(part) || part === '-') return part
        const known = ASSET_CODES[part] ?? ACRONYMS[part]
        if (known) return known
        return index === 0 ? part.charAt(0).toUpperCase() + part.slice(1) : part
      })
      .join('')
  }
  return value as string
}
