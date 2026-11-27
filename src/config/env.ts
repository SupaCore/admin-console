import { ApiError } from '../api/errors'

/**
 * Runtime environment for the Admin Console.
 *
 * `VITE_API_URL` is the ONLY `VITE_*` variable the browser needs (BFF
 * contract §2.1). OIDC issuer / client ID live server-side in the BFF (N-05,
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
