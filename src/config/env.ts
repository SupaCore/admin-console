import { ApiError } from '../api/errors'

/**
 * Runtime environment for the Admin Console.
 *
 * `VITE_API_URL` is the only `VITE_*` variable the browser needs for
 * API access (BFF contract §2.1); the optional boolean
 * `VITE_TELEMETRY_ENABLED` flag (A5, read in src/telemetry) is the
 * one other build-time variable, and it carries no secret. OIDC issuer / client ID live server-side in the BFF (N-05,
 * server-managed session) — they are deliberately NOT `VITE_*` vars, and
 * this file must never gain one. No token, key or secret may ever be read
 * here: the browser holds no credentials at all.
 *
 * A production build with a missing `VITE_API_URL` fails in `vite.config.ts`
 * (fail the build, never ship a broken app). At runtime this throws a typed
 * `config` error so the page can render the not-configured state instead of
 * crashing or calling a guessed URL.
 */
export function getApiBaseUrl(): string {
  const raw = import.meta.env.VITE_API_URL as string | undefined
  const url = raw?.trim()
  if (!url) {
    throw new ApiError({
      kind: 'config',
      status: 0,
      code: 'missing api url',
      message:
        'VITE_API_URL is not set. Copy .env.example to .env.local and set it to the api-gateway URL.',
    })
  }
  return url.replace(/\/+$/, '')
}

/**
 * Environment pill label for the header. `VITE_ENVIRONMENT_LABEL`
 * (build-time, no secret) wins; otherwise derive from the host so a
 * local or staging deployment never presents as production.
 * Deployments on a production-looking host that are not production
 * MUST set VITE_ENVIRONMENT_LABEL at build time.
 */
export function environmentLabel(
  hostname?: string,
  override?: string,
  apiUrl?: string,
): string {
  const label = (
    override ??
    (import.meta.env.VITE_ENVIRONMENT_LABEL as string | undefined)
  )?.trim()
  if (label) return label
  const host = (
    hostname ?? (typeof window !== 'undefined' ? window.location.hostname : '')
  ).toLowerCase()
  const api = (apiUrl ?? (import.meta.env.VITE_API_URL as string | undefined) ?? '').toLowerCase()
  if (host === 'localhost' || host === '127.0.0.1' || host.endsWith('.local')) return 'Local'
  // The staging deployment lives on admin.supacore.xyz / api.supacore.xyz
  // (neither hostname contains "staging"), which is how the pill came
  // to read "Production" on staging. A production deployment MUST set
  // VITE_ENVIRONMENT_LABEL=Production at build time; without that
  // explicit label we never claim Production — Staging is the safe
  // default for every unlabelled host.
  if (
    host.includes('staging') ||
    api.includes('staging') ||
    host === 'supacore.xyz' ||
    host.endsWith('.supacore.xyz') ||
    api.includes('.supacore.xyz')
  ) {
    return 'Staging'
  }
  return 'Staging'
}
