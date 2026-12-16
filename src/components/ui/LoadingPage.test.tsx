import { act, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LoadingPage } from './LoadingPage'

describe('LoadingPage hard stop', () => {
  afterEach(() => vi.useRealTimers())

  it('replaces a stuck spinner with an explanation and Reload', () => {
    vi.useFakeTimers()
    render(<LoadingPage timeoutMs={1000} />)
    expect(screen.getByText('Loading…')).toBeInTheDocument()
    act(() => { vi.advanceTimersByTime(1001) })
    expect(screen.getByText('This is taking too long')).toBeInTheDocument()
    expect(screen.getByText('Reload page')).toBeInTheDocument()
    expect(screen.queryByText('Loading…')).not.toBeInTheDocument()
  })

  it('fullPage shows logo + spinner only, and still hard-stops', () => {
    vi.useFakeTimers()
    window.sessionStorage.clear()
    window.history.pushState({}, '', '/full-page-loader')
    render(<LoadingPage fullPage timeoutMs={1000} />)
    const loader = screen.getByTestId('full-page-loader')
    expect(loader.className).toContain('min-h-dvh')
    expect(loader.querySelector('img[src="/brand/mark.png"]')).not.toBeNull()
    expect(screen.getByText('Loading…')).toBeInTheDocument()
    act(() => { vi.advanceTimersByTime(1001) })
    expect(screen.getByText('This is taking too long')).toBeInTheDocument()
    expect(screen.getByText('Reload page')).toBeInTheDocument()
    window.history.pushState({}, '', '/')
  })

  it('full-page cycles do not reset the hard stop (anchor survives reload)', () => {
    vi.useFakeTimers()
    window.sessionStorage.clear()
    window.history.pushState({}, '', '/policy-full-page-cycle')
    // Simulate a previous page load that started Loading 20s ago and
    // navigated away (login bounce) before the deadline: the anchor
    // in sessionStorage is all that survives. The new load must show
    // the hard stop immediately, not restart a fresh 10s spinner.
    window.sessionStorage.setItem(
      'supacore-admin-loading:/policy-full-page-cycle|Loading…',
      String(Date.now() - 20_000),
    )
    render(<LoadingPage timeoutMs={10_000} />)
    expect(screen.getByText('This is taking too long')).toBeInTheDocument()
    expect(screen.getByText('Reload page')).toBeInTheDocument()
    window.sessionStorage.clear()
    window.history.pushState({}, '', '/')
  })

  it('remounting does not reset the hard stop (auth/route remount loop)', () => {
    vi.useFakeTimers()
    window.history.pushState({}, '', '/policy-remount-loop')
    const first = render(<LoadingPage timeoutMs={1000} />)
    act(() => { vi.advanceTimersByTime(900) })
    // A remount — session gate swapping to the Suspense fallback, or a
    // route/auth cycle re-rendering the shell — must not restart the
    // 10s clock, or Loading can sit past the deadline forever.
    first.unmount()
    render(<LoadingPage timeoutMs={1000} />)
    act(() => { vi.advanceTimersByTime(200) })
    expect(screen.getByText('This is taking too long')).toBeInTheDocument()
    expect(screen.queryByText('Loading…')).not.toBeInTheDocument()
    window.history.pushState({}, '', '/')
  })
})
