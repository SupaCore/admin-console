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
  return LOGIN_ERRORS[code] ?? `Sign-in failed (${code}). Please try again.`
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
      <Card className="w-full max-w-sm border border-line bg-canvas-elevated shadow-sm">
        <Card.Header className="border-b border-line pb-4 text-center">
          <p className="text-xs font-medium uppercase tracking-wide text-fg-muted">SupaCore</p>
          <Card.Title className="mt-1 text-lg">Admin Console</Card.Title>
          <Card.Description className="mt-2 text-pretty">
            You will be signed in through SupaCore&apos;s staging identity service. This portal never
            collects your password.
          </Card.Description>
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
            <Link href={loginUrl(next)} onPress={() => clearLoginRedirectGuard()}>
              Sign in
            </Link>
          </Button>
          <p className="text-center text-xs text-fg-muted">
            You will be redirected to complete authentication, then returned here.
          </p>
        </Card.Content>
      </Card>
    </div>
  )
}