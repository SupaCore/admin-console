import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import Settlements from './Settlements'
import {
  errorResponse,
  installFetchMock,
  jsonResponse,
  lastFetchCall,
  renderWithRouter,
} from '../test-helpers'

const PAGE = { page: 1, pageSize: 25, totalItems: 2, totalPages: 1 }

const ROWS = [
  {
    id: 'st_1',
    institutionId: 'inst_a',
    rail: 'swift',
    corridor: 'NG-KE',
    amountMinor: 125000,
    currency: 'NGN',
    fx: { quoteId: 'q_1', rate: '0.00065', fromCurrency: 'NGN', toCurrency: 'KES', expiresAt: '2026-11-27T08:05:00Z' },
    fees: { amountMinor: 2500, currency: 'NGN', scheduleId: 'fee_std' },
    status: 'confirmed',
    idempotencyKey: 'key-1',
    createdAt: '2026-11-27T07:00:00Z',
    updatedAt: '2026-11-27T07:30:00Z',
  },
  {
    id: 'st_2',
    institutionId: 'inst_b',
    rail: 'sepa',
    corridor: 'NG-EU',
    amountMinor: 0,
    currency: 'EUR',
    fx: null,
    fees: null,
    status: 'pending',
    createdAt: '2026-11-27T06:00:00Z',
    updatedAt: '2026-11-27T06:30:00Z',
  },
]

describe('Settlements list (A2)', () => {
  let fetchMock: ReturnType<typeof vi.fn>

  beforeEach(() => {
    fetchMock = installFetchMock()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  it('loads with pageSize 25 and renders rows with exact money and the backend FX/fee breakdown', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse({ data: ROWS, page: PAGE })))
    renderWithRouter(<Settlements />, '/settlements')
    expect(screen.getByRole('status', { name: 'Loading table' })).toBeInTheDocument()
    await waitFor(() => expect(screen.getByText('st_1')).toBeInTheDocument())

    const firstCall = lastFetchCall(fetchMock)
    expect(firstCall.url).toContain('/api/v1/admin/settlements?page=1&pageSize=25')
    expect(firstCall.url).toContain('sort=createdAt%3Adesc')

    // Exact minor-unit money, never a float.
    expect(screen.getByText('NGN 1,250.00')).toBeInTheDocument()
    expect(screen.getByText('EUR 0.00')).toBeInTheDocument()
    // FX/fee breakdown exactly as returned.
    expect(screen.getByText(/FX NGN→KES @ 0\.00065 \(q_1\)/)).toBeInTheDocument()
    expect(screen.getByText(/Fee/)).toBeInTheDocument()
    expect(screen.getByText('NGN 25.00')).toBeInTheDocument()
    expect(screen.getByText(/fee_std/)).toBeInTheDocument()
    // Rows without a breakdown say so, rather than showing a zero.
    expect(screen.getByText('no FX')).toBeInTheDocument()
    expect(screen.getByText('no fees')).toBeInTheDocument()
    // IDs link to detail.
    expect(screen.getByRole('link', { name: 'st_1' })).toHaveAttribute('href', '/settlements/st_1')
  })

  it('sort control offers only backend-accepted sorts (no updatedAt)', async () => {
    const user = userEvent.setup()
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse({ data: ROWS, page: PAGE })))
    renderWithRouter(<Settlements />, '/settlements')
    await waitFor(() => expect(screen.getByText('st_1')).toBeInTheDocument())

    await user.click(screen.getByRole('button', { name: /Sort order/ }))
    const listbox = await screen.findByRole('listbox')
    expect(within(listbox).getByText('Created — newest first')).toBeInTheDocument()
    expect(within(listbox).getByText('Created — oldest first')).toBeInTheDocument()
    expect(within(listbox).queryByText('Updated — newest first')).not.toBeInTheDocument()
    expect(within(listbox).queryByText('Updated — oldest first')).not.toBeInTheDocument()
  })

  it('passes URL filters (status from an Overview deep link) to E04', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse({ data: ROWS, page: PAGE })))
    renderWithRouter(<Settlements />, '/settlements?status=failed&rail=swift')
    await waitFor(() => expect(screen.getByText('st_1')).toBeInTheDocument())
    const { url } = lastFetchCall(fetchMock)
    expect(url).toContain('status=failed')
    expect(url).toContain('rail=swift')
  })

  it('shows the empty state when no settlements match', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse({ data: [], page: { page: 1, pageSize: 25, totalItems: 0, totalPages: 0 } })))
    renderWithRouter(<Settlements />, '/settlements')
    await waitFor(() => expect(screen.getByText('No settlements match')).toBeInTheDocument())
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
  })

  it('shows the 403 state and the service-unavailable state', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(errorResponse('insufficient role', 'Admin Console requires the admin role', 403)))
    const { unmount } = renderWithRouter(<Settlements />, '/settlements')
    await waitFor(() => expect(screen.getByText('Access denied')).toBeInTheDocument())
    unmount()

    fetchMock.mockImplementation(() => Promise.resolve(errorResponse('service unavailable', 'down', 503)))
    renderWithRouter(<Settlements />, '/settlements')
    await waitFor(() => expect(screen.getByText('Service unavailable')).toBeInTheDocument())
  })

  it('initiate (sandbox, E08) is confirm-gated and sends one Idempotency-Key', async () => {
    const user = userEvent.setup()
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/api/v1/settlements') && init?.method === 'POST') {
        return Promise.resolve(jsonResponse({ data: { id: 'st_new' } }, 202))
      }
      return Promise.resolve(jsonResponse({ data: ROWS, page: PAGE }))
    })
    renderWithRouter(<Settlements />, '/settlements')
    await waitFor(() => expect(screen.getByText('st_1')).toBeInTheDocument())

    await user.click(screen.getByRole('button', { name: /Initiate settlement \(sandbox\)/ }))
    expect(screen.getByText('Sandbox only')).toBeInTheDocument()

    await user.click(screen.getByRole('textbox', { name: 'Institution ID' }))
    await user.paste('22222222-2222-4222-8222-222222222222')
    fireEvent.change(screen.getByRole('textbox', { name: 'Amount' }), { target: { value: '1250.00' } })
    // Paste the long UUIDs (one input event each) instead of typing them
    // character by character — typing 36 chars through the heavy form is
    // slow enough to trip the test timeout when the suite runs in parallel.
    await user.click(screen.getByRole('textbox', { name: 'From Account ID' }))
    await user.paste('66a09501-0674-4891-9078-bd1454f8cc16')
    await user.click(screen.getByRole('textbox', { name: 'To Account ID' }))
    await user.paste('1c629b6a-a1a9-481e-a09c-0cd836903a01')
    await user.click(screen.getByRole('button', { name: 'Review & confirm' }))
    expect(screen.getByText(/Confirm sandbox initiation/)).toBeInTheDocument()
    // The amount appears twice: the table row and the confirm sentence.
    expect(screen.getAllByText('NGN 1,250.00')).toHaveLength(2)

    // No POST has happened yet — the confirm step gates it.
    expect(fetchMock.mock.calls.filter(([, init]) => (init as RequestInit)?.method === 'POST')).toHaveLength(0)

    await user.click(screen.getByRole('button', { name: 'Confirm initiation' }))
    await waitFor(() => expect(screen.getByText(/Settlement submitted \(sandbox\)\. ID: st_new/)).toBeInTheDocument())
    const posts = fetchMock.mock.calls.filter(([, init]) => (init as RequestInit)?.method === 'POST')
    expect(posts).toHaveLength(1)
    const [url, init] = posts[0] as [string, RequestInit]
    expect(url).toContain('/api/v1/settlements')
    expect(new Headers(init.headers).get('Idempotency-Key')).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    )
    // The wire body must carry `amount`, the field the settlement service
    // reads (store.go:20, `json:"amount"`). Sending `amountMinor` decodes
    // to Amount 0 and the backend rejects it 400 "amount must be positive"
    // (GAP-1). The value is still a minor-unit integer.
    expect(JSON.parse(init.body as string)).toEqual({
      institutionId: '22222222-2222-4222-8222-222222222222',
      amount: 125000,
      currency: 'NGN',
      assetClass: 'fiat',
      fromAccountId: '66a09501-0674-4891-9078-bd1454f8cc16',
      toAccountId: '1c629b6a-a1a9-481e-a09c-0cd836903a01',
    })
  })

  it('initiate requires From and To Account IDs', async () => {
    const user = userEvent.setup()
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse({ data: ROWS, page: PAGE })))
    renderWithRouter(<Settlements />, '/settlements')
    await waitFor(() => expect(screen.getByText('st_1')).toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: /Initiate settlement \(sandbox\)/ }))
    await user.click(screen.getByRole('textbox', { name: 'Institution ID' }))
    await user.paste('22222222-2222-4222-8222-222222222222')
    fireEvent.change(screen.getByRole('textbox', { name: 'Amount' }), { target: { value: '1250.00' } })
    // findByRole (not getByRole): under parallel load a pending re-render
    // can leave the button momentarily absent; wait for it to appear.
    // Validation now runs at Review, so the error appears here and the
    // confirm panel never opens.
    await user.click(await screen.findByRole('button', { name: 'Review & confirm' }))
    await waitFor(() =>
      expect(screen.getByText(/From Account ID and To Account ID are required and must be valid UUIDs/)).toBeInTheDocument(),
    )
    expect(screen.queryByRole('button', { name: 'Confirm initiation' })).not.toBeInTheDocument()
    expect(fetchMock.mock.calls.filter(([, init]) => (init as RequestInit)?.method === 'POST')).toHaveLength(0)
  })

  it('initiate rejects a malformed Account ID', async () => {
    const user = userEvent.setup()
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse({ data: ROWS, page: PAGE })))
    renderWithRouter(<Settlements />, '/settlements')
    await waitFor(() => expect(screen.getByText('st_1')).toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: /Initiate settlement \(sandbox\)/ }))
    await user.click(screen.getByRole('textbox', { name: 'Institution ID' }))
    await user.paste('22222222-2222-4222-8222-222222222222')
    fireEvent.change(screen.getByRole('textbox', { name: 'Amount' }), { target: { value: '1250.00' } })
    fireEvent.change(screen.getByRole('textbox', { name: 'From Account ID' }), { target: { value: 'not-a-uuid' } })
    await user.click(screen.getByRole('textbox', { name: 'To Account ID' }))
    await user.paste('1c629b6a-a1a9-481e-a09c-0cd836903a01')
    await user.click(await screen.findByRole('button', { name: 'Review & confirm' }))
    await waitFor(() =>
      expect(screen.getByText(/From Account ID and To Account ID are required and must be valid UUIDs/)).toBeInTheDocument(),
    )
    expect(screen.queryByRole('button', { name: 'Confirm initiation' })).not.toBeInTheDocument()
    expect(fetchMock.mock.calls.filter(([, init]) => (init as RequestInit)?.method === 'POST')).toHaveLength(0)
  })

  it('initiate validates the form before any call', async () => {
    const user = userEvent.setup()
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse({ data: ROWS, page: PAGE })))
    renderWithRouter(<Settlements />, '/settlements')
    await waitFor(() => expect(screen.getByText('st_1')).toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: /Initiate settlement \(sandbox\)/ }))
    // Validation runs at Review now, so the empty form is rejected here
    // and the confirm panel never opens.
    await user.click(screen.getByRole('button', { name: 'Review & confirm' }))
    await waitFor(() =>
      expect(screen.getByText(/a positive amount/)).toBeInTheDocument(),
    )
    expect(screen.queryByRole('button', { name: 'Confirm initiation' })).not.toBeInTheDocument()
    expect(fetchMock.mock.calls.filter(([, init]) => (init as RequestInit)?.method === 'POST')).toHaveLength(0)
  })

  it('initiate rejects an institution NAME ("harness") — the backend needs the UUID', async () => {
    const user = userEvent.setup()
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse({ data: ROWS, page: PAGE })))
    renderWithRouter(<Settlements />, '/settlements')
    await waitFor(() => expect(screen.getByText('st_1')).toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: /Initiate settlement \(sandbox\)/ }))
    // The walkthrough Step 10 failure: the operator typed the institution
    // name "harness" and the backend rejected it server-side.
    fireEvent.change(screen.getByRole('textbox', { name: 'Institution ID' }), { target: { value: 'harness' } })
    fireEvent.change(screen.getByRole('textbox', { name: 'Amount' }), { target: { value: '1250.00' } })
    await user.click(screen.getByRole('textbox', { name: 'From Account ID' }))
    await user.paste('66a09501-0674-4891-9078-bd1454f8cc16')
    await user.click(screen.getByRole('textbox', { name: 'To Account ID' }))
    await user.paste('1c629b6a-a1a9-481e-a09c-0cd836903a01')
    await user.click(await screen.findByRole('button', { name: 'Review & confirm' }))
    await waitFor(() =>
      expect(screen.getByText(/Institution ID must be a valid UUID/)).toBeInTheDocument(),
    )
    expect(screen.getByText(/an institution name such as "harness" is not an institution ID/)).toBeInTheDocument()
    // The confirm panel never opens and nothing is posted.
    expect(screen.queryByRole('button', { name: 'Confirm initiation' })).not.toBeInTheDocument()
    expect(fetchMock.mock.calls.filter(([, init]) => (init as RequestInit)?.method === 'POST')).toHaveLength(0)
  })

  it('initiate rejects a malformed Institution ID', async () => {
    const user = userEvent.setup()
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse({ data: ROWS, page: PAGE })))
    renderWithRouter(<Settlements />, '/settlements')
    await waitFor(() => expect(screen.getByText('st_1')).toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: /Initiate settlement \(sandbox\)/ }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Institution ID' }), { target: { value: 'inst_a' } })
    fireEvent.change(screen.getByRole('textbox', { name: 'Amount' }), { target: { value: '1250.00' } })
    await user.click(screen.getByRole('textbox', { name: 'From Account ID' }))
    await user.paste('66a09501-0674-4891-9078-bd1454f8cc16')
    await user.click(screen.getByRole('textbox', { name: 'To Account ID' }))
    await user.paste('1c629b6a-a1a9-481e-a09c-0cd836903a01')
    await user.click(await screen.findByRole('button', { name: 'Review & confirm' }))
    await waitFor(() =>
      expect(screen.getByText(/Institution ID must be a valid UUID/)).toBeInTheDocument(),
    )
    expect(screen.queryByRole('button', { name: 'Confirm initiation' })).not.toBeInTheDocument()
    expect(fetchMock.mock.calls.filter(([, init]) => (init as RequestInit)?.method === 'POST')).toHaveLength(0)
  })

  it('two distinct initiations carry different Idempotency-Keys', async () => {
    // Regression: the initiate key used to be generated once per
    // component mount, so a second distinct initiation reused the first
    // key and could be deduped to the first result.
    const user = userEvent.setup()
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/api/v1/settlements') && init?.method === 'POST') {
        return Promise.resolve(jsonResponse({ data: { id: 'st_new' } }, 202))
      }
      return Promise.resolve(jsonResponse({ data: ROWS, page: PAGE }))
    })
    renderWithRouter(<Settlements />, '/settlements')
    await waitFor(() => expect(screen.getByText('st_1')).toBeInTheDocument())
    const postCount = () =>
      fetchMock.mock.calls.filter(([, init]) => (init as RequestInit)?.method === 'POST').length

    // First initiation.
    await user.click(screen.getByRole('button', { name: /Initiate settlement \(sandbox\)/ }))
    await user.click(screen.getByRole('textbox', { name: 'Institution ID' }))
    await user.paste('22222222-2222-4222-8222-222222222222')
    fireEvent.change(screen.getByRole('textbox', { name: 'Amount' }), { target: { value: '1250.00' } })
    await user.click(screen.getByRole('textbox', { name: 'From Account ID' }))
    await user.paste('66a09501-0674-4891-9078-bd1454f8cc16')
    await user.click(screen.getByRole('textbox', { name: 'To Account ID' }))
    await user.paste('1c629b6a-a1a9-481e-a09c-0cd836903a01')
    await user.click(await screen.findByRole('button', { name: 'Review & confirm' }))
    await user.click(screen.getByRole('button', { name: 'Confirm initiation' }))
    await waitFor(() => expect(postCount()).toBe(1))

    // Second, distinct initiation from the same mounted page (the form
    // keeps its values; only the submission is new).
    await user.click(screen.getByRole('button', { name: /Initiate settlement \(sandbox\)/ }))
    await user.click(await screen.findByRole('button', { name: 'Review & confirm' }))
    await user.click(screen.getByRole('button', { name: 'Confirm initiation' }))
    await waitFor(() => expect(postCount()).toBe(2))

    const posts = fetchMock.mock.calls.filter(([, init]) => (init as RequestInit)?.method === 'POST')
    expect(posts).toHaveLength(2)
    const keys = posts.map(([, init]) =>
      new Headers((init as RequestInit).headers).get('Idempotency-Key'),
    )
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
    expect(keys[0]).toMatch(uuid)
    expect(keys[1]).toMatch(uuid)
    expect(keys[0]).not.toBe(keys[1])
  })
})
