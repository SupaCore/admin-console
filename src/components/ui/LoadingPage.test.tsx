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
