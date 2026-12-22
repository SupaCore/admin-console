import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { configure, screen, waitFor } from '@testing-library/react'
configure({ asyncUtilTimeout: 10000 })
import { installFetchMock, jsonResponse, renderWithRouter } from '../test-helpers'
import Reserves, {
  assetDisplayLabel,
  assetOptionsFrom,
  verifierDisplayLabel,
} from '../pages/Reserves'
import { dedupeBreaks, refDisplay, sideVarianceMinor } from '../pages/Reconciliation'
import { dedupeRuns, runContradiction } from '../pages/ReconciliationRuns'
import Corridors, {
  aggregateSettled,
  corridorStatusConflict,
  corridorStatusKey,
  dedupeCorridors,
  normalizeStatusCounts,
} from '../pages/Corridors'
import type { AssetRecord, Corridor, ReconciliationBreak, ReconciliationRun } from '../api'

const ASSET_UUID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const INST_UUID = '11111111-1111-4111-8111-111111111111'
const DIRECTORY = [
  { id: ASSET_UUID, symbol: 'TESTUSD', name: 'Test Dollar' },
] as AssetRecord[]

describe('rewalk23 cluster C — Reserves UUID / selector', () => {
  it('one selector option per symbol, duplicate names joined, missing name never "undefined"', () => {
    const options = assetOptionsFrom([
      { id: '1', symbol: 'TESTUSD', name: 'Test Dollar' },
      { id: '2', symbol: 'TESTUSD', name: 'Test Dollar Two' },
      { id: '3', symbol: 'TESTZERO' },
      { id: '4', symbol: '' },
    ] as AssetRecord[])
    expect(options).toEqual([
      { id: 'TESTUSD', label: 'Test Dollar / Test Dollar Two (TESTUSD)' },
      { id: 'TESTZERO', label: 'TESTZERO' },
    ])
  })

  it('asset UUID resolves to name; unresolved UUID is a short ref, never full', () => {
    expect(assetDisplayLabel(ASSET_UUID, DIRECTORY)).toBe('Test Dollar (TESTUSD)')
    expect(assetDisplayLabel('testusd', DIRECTORY)).toBe('Test Dollar (TESTUSD)')
    const unresolved = assetDisplayLabel('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', DIRECTORY)
    expect(unresolved).toBe('Asset not reported (ref bbbbbbbb…)')
    expect(unresolved).not.toContain('bbbbbbbb-bbbb')
  })

  it('verifier institution UUID resolves to the institution name', () => {
    const nameOf = (id?: string | null) =>
      id === INST_UUID ? 'TEST Institution A' : 'Institution not reported (ref x…)'
    expect(verifierDisplayLabel(INST_UUID, nameOf)).toBe('TEST Institution A')
    expect(verifierDisplayLabel('Custodian Co', nameOf)).toBe('Custodian Co')
    expect(verifierDisplayLabel(undefined, nameOf)).toBe('Verifier not reported')
  })

  describe('rendered page', () => {
    let fetchMock: ReturnType<typeof vi.fn>
    beforeEach(() => { fetchMock = installFetchMock() })
    afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

    it('deep link with asset UUID loads by symbol and shows names, no raw UUIDs', async () => {
      fetchMock.mockImplementation((url: string) => {
        if (url.includes('/admin/assets')) {
          return Promise.resolve(jsonResponse({ data: DIRECTORY, page: { page: 1, pageSize: 100, totalItems: 1, totalPages: 1 } }))
        }
        if (url.includes('/admin/institutions')) {
          return Promise.resolve(jsonResponse({ data: [{ id: INST_UUID, name: 'TEST Institution A' }] }))
        }
        if (url.includes('/treasury/reserves/ratios/')) {
          return Promise.resolve(jsonResponse({ data: { assetId: ASSET_UUID, symbol: 'TESTUSD', ratio: 1.02, reserveMinor: 10200, liabilityMinor: 10000, sufficient: true, currency: 'USD', verifiedAt: null } }))
        }
        if (url.includes('/treasury/reserves')) {
          return Promise.resolve(jsonResponse({
            data: [{ id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', assetId: ASSET_UUID, reserveAmount: 10200, issuedAmount: 10000, ratio: 1.02, attestedBy: INST_UUID, createdAt: '2026-12-14T00:00:00Z' }],
            page: { page: 1, pageSize: 100, totalItems: 1, totalPages: 1 },
          }))
        }
        return Promise.resolve(jsonResponse({ data: {} }))
      })
      const { container } = renderWithRouter(<Reserves />, `/treasury/reserves?assetId=${ASSET_UUID}`)
      await waitFor(() => expect(screen.getAllByText(/Test Dollar \(TESTUSD\)/).length).toBeGreaterThan(0))
      await waitFor(() => expect(screen.getAllByText('TEST Institution A').length).toBeGreaterThan(0))
      const urls = fetchMock.mock.calls.map(([u]) => String(u))
      expect(urls.some((u) => u.includes('assetId=TESTUSD'))).toBe(true)
      expect(container.textContent).not.toContain(ASSET_UUID)
      expect(container.textContent).not.toContain(INST_UUID)
      expect(container.textContent).not.toContain('cccccccc-cccc')
    })
  })
})

describe('rewalk23 cluster C — Reconciliation breaks', () => {
  const row = (breakId: string) => ({ breakId, status: 'open' }) as ReconciliationBreak
  it('duplicate breaks count once; UUID refs shorten', () => {
    expect(dedupeBreaks([row('brk_1'), row('brk_1'), row('brk_2')]).map((r) => r.breakId))
      .toEqual(['brk_1', 'brk_2'])
    expect(refDisplay(ASSET_UUID)).toBe('aaaaaaaa…')
    expect(refDisplay('batch_7')).toBe('batch_7')
    expect(refDisplay(undefined)).toBe('Not reported')
  })
  it('side variance is null unless both sides report amounts', () => {
    expect(sideVarianceMinor({ railSide: { amountMinor: 10100 }, ledgerSide: { amountMinor: 10000 } })).toBe(100)
    expect(sideVarianceMinor({ railSide: { amountMinor: 10100 }, ledgerSide: null })).toBeNull()
  })
})

describe('rewalk23 cluster C — Reconciliation runs KPI vs variance', () => {
  const run = (partial: Partial<ReconciliationRun>) => ({ id: 'run_1', ...partial }) as ReconciliationRun
  it('rows without a reference are not collapsed into one', () => {
    const rows = [run({ id: '', runId: undefined }), run({ id: '', runId: undefined }), run({ id: 'run_2' }), run({ id: 'run_2' })]
    expect(dedupeRuns(rows)).toHaveLength(3)
  })
  it('status/variance/balance contradictions are named, consistent runs are not', () => {
    expect(runContradiction(run({ status: 'matched', variance: 5 }))).toMatch(/matched, but a difference/)
    expect(runContradiction(run({ status: 'variance', variance: 0 }))).toMatch(/differences, but the reported difference is none/)
    expect(runContradiction(run({ status: 'variance', variance: 9, ledgerBalance: 100, externalBalance: 99 })))
      .toMatch(/does not match ledger/)
    expect(runContradiction(run({ status: 'matched', variance: 0, ledgerBalance: 100, externalBalance: 100 }))).toBeNull()
    expect(runContradiction(run({ status: 'variance', variance: 1, ledgerBalance: 100, externalBalance: 99 }))).toBeNull()
  })
})

describe('rewalk23 cluster C — Corridors planned/active, counts, duplicates', () => {
  const corridor = (partial: Partial<Corridor>) =>
    ({ corridorId: 'NGN-USD', activationStatus: 'planned', ...partial }) as Corridor

  it('synonyms share one status key and merged counts', () => {
    expect(corridorStatusKey('not-activated')).toBe('planned')
    expect(corridorStatusKey('live')).toBe('active')
    expect(normalizeStatusCounts({ planned: 2, 'not-activated': 3, live: 1, active: 4 }))
      .toEqual({ planned: 5, active: 5 })
    expect(normalizeStatusCounts({})).toBeUndefined()
  })

  it('planned-vs-active disagreement is surfaced, agreement is silent', () => {
    expect(corridorStatusConflict(corridor({ activationStatus: 'not-activated', status: 'active' })))
      .toMatch(/Also reported as Active/)
    expect(corridorStatusConflict(corridor({ activationStatus: 'planned', status: 'not-activated' }))).toBeNull()
    expect(corridorStatusConflict(corridor({ activationStatus: 'planned', activationLabel: 'Active' })))
      .toMatch(/does not match/)
  })

  it('duplicate corridors render once and status disagreement is flagged', () => {
    const result = dedupeCorridors([
      corridor({}),
      corridor({ activationStatus: 'active' }),
      corridor({ corridorId: 'NGN-GBP' }),
    ])
    expect(result.items).toHaveLength(2)
    expect(result.duplicateCount).toBe(1)
    expect([...result.conflictingIds]).toEqual(['NGN-USD'])
  })

  it('duplicate settled-value rows for one currency are summed, not repeated', () => {
    expect(aggregateSettled([
      { corridor: 'NGN-USD', currency: 'NGN', amountMinor: 100 },
      { corridor: 'NGN-USD', currency: 'NGN', amountMinor: 250 },
      { corridor: 'NGN-USD', currency: 'USD', amountMinor: 7 },
    ])).toEqual([
      { corridor: 'NGN-USD', currency: 'NGN', amountMinor: 350 },
      { corridor: 'NGN-USD', currency: 'USD', amountMinor: 7 },
    ])
  })

  describe('rendered page', () => {
    let fetchMock: ReturnType<typeof vi.fn>
    beforeEach(() => { fetchMock = installFetchMock() })
    afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

    it('duplicate planned/active rows show one row with the conflict named', async () => {
      const base = {
        corridorId: 'NGN-USD', supportedCurrencies: ['NGN', 'USD'], supportedAssets: [],
        sourceRails: [], destinationRails: [], settlementAsset: 'USDC',
      }
      fetchMock.mockImplementation((url: string) => {
        if (url.includes('/admin/corridors')) {
          return Promise.resolve(jsonResponse({
            data: [
              { ...base, activationStatus: 'not-activated', status: 'active' },
              { ...base, activationStatus: 'active' },
            ],
            page: { page: 1, pageSize: 25, totalItems: 2, totalPages: 1 },
            meta: { summary: { total: 2, byStatus: { 'not-activated': 1, live: 1 } } },
          }))
        }
        return Promise.resolve(jsonResponse({ data: {} }))
      })
      renderWithRouter(<Corridors />, '/corridors')
      await waitFor(() => expect(screen.getByText(/duplicate corridor row\(s\)/)).toBeInTheDocument())
      expect(screen.getAllByText('NGN-USD')).toHaveLength(1)
      expect(screen.getByText(/Also reported as Active/)).toBeInTheDocument()
      expect(screen.getByText(/Duplicate rows for this corridor reported different statuses/)).toBeInTheDocument()
      // Active card counts the summary 'live' synonym as active.
      expect(screen.getByText('Active (configured)').parentElement?.textContent).toContain('1')
    })
  })
})
