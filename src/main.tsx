import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { RouterProvider, createBrowserRouter } from 'react-router-dom'
import { Toast } from '@heroui/react'
import { ThemeProvider } from './theme/ThemeProvider'
import { routes } from './routes'
import { initTelemetry, recordRouteTiming } from './telemetry/telemetry'
import { TelemetryErrorBoundary } from './telemetry/TelemetryErrorBoundary'
import './styles/index.css'

// A5 telemetry: silent no-op unless VITE_TELEMETRY_ENABLED=true.
// Initialised before first render so early errors are captured.
initTelemetry()

const router = createBrowserRouter(routes)

// Route-change timing: measure from navigation start (lazy chunk +
// loaders) to idle. recordRouteTiming is a no-op when telemetry is
// disabled, and the path is templated inside the telemetry module.
let navigationStartedAt: number | null = null
router.subscribe((state) => {
  if (state.navigation.state === 'loading') {
    navigationStartedAt = performance.now()
  } else if (state.navigation.state === 'idle' && navigationStartedAt !== null) {
    recordRouteTiming(state.location.pathname, performance.now() - navigationStartedAt)
    navigationStartedAt = null
  }
})

// Release the pre-paint transition hold after the first frame.
requestAnimationFrame(() => {
  requestAnimationFrame(() => {
    document.documentElement.classList.remove('theme-no-transitions')
  })
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <TelemetryErrorBoundary>
      <ThemeProvider>
        <Toast.Provider />
        <RouterProvider router={router} />
      </ThemeProvider>
    </TelemetryErrorBoundary>
  </StrictMode>,
)
