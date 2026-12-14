import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import Settings from './Settings'
import { installFetchMock, jsonResponse, renderWithRouter } from '../test-helpers'

describe('Settings (persisted preferences)', () => {
  let fetchMock: ReturnType<typeof vi.fn>
  beforeEach(() => {
    fetchMock = installFetchMock()
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  it('loads saved preferences and saves changes to the backend', async () => {
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/api/v1/admin/settings') && init?.method === 'PUT') {
        return Promise.resolve(
          jsonResponse({
            data: { theme: 'system', density: 'comfortable', landingSection: 'overview', defaultPageSize: 25, persisted: true },
          }),
        )
      }
      return Promise.resolve(
        jsonResponse({
          data: { theme: 'system', density: 'comfortable', landingSection: 'overview', defaultPageSize: 25, persisted: false },
        }),
      )
    })
    const user = userEvent.setup()
    renderWithRouter(<Settings />, '/settings')
    await waitFor(() => expect(screen.getByText(/not saved preferences yet/)).toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: 'Save preferences' }))
    await waitFor(() => expect(screen.getByText(/Saved\. These preferences/)).toBeInTheDocument())
    const put = fetchMock.mock.calls.find(([, i]) => (i as RequestInit).method === 'PUT')
    expect(put).toBeTruthy()
    expect(new Headers((put![1] as RequestInit).headers).get('Idempotency-Key')).toBeTruthy()
  })
})
