import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import Settlements from './Settlements'
import {
  errorResponse,
  installFetchMock,
  jsonResponse,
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
    await waitFor(() => expect(screen.getByText('st_1')).toBeInTheDocument(), { timeout: 10000 })

    // Rail/corridor option reads also fire on mount, so find the
    // settlements list call rather than assuming it is last.
    const listUrls = fetchMock.mock.calls
      .map(([u]) => u as string)
      .filter((u) => u.includes('/api/v1/admin/settlements?'))
    expect(listUrls.some((u) => u.includes('page=1&pageSize=25'))).toBe(true)
    expect(listUrls.some((u) => u.includes('sort=createdAt%3Adesc'))).toBe(true)

    // Exact minor-unit money, never a float.
    expect(screen.getByText('NGN 1,250.00')).toBeInTheDocument()
    expect(screen.getByText('EUR 0.00')).toBeInTheDocument()
    // FX/fee breakdown exactly as returned.
    expect(screen.getByText(/FX NGN→KES @ 0\.00065 \(quote q_1\)/)).toBeInTheDocument()
    expect(screen.getAllByText(/Fee/).length).toBeGreaterThan(0)
    expect(screen.getByText('NGN 25.00')).toBeInTheDocument()
    expect(screen.getByText(/schedule fee_std/)).toBeInTheDocument()
    // Rows without a breakdown say so, rather than showing a zero.
    expect(screen.getByText('FX not reported')).toBeInTheDocument()
    expect(screen.getByText('Fee not reported')).toBeInTheDocument()
    // IDs link to detail.
    expect(screen.getByRole('link', { name: 'st_1' })).toHaveAttribute('href', '/settlements/st_1')
  })

  it('sort control offers only backend-accepted sorts (no updatedAt)', async () => {
    const user = userEvent.setup()
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse({ data: ROWS, page: PAGE })))
    renderWithRouter(<Settlements />, '/settlements')
    await waitFor(() => expect(screen.getByText('st_1')).toBeInTheDocument(), { timeout: 10000 })

    await user.click(screen.getByRole('button', { name: /Sort order/ }))
    const listbox = await screen.findByRole('listbox')
    expect(within(listbox).getByText('Newest first')).toBeInTheDocument()
    expect(screen.queryByText(/Created At Desc/)).not.toBeInTheDocument()
    expect(within(listbox).getByText('Oldest first')).toBeInTheDocument()
    expect(within(listbox).queryByText('Updated — newest first')).not.toBeInTheDocument()
    expect(within(listbox).queryByText('Updated — oldest first')).not.toBeInTheDocument()
  })

  it('passes URL filters (status from an Overview deep link) to E04', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse({ data: ROWS, page: PAGE })))
    renderWithRouter(<Settlements />, '/settlements?status=failed&rail=swift')
    await waitFor(() => expect(screen.getByText('st_1')).toBeInTheDocument(), { timeout: 10000 })
    const listUrls = fetchMock.mock.calls
      .map(([u]) => u as string)
      .filter((u) => u.includes('/api/v1/admin/settlements?'))
    expect(listUrls.some((u) => u.includes('status=failed') && u.includes('rail=swift'))).toBe(true)
  })

  it('shows the empty state when no settlements match', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse({ data: [], page: { page: 1, pageSize: 25, totalItems: 0, totalPages: 0 } })))
    renderWithRouter(<Settlements />, '/settlements')
    await waitFor(() => expect(screen.getByText('No settlements match')).toBeInTheDocument(), { timeout: 10000 })
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
  })

  it('shows the 403 state and the service-unavailable state', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(errorResponse('insufficient role', 'Admin Console requires the admin role', 403)))
    const { unmount } = renderWithRouter(<Settlements />, '/settlements')
    await waitFor(() => expect(screen.getByText('Access denied')).toBeInTheDocument(), { timeout: 10000 })
    unmount()

    fetchMock.mockImplementation(() => Promise.resolve(errorResponse('service unavailable', 'down', 503)))
    renderWithRouter(<Settlements />, '/settlements')
    await waitFor(() => expect(screen.getByText('Service unavailable')).toBeInTheDocument(), { timeout: 10000 })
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
    await waitFor(() => expect(screen.getByText('st_1')).toBeInTheDocument(), { timeout: 10000 })

    await user.click(screen.getByRole('button', { name: /Initiate settlement \(sandbox\)/ }))
    expect(screen.getByText('Sandbox only')).toBeInTheDocument()

    await user.click(screen.getByRole('textbox', { name: 'Institution ID' }))
    await user.paste('22222222-2222-4222-8222-222222222222')
    fireEvent.change(screen.getByRole('textbox', { name: 'Amount' }), { target: { value: '1250.00' } })
    fireEvent.change(screen.getByRole('textbox', { name: 'Currency' }), { target: { value: 'NGN' } })
    fireEvent.change(screen.getByRole('textbox', { name: 'Asset class' }), { target: { value: 'fiat' } })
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
    await waitFor(() => expect(screen.getByText(/Settlement submitted \(sandbox\)\. ID: st_new/)).toBeInTheDocument(), { timeout: 10000 })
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
    await waitFor(() => expect(screen.getByText('st_1')).toBeInTheDocument(), { timeout: 10000 })
    await user.click(screen.getByRole('button', { name: /Initiate settlement \(sandbox\)/ }))
    await user.click(screen.getByRole('textbox', { name: 'Institution ID' }))
    await user.paste('22222222-2222-4222-8222-222222222222')
    fireEvent.change(screen.getByRole('textbox', { name: 'Amount' }), { target: { value: '1250.00' } })
    fireEvent.change(screen.getByRole('textbox', { name: 'Currency' }), { target: { value: 'NGN' } })
    fireEvent.change(screen.getByRole('textbox', { name: 'Asset class' }), { target: { value: 'fiat' } })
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
    await waitFor(() => expect(screen.getByText('st_1')).toBeInTheDocument(), { timeout: 10000 })
    await user.click(screen.getByRole('button', { name: /Initiate settlement \(sandbox\)/ }))
    await user.click(screen.getByRole('textbox', { name: 'Institution ID' }))
    await user.paste('22222222-2222-4222-8222-222222222222')
    fireEvent.change(screen.getByRole('textbox', { name: 'Amount' }), { target: { value: '1250.00' } })
    fireEvent.change(screen.getByRole('textbox', { name: 'Currency' }), { target: { value: 'NGN' } })
    fireEvent.change(screen.getByRole('textbox', { name: 'Asset class' }), { target: { value: 'fiat' } })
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
    await waitFor(() => expect(screen.getByText('st_1')).toBeInTheDocument(), { timeout: 10000 })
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
    await waitFor(() => expect(screen.getByText('st_1')).toBeInTheDocument(), { timeout: 10000 })
    await user.click(screen.getByRole('button', { name: /Initiate settlement \(sandbox\)/ }))
    // The walkthrough Step 10 failure: the operator typed the institution
    // name "harness" and the backend rejected it server-side.
    fireEvent.change(screen.getByRole('textbox', { name: 'Institution ID' }), { target: { value: 'harness' } })
    fireEvent.change(screen.getByRole('textbox', { name: 'Amount' }), { target: { value: '1250.00' } })
    fireEvent.change(screen.getByRole('textbox', { name: 'Currency' }), { target: { value: 'NGN' } })
    fireEvent.change(screen.getByRole('textbox', { name: 'Asset class' }), { target: { value: 'fiat' } })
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
    await waitFor(() => expect(screen.getByText('st_1')).toBeInTheDocument(), { timeout: 10000 })
    await user.click(screen.getByRole('button', { name: /Initiate settlement \(sandbox\)/ }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Institution ID' }), { target: { value: 'inst_a' } })
    fireEvent.change(screen.getByRole('textbox', { name: 'Amount' }), { target: { value: '1250.00' } })
    fireEvent.change(screen.getByRole('textbox', { name: 'Currency' }), { target: { value: 'NGN' } })
    fireEvent.change(screen.getByRole('textbox', { name: 'Asset class' }), { target: { value: 'fiat' } })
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
    await waitFor(() => expect(screen.getByText('st_1')).toBeInTheDocument(), { timeout: 10000 })
    const postCount = () =>
      fetchMock.mock.calls.filter(([, init]) => (init as RequestInit)?.method === 'POST').length

    // First initiation.
    await user.click(screen.getByRole('button', { name: /Initiate settlement \(sandbox\)/ }))
    await user.click(screen.getByRole('textbox', { name: 'Institution ID' }))
    await user.paste('22222222-2222-4222-8222-222222222222')
    fireEvent.change(screen.getByRole('textbox', { name: 'Amount' }), { target: { value: '1250.00' } })
    fireEvent.change(screen.getByRole('textbox', { name: 'Currency' }), { target: { value: 'NGN' } })
    fireEvent.change(screen.getByRole('textbox', { name: 'Asset class' }), { target: { value: 'fiat' } })
    await user.click(screen.getByRole('textbox', { name: 'From Account ID' }))
    await user.paste('66a09501-0674-4891-9078-bd1454f8cc16')
    await user.click(screen.getByRole('textbox', { name: 'To Account ID' }))
    await user.paste('1c629b6a-a1a9-481e-a09c-0cd836903a01')
    await user.click(await screen.findByRole('button', { name: 'Review & confirm' }))
    await user.click(screen.getByRole('button', { name: 'Confirm initiation' }))
    await waitFor(() => expect(postCount()).toBe(1), { timeout: 10000 })

    // Second, distinct initiation from the same mounted page (the form
    // keeps its values; only the submission is new).
    await user.click(screen.getByRole('button', { name: /Initiate settlement \(sandbox\)/ }))
    await user.click(await screen.findByRole('button', { name: 'Review & confirm' }))
    await user.click(screen.getByRole('button', { name: 'Confirm initiation' }))
    await waitFor(() => expect(postCount()).toBe(2), { timeout: 10000 })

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

  it('plain metric labels, counts failed/completed across all pages, and shows Not reported for missing rail/corridor', async () => {
    const user = userEvent.setup()
    const rows = [
      { ...ROWS[0], id: 'st_done', rail: '', corridor: '', fx: null, fees: null, status: 'completed' },
      // Alias wire names must still surface: railId/corridorId/fxRate/feeMinor.
      {
        id: 'st_alias', institutionId: 'inst_a', railId: 'xrpl', corridorId: 'NG-US',
        amountMinor: 500, currency: 'USD', fxRate: '1.5', feeMinor: 25, feeCurrency: 'USD',
        status: 'completed', createdAt: '2026-11-27T07:00:00Z',
      },
    ]
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/admin/rails')) {
        return Promise.resolve(jsonResponse({ data: [
          { rail: 'swift', corridors: [{ corridor: 'NG-KE' }] },
          { rail: 'xrpl', corridors: [] },
        ] }))
      }
      if (url.includes('/admin/corridors')) {
        return Promise.resolve(jsonResponse({ data: [{ corridorId: 'NG-US' }], page: PAGE }))
      }
      if (url.includes('/admin/settlements')) {
        const total = url.includes('status=failed') ? 7
          : url.includes('status=completed') ? 2000
          : url.includes('status=confirmed') ? 0
          : 2163
        return Promise.resolve(jsonResponse({
          data: rows,
          page: { page: 1, pageSize: 25, totalItems: total, totalPages: 87 },
        }))
      }
      return Promise.resolve(jsonResponse({ data: [], page: PAGE }))
    })
    renderWithRouter(<Settlements />, '/settlements')
    await waitFor(() => expect(screen.getByText('st_done')).toBeInTheDocument(), { timeout: 10000 })

    expect(screen.getAllByText('Settlements').length).toBeGreaterThan(0)
    expect(screen.queryByText(/all time|all matching|across all pages/)).not.toBeInTheDocument()
    expect(screen.getAllByText('2,163').length).toBeGreaterThan(0)
    expect(screen.queryByText(/match these filters/)).not.toBeInTheDocument()
    expect(screen.getByText('On this page')).toBeInTheDocument()
    // Summary counts are all-matching, not this-page only.
    await waitFor(() => expect(screen.getAllByText('Completed').length).toBeGreaterThan(0), { timeout: 10000 })
    expect(screen.getByText('2,000')).toBeInTheDocument()
    expect(screen.getAllByText('Failed').length).toBeGreaterThan(0)
    expect(screen.getByText('7')).toBeInTheDocument()

    // Missing rail/corridor/FX/fee read "Not reported", never blank;
    // alias fields render their real values.
    expect(screen.getAllByText('Not reported').length).toBeGreaterThanOrEqual(2)
    expect(screen.getByText('FX not reported')).toBeInTheDocument()
    expect(screen.getByText('Fee not reported')).toBeInTheDocument()
    expect(screen.getAllByText('XRPL').length).toBeGreaterThan(0)
    expect(screen.getAllByText('NG-US').length).toBeGreaterThan(0)
    expect(screen.getByText(/FX @ 1\.5/)).toBeInTheDocument()
    expect(screen.getByText('USD 0.25')).toBeInTheDocument()
    expect(screen.getByText('By rail (this page)')).toBeInTheDocument()
    expect(screen.getAllByText(/rail not reported/i).length).toBeGreaterThan(0)

    // Rail/corridor filters are dropdowns of known values, not free text.
    expect(screen.queryByRole('textbox', { name: 'Rail filter' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Rail filter/ }))
    const railBox = await screen.findByRole('listbox')
    expect(within(railBox).getByText('All rails')).toBeInTheDocument()
    expect(within(railBox).getByText('SWIFT')).toBeInTheDocument()
    expect(within(railBox).getByText('XRPL')).toBeInTheDocument()
    await user.keyboard('{Escape}')
    await user.click(screen.getByRole('button', { name: /Corridor filter/ }))
    const corridorBox = await screen.findByRole('listbox')
    expect(within(corridorBox).getByText('All corridors')).toBeInTheDocument()
    expect(within(corridorBox).getByText('NG-US')).toBeInTheDocument()
    expect(within(corridorBox).getByText('NG-KE')).toBeInTheDocument()
  })

  it('labels a same-currency internal row as no FX/rail/corridor, not "not reported"', async () => {
    // Founder screenshot 16 Dec 2026: completed USD 100 internal rows
    // read FX/Fee/Corridor "not reported". Internal same-currency
    // rows never quote or dispatch — say so. A recorded fee with an
    // unavailable amount is named as assessed, not missing.
    const rows = [
      {
        id: 'st_internal', institutionId: 'inst_a', rail: '', corridor: '',
        amountMinor: 10000, currency: 'USD', crossBorder: false, crossChain: false,
        fx: null, fees: { assessmentId: 'fee-9' },
        status: 'completed', createdAt: '2026-11-27T07:00:00Z',
      },
    ]
    fetchMock.mockImplementation(() =>
      Promise.resolve(jsonResponse({ data: rows, page: PAGE })),
    )
    renderWithRouter(<Settlements />, '/settlements')
    await waitFor(() => expect(screen.getByText('st_internal')).toBeInTheDocument(), { timeout: 10000 })
    expect(screen.getByText('No FX — same currency')).toBeInTheDocument()
    expect(screen.getByText('No rail — internal')).toBeInTheDocument()
    expect(screen.getByText('No corridor — internal')).toBeInTheDocument()
    expect(screen.getByText('Fee assessed — amount unavailable')).toBeInTheDocument()
    expect(screen.queryByText('FX not reported')).not.toBeInTheDocument()
  })
})

describe('Settlements by-status donut scope disclosure', () => {
  let fetchMock: ReturnType<typeof vi.fn>
  beforeEach(() => { fetchMock = installFetchMock() })
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

  it('summary donut uses the plain By status title', async () => {
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/admin/settlements')) {
        return Promise.resolve(jsonResponse({
          data: ROWS,
          page: PAGE,
          meta: { summary: { total: 2163, byStatus: { confirmed: 2000, failed: 7 } } },
        }))
      }
      return Promise.resolve(jsonResponse({ data: [], page: PAGE }))
    })
    renderWithRouter(<Settlements />, '/settlements?status=failed')
    await waitFor(() =>
      expect(
        screen.getAllByText('By status').length,
      ).toBeGreaterThan(0),
    )
  })
})

describe('Settlements labelled populations (re-walk fix)', () => {
  let fetchMock: ReturnType<typeof vi.fn>
  beforeEach(() => { fetchMock = installFetchMock() })
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

  it('no rail on the page is a compact honest state, not a blank/one-slice chart', async () => {
    const rows = [{ ...ROWS[0], rail: '', corridor: '', status: 'completed' }]
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/admin/settlements')) {
        return Promise.resolve(jsonResponse({ data: rows, page: { page: 1, pageSize: 25, totalItems: 1, totalPages: 1 } }))
      }
      return Promise.resolve(jsonResponse({ data: [], page: PAGE }))
    })
    renderWithRouter(<Settlements />, '/settlements')
    await waitFor(() => expect(screen.getByText('By rail (this page)')).toBeInTheDocument())
    expect(screen.getByText('Rail not reported for the settlements on this page.')).toBeInTheDocument()
    expect(screen.getByText('By status (this page)')).toBeInTheDocument()
  })

  it('summary counts merge completed+confirmed once and label the total', async () => {
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/admin/settlements')) {
        return Promise.resolve(jsonResponse({
          data: ROWS,
          page: { page: 1, pageSize: 25, totalItems: 2166, totalPages: 87 },
          meta: { summary: { total: 2166, byStatus: { completed: 400, confirmed: 165, failed: 7, pending: 1594 } } },
        }))
      }
      return Promise.resolve(jsonResponse({ data: [], page: PAGE }))
    })
    renderWithRouter(<Settlements />, '/settlements')
    await waitFor(() => expect(screen.getAllByText('565').length).toBeGreaterThan(0))
    expect(screen.getAllByText(/of 2,166 settlements/).length).toBeGreaterThan(0)
    expect(screen.getByText('By status')).toBeInTheDocument()
  })
})
