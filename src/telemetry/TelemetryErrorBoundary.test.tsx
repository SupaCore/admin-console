import { render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TelemetryErrorBoundary } from './TelemetryErrorBoundary'
import { setActiveTelemetryForTests, type Telemetry } from './telemetry'

function Boom(): never {
  throw new Error('render exploded')
}

afterEach(() => {
  setActiveTelemetryForTests(null)
  vi.restoreAllMocks()
})

describe('TelemetryErrorBoundary', () => {
  it('renders children when nothing throws', () => {
    render(
      <TelemetryErrorBoundary>
        <p>console content</p>
      </TelemetryErrorBoundary>,
    )
    expect(screen.getByText('console content')).toBeTruthy()
  })

  it('records the error and renders a fallback without error detail', () => {
    const recordError = vi.fn()
    setActiveTelemetryForTests({ recordError } as unknown as Telemetry)
    // React logs the caught error to console.error; keep test output clean.
    vi.spyOn(console, 'error').mockImplementation(() => {})
    render(
      <TelemetryErrorBoundary>
        <Boom />
      </TelemetryErrorBoundary>,
    )
    expect(recordError).toHaveBeenCalledTimes(1)
    expect(recordError.mock.calls[0][1]).toBe('react.error_boundary')
    expect(screen.getByText('Something went wrong')).toBeTruthy()
    expect(screen.queryByText(/render exploded/)).toBeNull()
  })
})
