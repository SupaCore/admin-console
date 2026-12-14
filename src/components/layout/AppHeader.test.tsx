import { describe, expect, it, vi } from 'vitest'
import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AppHeader } from './AppHeader'
import { ThemeProvider } from '../../theme/ThemeProvider'
import { renderWithRouter } from '../../test-helpers'
import type { SessionUser } from '../../api/session'

const USER: SessionUser = {
  sub: 'user-1',
  name: 'Ada Admin',
  roles: ['admin', 'read-only'],
  institutionId: '11111111-1111-4111-8111-111111111111',
  expiresAt: '2026-11-30T18:00:00Z',
  mfaAtLogin: true,
}

describe('AppHeader session display (B-03)', () => {
  // ThemeProvider is required: the header renders ThemeToggle, which calls
  // useTheme() and throws outside the provider.
  it('shows the signed-in user name and primary role, with a Sign out button', async () => {
    const onSignOut = vi.fn()
    renderWithRouter(
      <ThemeProvider>
        <AppHeader context="Overview" user={USER} onSignOut={onSignOut} />
      </ThemeProvider>,
    )
    expect(screen.getByTestId('session-user')).toHaveTextContent('Ada Admin')
    expect(screen.getByTestId('session-user')).toHaveTextContent('admin')
    const signOut = screen.getByRole('button', { name: /sign out/i })
    await userEvent.click(signOut)
    expect(onSignOut).toHaveBeenCalledTimes(1)
  })

  it('shows no Sign out button when there is no session user', () => {
    renderWithRouter(
      <ThemeProvider>
        <AppHeader context="Overview" />
      </ThemeProvider>,
    )
    expect(screen.queryByRole('button', { name: /sign out/i })).not.toBeInTheDocument()
    expect(screen.queryByTestId('session-user')).not.toBeInTheDocument()
  })
})
