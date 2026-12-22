import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { screen } from '@testing-library/react'
import Login from './Login'
import { renderWithRouter, GATEWAY } from '../test-helpers'
import { loginNavigator } from '../api'

describe('Login page (B-03)', () => {
  beforeEach(() => {
    window.sessionStorage.clear()
    vi.stubEnv('VITE_API_URL', GATEWAY)
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('auto-redirects straight to the identity service (no sign-in screen)', () => {
    const goSpy = vi.spyOn(loginNavigator, 'go').mockImplementation(() => {})
    renderWithRouter(<Login />, '/login?next=/settlements')
    expect(goSpy).toHaveBeenCalledWith(
      `${GATEWAY}/api/v1/auth/login?next=%2Fsettlements`,
    )
    goSpy.mockRestore()
  })

  it('defaults the return path to / when no next is given', () => {
    const goSpy = vi.spyOn(loginNavigator, 'go').mockImplementation(() => {})
    renderWithRouter(<Login />, '/login')
    expect(goSpy).toHaveBeenCalledWith(`${GATEWAY}/api/v1/auth/login?next=%2F`)
    goSpy.mockRestore()
  })

  it('stops auto-redirecting when sign-in keeps returning without a session', () => {
    const goSpy = vi.spyOn(loginNavigator, 'go').mockImplementation(() => {})
    window.sessionStorage.setItem(
      'supacore-admin-login-redirects',
      JSON.stringify({ count: 2, firstAt: Date.now() }),
    )
    renderWithRouter(<Login />, '/login?next=/policy')
    expect(goSpy).not.toHaveBeenCalled()
    expect(screen.getByText(/sign-in did not stick/i)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /sign in/i })).toBeInTheDocument()
    goSpy.mockRestore()
  })

  it('does not auto-redirect after sign-out — shows the Sign in button', () => {
    const goSpy = vi.spyOn(loginNavigator, 'go').mockImplementation(() => {})
    renderWithRouter(<Login />, '/login?signedOut=1')
    expect(goSpy).not.toHaveBeenCalled()
    expect(screen.getByRole('link', { name: /sign in/i })).toBeInTheDocument()
    goSpy.mockRestore()
  })

  it('shows a friendly error for a failed callback (?error=)', () => {
    renderWithRouter(<Login />, '/login?error=invalid%20login%20state')
    expect(screen.getByText(/sign-in failed/i)).toBeInTheDocument()
    expect(screen.getByText(/expired or was already used/i)).toBeInTheDocument()
  })

  it('shows a generic message for an unknown error code', () => {
    renderWithRouter(<Login />, '/login?error=weird-code')
    // Exact title text: the description also contains "Sign-in failed", so a
    // case-insensitive regex would match two elements.
    expect(screen.getByText('Sign-in failed')).toBeInTheDocument()
    expect(screen.queryByText(/weird-code/)).not.toBeInTheDocument()
    expect(screen.getByText(/could not be completed/i)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /sign in again/i })).toBeInTheDocument()
  })

  it('shows no error when the callback did not fail', () => {
    const goSpy = vi.spyOn(loginNavigator, 'go').mockImplementation(() => {})
    renderWithRouter(<Login />, '/login?signedOut=1')
    expect(screen.queryByText(/sign-in failed/i)).not.toBeInTheDocument()
    goSpy.mockRestore()
  })

  it('has no username / password fields — credentials live on the identity service page only', () => {
    renderWithRouter(<Login />, '/login?signedOut=1')
    expect(document.querySelector('input')).toBeNull()
    expect(document.querySelector('input[type="password"]')).toBeNull()
  })

  it('never reads or writes a token in browser storage', () => {
    const getSpy = vi.spyOn(window.localStorage, 'getItem')
    const setSpy = vi.spyOn(window.localStorage, 'setItem')
    renderWithRouter(<Login />, '/login?signedOut=1')
    expect(getSpy).not.toHaveBeenCalled()
    expect(setSpy).not.toHaveBeenCalled()
  })
})
