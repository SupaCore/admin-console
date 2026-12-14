import { useSearchParams } from 'react-router-dom'
import { Alert, Button, Card, Link } from '@heroui/react'
import { loginUrl } from '../api/session'

/**
 * Login (`/login`, B-03 plan §5.2).
 *
 * There are no username / password fields in the console — credentials
 * are entered only on the identity service's page. This page explains
 * the redirect in one line and offers a single Sign in button that
 * navigates the browser to `GET /api/v1/auth/login?next=<path>` on the
 * gateway. After the identity service signs the user in, the BFF
 * redirects back to the console at `next` (or `/`).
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

export default function Login({ nextPath }: { nextPath?: string } = {}) {
  const [searchParams] = useSearchParams()
  const next = nextPath ?? searchParams.get('next') ?? '/'
  const error = friendlyError(searchParams.get('error'))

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
          <Button variant="primary" className="w-full">
            <Link href={loginUrl(next)}>Sign in</Link>
          </Button>
          <p className="text-center text-xs text-fg-muted">
            You will be redirected to complete authentication, then returned here.
          </p>
        </Card.Content>
      </Card>
    </div>
  )
}