import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./client', () => ({
  get: vi.fn(),
  getArray: vi.fn(),
  getList: vi.fn(),
  post: vi.fn(),
  put: vi.fn(),
}))

import { get, post } from './client'
import { ApiError } from './errors'
import { ADMIN_ENDPOINTS } from './endpoints'
import {
  assetApprovalLabel,
  fetchIssuerAuthorisation,
  fileIssuerAuthorisation,
  fileIssuerTransition,
  isSelfApproval,
  issuerAuthorisationColumnLabel,
  issuerStatusLabel,
  issuerTransitionsForStatus,
  maskBankingDetails,
  parseRepresentatives,
  SELF_APPROVAL_REASON,
  type AssetRecord,
} from './operations'

const getMock = vi.mocked(get)
const postMock = vi.mocked(post)

const filing = {
  legalEntity: ' Example Issuer Ltd ',
  licence: 'LIC-1',
  authorisedRepresentatives: [' Ada Lovelace ', '', 'Grace Hopper'],
  custodian: 'Custodian Co',
  bankingDetails: 'GB29NWBK60161331926819',
  jurisdiction: 'GB',
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('issuer authorisation endpoints', () => {
  it('uses the BFF asset routes with an encoded id', () => {
    expect(ADMIN_ENDPOINTS.issuerAuthorisation('asset 1').path).toBe(
      '/api/v1/admin/assets/asset%201/issuer-authorisation',
    )
    for (const action of [
      'approve-issuer',
      'activate-issuer',
      'suspend-issuer',
      'resume-issuer',
      'retire-issuer',
    ] as const) {
      expect(ADMIN_ENDPOINTS.issuerAuthorisationTransition('a1', action).path).toBe(
        `/api/v1/admin/assets/a1/issuer-authorisation/${action}`,
      )
    }
  })
})

describe('fetchIssuerAuthorisation', () => {
  it('returns the record when one is filed', async () => {
    getMock.mockResolvedValue({ legalEntity: 'Example Issuer Ltd', status: 'ACTIVE' })
    await expect(fetchIssuerAuthorisation('a1')).resolves.toMatchObject({ status: 'ACTIVE' })
    expect(getMock).toHaveBeenCalledWith('/api/v1/admin/assets/a1/issuer-authorisation')
  })

  it('404 means none filed, not an error', async () => {
    getMock.mockRejectedValue(
      new ApiError({ kind: 'not-found', status: 404, message: 'not found' }),
    )
    await expect(fetchIssuerAuthorisation('a1')).resolves.toBeNull()
  })

  it('other failures throw so unavailable is never shown as none', async () => {
    getMock.mockRejectedValue(
      new ApiError({ kind: 'server', status: 503, message: 'unavailable' }),
    )
    await expect(fetchIssuerAuthorisation('a1')).rejects.toThrow('unavailable')
  })
})

describe('filing', () => {
  it('posts the trimmed filing for checker approval', async () => {
    postMock.mockResolvedValue({ status: 'pending' })
    await fileIssuerAuthorisation('a1', filing, { idempotencyKey: 'k1' })
    expect(postMock).toHaveBeenCalledWith(
      '/api/v1/admin/assets/a1/issuer-authorisation',
      {
        legalEntity: 'Example Issuer Ltd',
        licence: 'LIC-1',
        authorisedRepresentatives: ['Ada Lovelace', 'Grace Hopper'],
        custodian: 'Custodian Co',
        bankingDetails: 'GB29NWBK60161331926819',
        jurisdiction: 'GB',
      },
      { idempotencyKey: 'k1' },
    )
  })

  it('rejects when any required field is blank and never posts', async () => {
    for (const blank of [
      { legalEntity: ' ' },
      { licence: '' },
      { authorisedRepresentatives: [' '] },
      { custodian: '' },
      { bankingDetails: '' },
      { jurisdiction: '' },
    ]) {
      await expect(fileIssuerAuthorisation('a1', { ...filing, ...blank })).rejects.toThrow(
        /all required/,
      )
    }
    expect(postMock).not.toHaveBeenCalled()
  })

  it('files each transition to its own route', async () => {
    postMock.mockResolvedValue({})
    await fileIssuerTransition('a1', 'activate-issuer')
    expect(postMock).toHaveBeenCalledWith(
      '/api/v1/admin/assets/a1/issuer-authorisation/activate-issuer',
      {},
      {},
    )
  })
})

describe('pure helpers', () => {
  it('parses representatives split by commas and new lines', () => {
    expect(parseRepresentatives('Ada Lovelace, Grace Hopper\nAlan Turing,, \n')).toEqual([
      'Ada Lovelace',
      'Grace Hopper',
      'Alan Turing',
    ])
    expect(parseRepresentatives('  ')).toEqual([])
  })

  it('labels every lifecycle status in plain English', () => {
    expect(issuerStatusLabel('ISSUER_PENDING')).toBe('Pending issuer approval')
    expect(issuerStatusLabel('ISSUER_APPROVED')).toBe('Issuer approved')
    expect(issuerStatusLabel('ACTIVE')).toBe('Active')
    expect(issuerStatusLabel('SUSPENDED')).toBe('Suspended')
    expect(issuerStatusLabel('RETIRED')).toBe('Retired')
    expect(issuerStatusLabel(undefined)).toBe('Status not reported')
  })

  it('offers only the transitions valid from each status', () => {
    expect(issuerTransitionsForStatus('ISSUER_PENDING').map((t) => t.action)).toEqual([
      'approve-issuer',
    ])
    expect(issuerTransitionsForStatus('ISSUER_APPROVED').map((t) => t.label)).toEqual([
      'Activate',
      'Retire',
    ])
    expect(issuerTransitionsForStatus('ACTIVE').map((t) => t.action)).toEqual([
      'suspend-issuer',
      'retire-issuer',
    ])
    expect(issuerTransitionsForStatus('SUSPENDED').map((t) => t.action)).toEqual([
      'resume-issuer',
      'retire-issuer',
    ])
    expect(issuerTransitionsForStatus('RETIRED')).toEqual([])
    expect(issuerTransitionsForStatus(undefined)).toEqual([])
  })

  it('column label separates none filed from not reported', () => {
    const base: AssetRecord = { id: 'a1', symbol: 'TESTUSD', name: 'Test Dollar' }
    expect(issuerAuthorisationColumnLabel({ ...base, issuerAuthorisation: null })).toBe(
      'None filed',
    )
    expect(issuerAuthorisationColumnLabel(base)).toBe('Not reported — open details')
    expect(
      issuerAuthorisationColumnLabel({
        ...base,
        issuerAuthorisation: { status: 'ISSUER_PENDING' },
      }),
    ).toBe('Pending issuer approval')
  })

  it('masks banking details and never returns them in full', () => {
    const masked = maskBankingDetails('GB29 NWBK 6016 1331 9268 19')
    expect(masked).toContain('6819')
    expect(masked).not.toContain('GB29')
    expect(maskBankingDetails('12345')).toBe('Recorded — hidden for safety')
    expect(maskBankingDetails('')).toBe('Not recorded')
    expect(maskBankingDetails(undefined)).toBe('Not recorded')
  })
})

describe('self-approval and pending labels', () => {
  it('blocks only the maker, with the exact reason copy', () => {
    expect(isSelfApproval({ maker: 'user-1' }, 'user-1')).toBe(true)
    expect(isSelfApproval({ maker: 'user-1' }, 'user-2')).toBe(false)
    expect(isSelfApproval({ maker: undefined }, 'user-1')).toBe(false)
    expect(isSelfApproval({ maker: 'user-1' }, null)).toBe(false)
    expect(SELF_APPROVAL_REASON).toBe('You filed this — a different checker must approve')
  })

  it('labels an issuer filing with a payload summary and masked banking', () => {
    const label = assetApprovalLabel(
      {
        id: 'ap1',
        kind: 'issuer-authorisation',
        action: 'file',
        maker: 'user-1',
        payload: {
          legalEntity: 'Example Issuer Ltd',
          licence: 'LIC-1',
          jurisdiction: 'GB',
          custodian: 'Custodian Co',
          authorisedRepresentatives: ['Ada Lovelace'],
          bankingDetails: 'GB29NWBK60161331926819',
        },
      },
      { name: 'Test Dollar', symbol: 'TESTUSD' },
    )
    expect(label).toContain('Issuer authorisation filed — Test Dollar (TESTUSD)')
    expect(label).toContain('Example Issuer Ltd')
    expect(label).toContain('licence LIC-1')
    expect(label).not.toContain('GB29NWBK60161331926819')
  })

  it('labels issuer transitions and denomination filings plainly', () => {
    expect(
      assetApprovalLabel(
        { id: 'ap2', kind: 'issuer-authorisation', action: 'suspend-issuer' },
        { name: 'Test Dollar', symbol: 'TESTUSD' },
      ),
    ).toBe('Suspend issuer — Test Dollar (TESTUSD)')
    expect(
      assetApprovalLabel(
        { id: 'ap3', kind: 'asset-update', action: 'update', payload: { denomination: 'JPY' } },
        { name: 'Test Zero', symbol: 'TESTZERO', denomination: null },
      ),
    ).toContain('Denomination change to JPY')
  })
})
