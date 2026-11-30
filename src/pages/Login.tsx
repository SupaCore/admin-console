import { useSearchParams } from 'react-router-dom'
import { Alert, Button, Card, Link } from '@heroui/react'
import { PageHeader } from '../components/ui'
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

export default function Login() {
  const [searchParams] = useSearchParams()
  const next = searchParams.get('next') ?? '/'
  const error = friendlyError(searchParams.get('error'))

  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas p-4">
      <div className="w-full max-w-md">
        <PageHeader
          title="Sign in to the Admin Console"
          description="You will be signed in through SupaCore's staging identity service."
        />
        <Card className="border border-line bg-canvas-elevated">
          <Card.Content className="flex flex-col gap-4">
            {error ? (
              <Alert>
                <Alert.Indicator />
                <Alert.Content>
                  <Alert.Title>Sign-in failed</Alert.Title>
                  <Alert.Description>{error}</Alert.Description>
                </Alert.Content>
              </Alert>
            ) : null}
            <p className="text-sm text-fg-muted">
              Use your staging identity-service account. The console itself never asks for a
              password.
            </p>
            {/* HeroUI v3 Button renders a <button> and drops `href`, so the
                gateway link is a Link inside it (same pattern as NotFound).
                The anchor carries the login URL; clicking it navigates the
                browser to the identity service. */}
            <Button variant="primary">
              <Link href={loginUrl(next)}>Sign in</Link>
            </Button>
          </Card.Content>
        </Card>
      </div>
    </div>
  )
}
