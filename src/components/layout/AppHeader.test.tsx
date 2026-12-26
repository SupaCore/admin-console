import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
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

describe('AppHeader (Wave A shell)', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_API_URL', 'https://api.example.test')
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(
          new Response(
            JSON.stringify({ data: [], page: { page: 1, pageSize: 1, totalItems: 3, totalPages: 3 } }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        ),
      ),
    )
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  it('shows environment, notifications, icon theme toggle and profile menu', async () => {
    const onSignOut = vi.fn()
    renderWithRouter(
      <ThemeProvider>
        <AppHeader context="Overview" user={USER} onSignOut={onSignOut} />
      </ThemeProvider>,
    )
    expect(screen.getByTestId('environment-label')).toBeInTheDocument()
    // SupaCore logo beside the name in the top bar.
    const logo = document.querySelector('img[src="/brand/mark.png"]')
    expect(logo).not.toBeNull()
    expect(logo?.parentElement?.className).toContain('bg-white')
    expect(screen.getByText('SupaCore')).toBeInTheDocument()
    expect(screen.getByTestId('session-user')).toHaveTextContent('Ada Admin')
    // Plain role label in theme text tokens (contrast in both
    // themes), never the raw lowercase backend token.
    expect(screen.getByTestId('session-user').children[1]).toHaveTextContent(/^Admin$/)
    // Icon toggle: labelled by action, no Light/Dark text button.
    expect(screen.getByRole('button', { name: /switch to (light|dark) theme/i })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Light' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Dark' })).not.toBeInTheDocument()
    // Notifications carry the live incident count.
    expect(
      await screen.findByRole('link', { name: /notifications — 3 incidents/i }),
    ).toBeInTheDocument()
    // Profile menu holds Settings + Sign out.
    await userEvent.click(screen.getByRole('button', { name: /profile — ada admin/i }))
    expect(screen.getByRole('menuitem', { name: /settings/i })).toBeInTheDocument()
    const signOut = screen.getByRole('menuitem', { name: /sign out/i })
    // Theme-token text on the elevated surface: readable in light
    // and dark, no hard-coded colour.
    expect(signOut.className).toContain('text-fg')
    expect(signOut.className).not.toMatch(/text-(white|black|gray|zinc)/)
    await userEvent.click(signOut)
    expect(onSignOut).toHaveBeenCalledTimes(1)
  })

  it('shows no profile or notifications when there is no session user', () => {
    renderWithRouter(
      <ThemeProvider>
        <AppHeader context="Overview" />
      </ThemeProvider>,
    )
    expect(screen.queryByRole('button', { name: /profile/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /notifications/i })).not.toBeInTheDocument()
    expect(screen.queryByTestId('session-user')).not.toBeInTheDocument()
  })
})
