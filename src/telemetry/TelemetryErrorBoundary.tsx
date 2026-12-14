import { Component, type ErrorInfo, type ReactNode } from 'react'
import { recordError } from './telemetry'

/**
 * A5: the console had no React error boundary — a render crash
 * white-screened with nothing reported. This boundary records the
 * error through telemetry (a silent no-op when telemetry is
 * disabled) and renders a plain fallback with a reload action
 * instead of a blank page. It deliberately shows no error detail:
 * messages can carry sensitive data and the operator cannot act on
 * a stack trace.
 */
export class TelemetryErrorBoundary extends Component<
  { children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false }

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true }
  }

  componentDidCatch(error: Error, _info: ErrorInfo): void {
    recordError(error, 'react.error_boundary')
  }

  render(): ReactNode {
    if (!this.state.failed) return this.props.children
    return (
      <main style={{ padding: '2rem', fontFamily: 'system-ui, sans-serif' }}>
        <h1>Something went wrong</h1>
        <p>The console hit an unexpected error. Reloading usually clears it.</p>
        <button type="button" onClick={() => this.setState({ failed: false })}>
          Try again
        </button>{' '}
        <button type="button" onClick={() => window.location.reload()}>
          Reload
        </button>
      </main>
    )
  }
}
