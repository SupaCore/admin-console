import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { configure, screen, waitFor } from '@testing-library/react'
configure({ asyncUtilTimeout: 10000 })
import userEvent from '@testing-library/user-event'
import { errorResponse, installFetchMock, jsonResponse, renderWithRouter } from '../test-helpers'

import Reserves from './Reserves'
describe('Reserves (Wave 3 hung-page fix)', () => {
  let fetchMock: ReturnType<typeof vi.fn>
  beforeEach(() => { fetchMock = installFetchMock() })
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })
  function mockAll() {
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/api/v1/admin/reserves/verify') && init?.method === 'POST') return Promise.resolve(jsonResponse({ data: { assetId: 'USD', ratio: 1.02, sufficient: true, attestedBy: 'Custodian Co', independentChecked: false } }))
      if (url.includes('/treasury/reserves/ratios/USD')) return Promise.resolve(jsonResponse({ data: { assetId: 'USD', ratio: 1.02, reserveMinor: 10200, liabilityMinor: 10000, sufficient: true, currency: null, verifierName: 'Custodian Co', attestedBy: 'Custodian Co', verifiedAt: '2026-12-14T00:00:00Z' } }))
      if (url.includes('/treasury/reserves')) return Promise.resolve(jsonResponse({ data: [{ id: 'att_1', assetId: 'USD', reserveAmount: 10200, issuedAmount: 10000, ratio: 1.02, attestedBy: 'Custodian Co', createdAt: '2026-12-14T00:00:00Z' }], page: { page: 1, pageSize: 100, totalItems: 1, totalPages: 1 } }))
      return Promise.resolve(jsonResponse({ data: {} }))
    })
  }
  it('does not fetch until an asset is chosen (no hung spinner)', async () => {
    mockAll(); renderWithRouter(<Reserves />, '/treasury/reserves')
    expect(screen.queryByText('No asset chosen yet')).not.toBeInTheDocument()
    expect(screen.getByText('Show reserves')).toBeInTheDocument()
    // Only the asset directory (for the name picker) may load; no
    // reserves/attestation fetch runs until an asset is chosen.
    const urls = fetchMock.mock.calls.map(([u]) => String(u))
    expect(urls.some((u) => u.includes('/treasury/reserves'))).toBe(false)
  })
  it('loads attestations + ratio via BFF with assetId, normalised fields', async () => {
    mockAll(); const user = userEvent.setup(); renderWithRouter(<Reserves />, '/treasury/reserves')
    await user.type(screen.getByLabelText('Asset code'), 'USD')
    await user.click(screen.getByText('Show reserves'))
    await waitFor(() => expect(screen.getByText('att_1')).toBeInTheDocument())
    expect(screen.getAllByText('Custodian Co').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Verifier').length).toBeGreaterThan(0)
    const urls = fetchMock.mock.calls.map(([u]) => String(u))
    expect(urls.some((u) => u.includes('/admin/treasury/reserves') && u.includes('assetId=USD'))).toBe(true)
    expect(urls.some((u) => u.includes('/api/v1/reserves/attestations'))).toBe(false)
  })
  it('verify is confirm-gated, requires asset, shows honest result', async () => {
    mockAll(); const user = userEvent.setup(); renderWithRouter(<Reserves />, '/treasury/reserves?assetId=USD')
    await user.type(screen.getByLabelText('Asset code'), 'USD')
    await user.click(screen.getByText('Show reserves'))
    await waitFor(() => expect(screen.getByText('att_1')).toBeInTheDocument())
    await user.click(screen.getByText('Review & verify'))
    await user.click(screen.getByRole('button', { name: 'Confirm verification' }))
    await waitFor(() => expect(screen.getByText(/Verification passed for USD/)).toBeInTheDocument())
    const urls = fetchMock.mock.calls.map(([u]) => String(u))
    expect(urls.some((u) => u.includes('/api/v1/admin/reserves/verify'))).toBe(true)
    expect(screen.getByText(/no independent source cross-check ran/)).toBeInTheDocument()
  })
  it('empty attestations state names the asset', async () => {
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/ratios/')) return Promise.resolve(errorResponse('not found', 'none', 404))
      return Promise.resolve(jsonResponse({ data: [], page: { page: 1, pageSize: 100, totalItems: 0, totalPages: 0 } }))
    })
    const user = userEvent.setup(); renderWithRouter(<Reserves />, '/treasury/reserves')
    await user.type(screen.getByLabelText('Asset code'), 'EUR')
    await user.click(screen.getByText('Show reserves'))
    await waitFor(() => expect(screen.getByText('No attestations for EUR')).toBeInTheDocument())
  })

  it('TESTUSD 0 ratio reads Not backed, raw verifier ref never shows, selector shows the name', async () => {
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/treasury/reserves/ratios/TESTUSD')) return Promise.resolve(jsonResponse({ data: { assetId: 'TESTUSD', symbol: 'TESTUSD', ratio: 0, reserveMinor: 0, liabilityMinor: 10000, sufficient: true, currency: 'USD', attestedBy: 'reserve-verifier', verifierName: 'Custodian Co', verifiedAt: '2026-12-14T00:00:00Z' } }))
      if (url.includes('/treasury/reserves')) return Promise.resolve(jsonResponse({ data: [{ id: 'att_test', assetId: 'TESTUSD', reserveAmount: 0, issuedAmount: 10000, ratio: 0, attestedBy: 'reserve-verifier', createdAt: '2026-12-14T00:00:00Z' }], page: { page: 1, pageSize: 100, totalItems: 1, totalPages: 1 } }))
      if (url.includes('/admin/assets')) return Promise.resolve(jsonResponse({ data: [{ id: 'asset_testusd', symbol: 'TESTUSD', name: 'Test Dollar', issuerName: 'Issuer A' }] }))
      return Promise.resolve(jsonResponse({ data: {} }))
    })
    renderWithRouter(<Reserves />, '/treasury/reserves?assetId=TESTUSD')
    await waitFor(() => expect(screen.getAllByText('Not backed').length).toBeGreaterThan(0))
    expect(screen.queryByText('Fully backed')).not.toBeInTheDocument()
    expect(screen.queryByText('Yes')).not.toBeInTheDocument()
    expect(document.body.textContent).not.toContain('reserve-verifier')
    // verifierName from the ratio is used; the attestation row, which
    // carries no name, gets the plain honest label instead of the ref.
    expect(screen.getAllByText('Custodian Co').length).toBeGreaterThan(0)
    expect(screen.getAllByText(/Verifier not reported/).length).toBeGreaterThan(0)
    expect(screen.getAllByText('Test Dollar (TESTUSD)').length).toBeGreaterThan(0)
  })

  it('USD with no reserves is one concise empty state, no long-empty panels', async () => {
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/treasury/reserves/ratios/USD')) return Promise.resolve(jsonResponse({ data: { assetId: 'USD', symbol: 'USD', state: 'empty', ratio: null, emptyLabel: 'No attestation yet' } }))
      if (url.includes('/treasury/reserves')) return Promise.resolve(jsonResponse({ data: [], page: { page: 1, pageSize: 100, totalItems: 0, totalPages: 0 }, meta: { summary: { state: 'empty', emptyLabel: 'No attestation yet' } } }))
      if (url.includes('/admin/assets')) return Promise.resolve(jsonResponse({ data: [{ id: 'asset_usd', symbol: 'USD', name: 'US Dollar' }] }))
      return Promise.resolve(jsonResponse({ data: {} }))
    })
    renderWithRouter(<Reserves />, '/treasury/reserves?assetId=USD')
    await waitFor(() => expect(screen.getByText('No reserves recorded yet.')).toBeInTheDocument())
    expect(screen.getByRole('heading', { name: /No attestations for US Dollar \(USD\)/ })).toBeInTheDocument()
    expect(screen.queryByText('By verifier')).not.toBeInTheDocument()
    expect(screen.queryByText(/Latest ratio/)).not.toBeInTheDocument()
    expect(screen.queryByText('Verify reserves')).not.toBeInTheDocument()
    expect(screen.queryByText('Reserve ratio (US Dollar (USD))')).not.toBeInTheDocument()
  })

})

describe('Reserves one backing derivation (re-walk fix)', () => {
  it('0% is Not backed and ratio/percent/label agree', async () => {
    const { backingState, attestationBacking, reserveDateText } = await import('./Reserves')
    const zero = backingState({ assetId: 'TESTUSD', ratio: 0, reserveMinor: 0, liabilityMinor: 10000, sufficient: true })
    expect(zero.label).toBe('Not backed')
    expect(zero.ratioText).toContain('0.0000×')
    expect(zero.ratioText).toContain('0%')
    const full = backingState({ assetId: 'USD', ratio: 1.02, reserveMinor: 10200, liabilityMinor: 10000 })
    expect(full.label).toBe('Fully backed')
    expect(full.ratioText).toContain('102%')
    // A row claiming a sufficient status beside 0 reserves derives
    // the same Not backed label as the headline.
    const row = attestationBacking({ attestationId: 'a1', ratio: 0, reserveMinor: 0, liabilityMinor: 500, status: 'sufficient' })
    expect(row.label).toBe('Not backed')
    expect(reserveDateText(null)).toBe('Not recorded')
    expect(reserveDateText('not-a-date')).toBe('Not recorded')
    expect(reserveDateText('2026-12-14T00:00:00Z')).toMatch(/14 Dec 2026/)
  })
})
