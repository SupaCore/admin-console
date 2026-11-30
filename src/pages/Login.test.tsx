import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { screen } from '@testing-library/react'
import Login from './Login'
import { renderWithRouter, GATEWAY } from '../test-helpers'

describe('Login page (B-03)', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_API_URL', GATEWAY)
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('explains the redirect and offers a single Sign in button to the gateway login', () => {
    renderWithRouter(<Login />, '/login?next=/settlements')
    expect(
      screen.getByText(/signed in through SupaCore's staging identity service/i),
    ).toBeInTheDocument()
    const signIn = screen.getByRole('link', { name: /sign in/i })
    expect(signIn.getAttribute('href')).toBe(
      `${GATEWAY}/api/v1/auth/login?next=%2Fsettlements`,
    )
  })

  it('defaults the return path to / when no next is given', () => {
    renderWithRouter(<Login />, '/login')
    const signIn = screen.getByRole('link', { name: /sign in/i })
    expect(signIn.getAttribute('href')).toBe(`${GATEWAY}/api/v1/auth/login?next=%2F`)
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
    expect(screen.getByText(/weird-code/)).toBeInTheDocument()
  })

  it('shows no error when the callback did not fail', () => {
    renderWithRouter(<Login />, '/login')
    expect(screen.queryByText(/sign-in failed/i)).not.toBeInTheDocument()
  })

  it('has no username / password fields — credentials live on the identity service page only', () => {
    renderWithRouter(<Login />, '/login')
    expect(document.querySelector('input')).toBeNull()
    expect(document.querySelector('input[type="password"]')).toBeNull()
  })

  it('never reads or writes a token in browser storage', () => {
    const getSpy = vi.spyOn(window.localStorage, 'getItem')
    const setSpy = vi.spyOn(window.localStorage, 'setItem')
    renderWithRouter(<Login />, '/login')
    expect(getSpy).not.toHaveBeenCalled()
    expect(setSpy).not.toHaveBeenCalled()
  })
})
