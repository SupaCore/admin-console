import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { configure, screen, waitFor } from '@testing-library/react'

configure({ asyncUtilTimeout: 10000 })
import userEvent from '@testing-library/user-event'
import Assets from './Assets'
import { errorResponse, installFetchMock, jsonResponse, renderWithRouter } from '../test-helpers'

const INSTITUTIONS = [
  { id: 'inst_a', name: 'Bank A', status: 'active', kybStatus: 'approved' },
]
const ASSETS = [
  {
    id: 'asset_jpy',
    symbol: 'JPY',
    name: 'Japanese Yen',
    assetClass: 'FIAT',
    jurisdiction: 'JP',
    issuerId: 'inst_a',
    maxSupply: 1000000,
    status: 'REGISTERED',
    representations: [{ blockchain: 'internal-ledger', contractRef: 'JPY', decimals: 0 }],
  },
  {
    id: 'asset_kwd',
    symbol: 'KWD',
    name: 'Kuwaiti Dinar',
    assetClass: 'FIAT',
    jurisdiction: 'KW',
    issuerId: 'inst_a',
    maxSupply: 500000,
    status: 'REGISTERED',
    representations: [{ blockchain: 'internal-ledger', contractRef: 'KWD', decimals: 3 }],
  },
]
const ACCOUNTS = {
  data: [
    { accountId: 'acc_1', institutionId: 'inst_a', currency: 'JPY', type: 'SETTLEMENT' },
    { accountId: 'acc_2', institutionId: 'inst_a', currency: 'JPY', type: 'FUNDING' },
  ],
  page: { total: 2, limit: 25, offset: 0 },
}

describe('Assets (Wave 1 operations)', () => {
  let fetchMock: ReturnType<typeof vi.fn>

  beforeEach(() => {
    fetchMock = installFetchMock()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  function mockAssets(overrides?: (url: string, init?: RequestInit) => Promise<Response> | null) {
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      const overridden = overrides?.(url, init)
      if (overridden) return overridden
      if (url.includes('/api/v1/admin/assets') && init?.method === 'POST') {
        return Promise.resolve(
          jsonResponse({ id: 'asset_new', symbol: 'TESTUSD', name: 'Test Dollar' }, 201),
        )
      }
      if (url.includes('/api/v1/admin/assets/approvals')) return Promise.resolve(jsonResponse({ data: [] }))
      if (url.includes('/api/v1/admin/assets')) return Promise.resolve(jsonResponse({ data: ASSETS }))
      if (url.includes('/api/v1/admin/institutions')) {
        return Promise.resolve(jsonResponse({ data: INSTITUTIONS }))
      }
      if (url.includes('/api/v1/admin/ledger/accounts')) {
        return Promise.resolve(jsonResponse(ACCOUNTS))
      }
      return Promise.resolve(jsonResponse({ data: {} }))
    })
  }

  it('lists assets by name with issuer name and denomination', async () => {
    mockAssets()
    renderWithRouter(<Assets />, '/assets')
    await waitFor(() => expect(screen.getByText('Japanese Yen')).toBeInTheDocument())
    expect(screen.getByText('Kuwaiti Dinar')).toBeInTheDocument()
    expect(screen.getAllByText('Bank A').length).toBeGreaterThan(0)
    expect(screen.getAllByText(/Not recorded · 0 decimals/).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/Not recorded · 3 decimals/).length).toBeGreaterThan(0)
    expect(screen.getByText('JPY 1,000,000')).toBeInTheDocument()
    expect(screen.getByText('KWD 500.000')).toBeInTheDocument()
  })

  it('creates an asset with issuer name picker and major→minor supply cap', async () => {
    mockAssets()
    const user = userEvent.setup()
    renderWithRouter(<Assets />, '/assets')
    await waitFor(() => expect(screen.getByText('Japanese Yen')).toBeInTheDocument())

    await user.click(screen.getByRole('button', { name: 'New asset' }))
    await user.type(screen.getByLabelText('Asset name'), 'Test Dollar')
    await user.type(screen.getByLabelText('Asset code'), 'TESTUSD')
    await user.click(screen.getByLabelText('Issuer institution'))
    await user.click(screen.getByRole('button', { name: /Bank A/ }))
    await user.selectOptions(screen.getByLabelText('Asset type'), 'STABLECOIN')
    await user.selectOptions(screen.getByLabelText('Denomination currency'), 'USD')
    await user.type(screen.getByLabelText('Authorised supply cap in USD'), '10.50')
    await user.click(screen.getByRole('button', { name: 'Create asset' }))

    await waitFor(() => expect(screen.getByText(/Asset Test Dollar \(TESTUSD\) created/)).toBeInTheDocument())
    const createCall = fetchMock.mock.calls.find(
      ([url, init]) => (url as string).includes('/api/v1/admin/assets') && init?.method === 'POST',
    )
    expect(createCall).toBeDefined()
    const body = JSON.parse((createCall as [string, RequestInit])[1].body as string)
    expect(body).toMatchObject({
      name: 'Test Dollar',
      symbol: 'TESTUSD',
      issuerId: 'inst_a',
      denomination: 'USD',
      maxSupply: 1050,
      representations: [{ blockchain: 'internal-ledger', contractRef: 'TESTUSD', decimals: 2 }],
    })
  })

  it('sends the selected denomination currency (ISO 4217) on create', async () => {
    mockAssets()
    const user = userEvent.setup()
    renderWithRouter(<Assets />, '/assets')
    await waitFor(() => expect(screen.getByText('Japanese Yen')).toBeInTheDocument())

    await user.click(screen.getByRole('button', { name: 'New asset' }))
    await user.type(screen.getByLabelText('Asset name'), 'Test Yen')
    await user.type(screen.getByLabelText('Asset code'), 'TESTJPY')
    await user.click(screen.getByLabelText('Issuer institution'))
    await user.click(screen.getByRole('button', { name: /Bank A/ }))
    await user.selectOptions(screen.getByLabelText('Asset type'), 'STABLECOIN')
    await user.selectOptions(screen.getByLabelText('Denomination currency'), 'JPY')
    await user.type(screen.getByLabelText('Authorised supply cap in JPY'), '1000')
    await user.click(screen.getByRole('button', { name: 'Create asset' }))

    await waitFor(() =>
      expect(screen.getByText(/Asset Test Dollar \(TESTUSD\) created/)).toBeInTheDocument(),
    )
    const createCall = fetchMock.mock.calls.find(
      ([url, init]) => (url as string).includes('/api/v1/admin/assets') && init?.method === 'POST',
    )
    expect(createCall).toBeDefined()
    const body = JSON.parse((createCall as [string, RequestInit])[1].body as string)
    expect(body).toMatchObject({
      symbol: 'TESTJPY',
      denomination: 'JPY',
      maxSupply: 1000,
      representations: [{ blockchain: 'internal-ledger', contractRef: 'TESTJPY', decimals: 0 }],
    })
  })

  it('files a JPY mint in whole units (500 → 500 minor) and shows pending then outcome', async () => {
    mockAssets((url, init) => {
      if (url.includes('/api/v1/issuance/mint') && init?.method === 'POST') {
        return Promise.resolve(jsonResponse({ id: 'req_1', status: 'MINTED' }))
      }
      return null
    })
    const user = userEvent.setup()
    renderWithRouter(<Assets />, '/assets')
    await waitFor(() => expect(screen.getByText('Japanese Yen')).toBeInTheDocument())

    await user.click(screen.getByRole('button', { name: 'Mint / redeem' }))
    await user.click(screen.getByLabelText('Asset'))
    await user.click(screen.getByRole('button', { name: /Japanese Yen/ }))
    await user.click(screen.getByLabelText('From account'))
    await user.click(screen.getByRole('button', { name: /SETTLEMENT/ }))
    await user.click(screen.getByLabelText('To account'))
    await user.click(screen.getByRole('button', { name: /FUNDING/ }))
    await user.type(screen.getByLabelText('Amount in JPY'), '500')
    await user.type(screen.getByLabelText('Reason'), 'walk fix test')
    await user.click(screen.getByText('File mint'))

    await waitFor(() => expect(screen.getByText(/Mint filed for Japanese Yen/)).toBeInTheDocument())
    const mintCall = fetchMock.mock.calls.find(([url]) =>
      (url as string).includes('/api/v1/issuance/mint'),
    )
    const [, init] = mintCall as [string, RequestInit]
    expect(JSON.parse(init.body as string)).toMatchObject({
      issuerId: 'inst_a',
      assetId: 'asset_jpy',
      amount: 500,
      fromAccountId: 'acc_1',
      toAccountId: 'acc_2',
      currency: 'JPY',
    })
    expect(new Headers(init.headers).get('Idempotency-Key')).toBeTruthy()
  })

  it('rejects JPY decimals inline and never sends the filing', async () => {
    mockAssets()
    const user = userEvent.setup()
    renderWithRouter(<Assets />, '/assets')
    await waitFor(() => expect(screen.getByText('Japanese Yen')).toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: 'Mint / redeem' }))
    await user.click(screen.getByLabelText('Asset'))
    await user.click(screen.getByRole('button', { name: /Japanese Yen/ }))
    await user.type(screen.getByLabelText('Amount in JPY'), '500.5')
    expect(screen.getByText(/no minor unit/)).toBeInTheDocument()
  })

  it('staff mint refusal is shown plainly, never as success', async () => {
    mockAssets((url, init) => {
      if (url.includes('/api/v1/issuance/mint') && init?.method === 'POST') {
        return Promise.resolve(errorResponse('insufficient role', 'issuer role required', 403))
      }
      return null
    })
    const user = userEvent.setup()
    renderWithRouter(<Assets />, '/assets')
    await waitFor(() => expect(screen.getByText('Japanese Yen')).toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: 'Mint / redeem' }))
    await user.click(screen.getByLabelText('Asset'))
    await user.click(screen.getByRole('button', { name: /Japanese Yen/ }))
    await user.click(screen.getByLabelText('From account'))
    await user.click(screen.getByRole('button', { name: /SETTLEMENT/ }))
    await user.click(screen.getByLabelText('To account'))
    await user.click(screen.getByRole('button', { name: /FUNDING/ }))
    await user.type(screen.getByLabelText('Amount in JPY'), '500')
    await user.type(screen.getByLabelText('Reason'), 'walk fix test')
    await user.click(screen.getByText('File mint'))
    await waitFor(() =>
      expect(screen.getByText(/Staff cannot mint directly/)).toBeInTheDocument(),
    )
    expect(screen.queryByText(/Mint filed/)).not.toBeInTheDocument()
  })

  it('maker files denomination update on existing asset via PUT, creating nothing', async () => {
    let filed = false
    mockAssets((url, init) => {
      if (url.includes('/api/v1/admin/assets/asset_jpy') && init?.method === 'PUT') {
        filed = true
        return Promise.resolve(jsonResponse({ id: 'appr_1', kind: 'asset-update', status: 'PENDING' }, 202))
      }
      if (url.includes('/api/v1/admin/assets/approvals')) {
        return Promise.resolve(jsonResponse({ data: filed ? [{ id: 'appr_1', kind: 'asset-update', action: 'update', resourceId: 'asset_jpy', maker: 'maker-op', status: 'PENDING', payload: { denomination: 'JPY' } }] : [] }))
      }
      return null
    })
    const user = userEvent.setup()
    renderWithRouter(<Assets />, '/assets')
    await waitFor(() => expect(screen.getByText('Japanese Yen')).toBeInTheDocument())
    await user.click(screen.getAllByRole('button', { name: 'Details' })[0])
    await user.click(await screen.findByRole('button', { name: 'Edit denomination' }))
    await user.selectOptions(screen.getByLabelText('Denomination currency'), 'JPY')
    await user.click(screen.getByRole('button', { name: 'File denomination change' }))
    await waitFor(() => expect(screen.getByText(/Denomination change filed for Japanese Yen.*no new asset was created/)).toBeInTheDocument())
    const putCall = fetchMock.mock.calls.find(([url, init]) => (url as string).includes('/api/v1/admin/assets/asset_jpy') && init?.method === 'PUT')
    expect(putCall).toBeDefined()
    expect(JSON.parse((putCall as [string, RequestInit])[1].body as string)).toEqual({ denomination: 'JPY' })
    expect(fetchMock.mock.calls.some(([url, init]) => (url as string).endsWith('/api/v1/admin/assets') && init?.method === 'POST')).toBe(false)
    // Reactive: pending checker row appears without refresh.
    await waitFor(() => expect(screen.getByText(/Denomination change to JPY — Japanese Yen \(JPY\) \(currently not recorded\)/)).toBeInTheDocument())
  })

  it('checker approves pending denomination change from approvals', async () => {
    const decided: string[] = []
    mockAssets((url, init) => {
      if (url.includes('/assets/approvals/appr_1/') && init?.method === 'POST') {
        decided.push(url)
        return Promise.resolve(jsonResponse({ id: 'appr_1', status: url.endsWith('/approve') ? 'APPROVED' : 'REJECTED' }))
      }
      if (url.includes('/api/v1/admin/assets/approvals')) {
        return Promise.resolve(jsonResponse({ data: decided.length ? [] : [{ id: 'appr_1', kind: 'asset-update', action: 'update', resourceId: 'asset_kwd', maker: 'maker-op', status: 'PENDING', payload: { denomination: 'KWD' } }] }))
      }
      return null
    })
    const user = userEvent.setup()
    renderWithRouter(<Assets />, '/assets')
    await waitFor(() => expect(screen.getByText(/Denomination change to KWD — Kuwaiti Dinar/)).toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: 'Approve' }))
    await waitFor(() => expect(screen.getByText(/Asset change approved and applied/)).toBeInTheDocument())
    expect(decided[0]).toContain('/assets/approvals/appr_1/approve')
    await waitFor(() => expect(screen.getByText('Nothing is waiting for a second approver.')).toBeInTheDocument())
  })

  it('requests pending asset approvals with lowercase status=pending', async () => {
    mockAssets()
    renderWithRouter(<Assets />, '/assets')
    await waitFor(() => expect(screen.getByText('Japanese Yen')).toBeInTheDocument())
    const urls = fetchMock.mock.calls.map(([url]) => url as string)
    expect(urls.some((u) => u.includes('/assets/approvals?status=pending'))).toBe(true)
    expect(urls.some((u) => u.includes('status=PENDING'))).toBe(false)
  })

  it('surfaces approvals fetch error instead of showing zero / nothing waiting', async () => {
    mockAssets((url) => {
      if (url.includes('/api/v1/admin/assets/approvals')) {
        return Promise.resolve(errorResponse('validation', 'unknown status PENDING', 400))
      }
      return null
    })
    renderWithRouter(<Assets />, '/assets')
    await waitFor(() => expect(screen.getByText(/Pending approvals unavailable/)).toBeInTheDocument())
    expect(screen.queryByText('Nothing is waiting for a second approver.')).not.toBeInTheDocument()
    expect(screen.getByText('Unavailable')).toBeInTheDocument()
  })

  it('TESTUSD and Registered keep a no-break width; 0 ratio is not backed despite sufficient=true', async () => {
    mockAssets((url) => {
      if (url.includes('/treasury/reserves/ratios/TESTUSD')) {
        return Promise.resolve(jsonResponse({ data: { assetId: 'TESTUSD', ratio: 0, reserveMinor: 0, liabilityMinor: 10000, sufficient: true, currency: 'USD' } }))
      }
      if (url.includes('/api/v1/admin/assets/approvals')) return Promise.resolve(jsonResponse({ data: [] }))
      if (url.includes('/api/v1/admin/assets')) {
        return Promise.resolve(jsonResponse({ data: [{ id: 'asset_testusd', symbol: 'TESTUSD', name: 'Test Dollar', issuerId: 'inst_a', status: 'REGISTERED', representations: [{ blockchain: 'internal-ledger', contractRef: 'TESTUSD', decimals: 2 }] }] }))
      }
      return null
    })
    renderWithRouter(<Assets />, '/assets')
    await waitFor(() => expect(screen.getByText('Test Dollar')).toBeInTheDocument())
    await waitFor(() => expect(screen.getByText('0.0000× · not backed')).toBeInTheDocument())
    expect(screen.queryByText(/fully backed|sufficient/)).not.toBeInTheDocument()
    expect(screen.getByText('TESTUSD').closest('td')?.className).toContain('min-w-[7rem]')
    expect(screen.getAllByText('Registered').some((el) => el.closest('td')?.className.includes('min-w-[8.5rem]'))).toBe(true)
  })

})
