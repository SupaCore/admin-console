import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Alert, Button, Card, Link } from '@heroui/react'
import { beginLoginRedirect, clearLoginRedirectGuard, loginNavigator, loginUrl } from '../api'

/**
 * Login (`/login`, B-03 plan §5.2).
 *
 * There are no username / password fields in the console — credentials
 * are entered only on the identity service's page. Founder direction
 * 2026-12-14: with no session the visitor goes straight to the identity
 * service — this page auto-redirects to `GET /api/v1/auth/login?next=`
 * on the gateway and is only seen when the callback failed (`?error=`)
 * or after sign-out (`?signedOut=1`), where it explains and offers a
 * single Sign in button instead of looping. After the identity service
 * signs the user in, the BFF redirects back to the console at `next`.
 *
 * When the callback fails, the BFF redirects here with `?error=<code>`
 * (contract §2.4, e.g. `invalid login state`, `token exchange failed`,
 * `oidc provider unavailable`); the page shows a friendly message for
 * the code instead of the raw error.
 */
const LOGIN_ERRORS: Record<string, string> = {
  'invalid login state':
    'The sign-in request expired or was already used. Please try signing in again.',
  'token exchange failed':
    'SupaCore could not complete the sign-in with the identity service. Please try again.',
  'oidc provider unavailable':
    'The identity service is unreachable right now. Please try again in a moment.',
  'oidc not configured':
    'Sign-in is not configured on this gateway yet. Contact the platform team.',
  'session expired': 'Your session expired. Please sign in again.',
}

function friendlyError(code: string | null): string | null {
  if (!code) return null
  const normalised = code.trim().toLowerCase().replace(/[_-]+/g, ' ')
  if (LOGIN_ERRORS[normalised]) return LOGIN_ERRORS[normalised]
  if (/expir|already used|invalid.*state|state.*invalid/.test(normalised)) {
    return 'That sign-in link has expired or was already used. Please sign in again.'
  }
  // Never show the raw callback code — it means nothing to the reader.
  return 'Sign-in could not be completed. Please sign in again.'
}

export default function Login() {
  const [searchParams] = useSearchParams()
  const next = searchParams.get('next') ?? '/'
  const error = friendlyError(searchParams.get('error'))
  const signedOut = searchParams.get('signedOut') === '1'
  const [loopBlocked, setLoopBlocked] = useState(false)

  useEffect(() => {
    if (!error && !signedOut) {
      // Loop guard: repeated automatic redirects without a session
      // landing stop here with the Sign in button instead of
      // bouncing through the identity service forever.
      if (beginLoginRedirect()) loginNavigator.go(loginUrl(next))
      else setLoopBlocked(true)
    }
  }, [error, signedOut, next])

  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas px-4 py-12">
      <Card className="panel glass w-full max-w-sm rounded-[var(--radius-panel)] border border-line shadow-[var(--shadow)]">
        <Card.Header className="border-b border-line pb-4">
          <div className="flex items-center justify-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-inner)] bg-white ring-1 ring-black/5"><img src="/brand/mark.png" alt="" width={32} height={32} className="h-8 w-8 object-contain" /></span>
            <span className="text-left">
              <span className="block text-base font-semibold leading-tight text-fg">SupaCore</span>
              <span className="block text-xs leading-tight text-fg-muted">Admin Console</span>
            </span>
          </div>
        </Card.Header>
        <Card.Content className="flex flex-col gap-4 pt-4">
          {error ? (
            <Alert>
              <Alert.Indicator />
              <Alert.Content>
                <Alert.Title>Sign-in failed</Alert.Title>
                <Alert.Description>{error}</Alert.Description>
              </Alert.Content>
            </Alert>
          ) : null}
          {loopBlocked ? (
            <Alert>
              <Alert.Indicator />
              <Alert.Content>
                <Alert.Title>Sign-in did not stick</Alert.Title>
                <Alert.Description>
                  Sign-in keeps returning without a session, so automatic redirect
                  stopped. Use Sign in to try again.
                </Alert.Description>
              </Alert.Content>
            </Alert>
          ) : null}
          <Button variant="primary" className="w-full">
            <Link className="text-accent-fg" href={loginUrl(next)} onPress={() => clearLoginRedirectGuard()}>
              {error ? 'Sign in again' : 'Sign in'}
            </Link>
          </Button>
        </Card.Content>
      </Card>
    </div>
  )
}