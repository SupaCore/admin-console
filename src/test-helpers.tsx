import type { ReactElement } from 'react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { render, type RenderResult } from '@testing-library/react'
import { vi } from 'vitest'

/**
 * Shared test helpers for Phase A1 page tests.
 *
 * Pages call the gateway client (`src/api/`), which reads `VITE_API_URL`
 * and `fetch`. Every test stubs both and renders inside a `MemoryRouter`
 * so `useSearchParams`, `useParams` and `Link` work.
 */
export const GATEWAY = 'https://gateway.example.invalid'

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

export function errorResponse(code: string, message: string, status: number): Response {
  return jsonResponse({ code, message }, status)
}

export function installFetchMock() {
  const fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
  vi.stubEnv('VITE_API_URL', GATEWAY)
  return fetchMock
}

export function lastFetchCall(fetchMock: ReturnType<typeof vi.fn>): {
  url: string
  init: RequestInit
  headers: Headers
} {
  const [url, init] = fetchMock.mock.calls.at(-1) as [string, RequestInit]
  return { url, init, headers: new Headers(init.headers) }
}

export function fetchCallsTo(fetchMock: ReturnType<typeof vi.fn>, pathPart: string): string[] {
  return fetchMock.mock.calls
    .map(([url]) => url as string)
    .filter((url) => url.includes(pathPart))
}

/** Render a page at a route, e.g. renderAt(<SettlementDetail />, '/settlements/:id', '/settlements/st_1'). */
export function renderAt(ui: ReactElement, routePath: string, initialEntry: string): RenderResult {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <Routes>
        <Route path={routePath} element={ui} />
      </Routes>
    </MemoryRouter>,
  )
}

/** Render a page that only needs search params / links (no `:id` param). */
export function renderWithRouter(ui: ReactElement, initialEntry = '/'): RenderResult {
  return render(<MemoryRouter initialEntries={[initialEntry]}>{ui}</MemoryRouter>)
}
