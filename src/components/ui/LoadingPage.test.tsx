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
})
