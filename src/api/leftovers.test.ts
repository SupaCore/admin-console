import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { disableUser, inviteUser, resetUserMfa } from './admin'
import { createIntegration, createRail, updateCorridor, updateRail } from './a2a3'
import { errorResponse, installFetchMock, jsonResponse } from '../test-helpers'

/**
 * Admin leftovers API layer (19 Dec 2026): corridor PATCH edit, rail
 * create/edit aliases, user invite/disable/MFA reset — all against
 * the admin-backend-leftovers endpoints. Dual-control filings return
 * the 202 PENDING approval; notes/name edits return the applied row.
 * The page must be able to tell the two apart, so these pin both.
 */
const APPROVAL = {
  approvalId: 'ap_left_1',
  action: 'corridor.update',
  targetType: 'corridor',
  targetId: 'NG-US',
  makerId: 'maker-1',
  status: 'PENDING',
  reason: 'edit',
  createdAt: '2026-12-19T00:00:00Z',
  expiresAt: '2026-12-20T00:00:00Z',
  requiredSignoffs: ['admin'],
  decisions: null,
}

describe('Admin leftovers API layer', () => {
  let fetchMock: ReturnType<typeof vi.fn>
  beforeEach(() => {
    fetchMock = installFetchMock()
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  const lastCall = () => {
    const [url, init] = fetchMock.mock.calls.at(-1) as [string, RequestInit]
    return { url, init, body: JSON.parse(String(init.body)) }
  }

  it('updateCorridor material edit returns the approval, notes edit the applied row', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ data: APPROVAL }, 202))
    const filed = await updateCorridor(
      'NG-US',
      { supportedCurrencies: ['NGN', 'USD', 'EUR'], reason: 'widen' },
      { idempotencyKey: 'k-1' },
    )
    expect(filed.kind).toBe('approval')
    if (filed.kind === 'approval') {
      expect(filed.approval.approvalId).toBe('ap_left_1')
      expect(filed.approval.decisions).toEqual([])
      expect(filed.approval.requiredSignoffs).toBe(1)
    }
    expect(lastCall().url).toContain('/api/v1/admin/corridors/NG-US')
    expect(lastCall().init.method).toBe('PATCH')
    expect(new Headers(lastCall().init.headers).get('Idempotency-Key')).toBe('k-1')

    fetchMock.mockResolvedValue(
      jsonResponse({ data: { corridorId: 'NG-US', notes: 'reviewed', activationStatus: 'planned' } }),
    )
    const applied = await updateCorridor('NG-US', { notes: 'reviewed', reason: 'note' })
    expect(applied.kind).toBe('applied')
    if (applied.kind === 'applied') expect(applied.corridor.notes).toBe('reviewed')
  })

  it('createIntegration / createRail file dual control (202), never a created row', async () => {
    fetchMock.mockImplementation(() =>
      Promise.resolve(
        jsonResponse({ data: { ...APPROVAL, action: 'integration.create', targetId: 'new-rail' } }, 202),
      ),
    )
    const body = {
      id: 'new-rail',
      name: 'New Rail',
      category: 'banking',
      networkOrRail: 'NewRail',
      reason: 'add rail',
    }
    const viaIntegrations = await createIntegration(body)
    expect(viaIntegrations.action).toBe('integration.create')
    expect(lastCall().url).toContain('/api/v1/admin/integrations')
    expect(lastCall().body).toMatchObject({ id: 'new-rail', reason: 'add rail' })

    const viaRails = await createRail(body)
    expect(viaRails.action).toBe('integration.create')
    expect(lastCall().url).toContain('/api/v1/admin/rails')
    expect(lastCall().init.method).toBe('POST')
  })

  it('updateRail scope edit returns approval; name edit applies', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({ data: { ...APPROVAL, action: 'integration.update', targetId: 'swift' } }, 202),
    )
    const filed = await updateRail('swift', {
      supportedCurrencies: ['USD', 'EUR'],
      reason: 'widen scope',
    })
    expect(filed.kind).toBe('approval')
    expect(lastCall().url).toContain('/api/v1/admin/rails/swift')
    expect(lastCall().init.method).toBe('PATCH')

    fetchMock.mockResolvedValue(
      jsonResponse({ data: { integrationId: 'swift', name: 'SWIFT', activationStatus: 'planned' } }),
    )
    const applied = await updateRail('swift', { name: 'SWIFT', reason: 'rename' })
    expect(applied.kind).toBe('applied')
  })

  it('invite / disable / MFA reset POST the dedicated routes with reason', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({ data: { ...APPROVAL, action: 'user.invite', targetId: 'new@example.com' } }, 202),
    )
    const invite = await inviteUser(
      { email: 'new@example.com', roles: ['read-only'], reason: 'join' },
      { idempotencyKey: 'k-inv' },
    )
    expect(invite.action).toBe('user.invite')
    expect(lastCall().url).toContain('/api/v1/admin/users/invite')
    expect(lastCall().body).toEqual({
      email: 'new@example.com',
      roles: ['read-only'],
      reason: 'join',
    })
    expect(new Headers(lastCall().init.headers).get('Idempotency-Key')).toBe('k-inv')

    fetchMock.mockResolvedValue(
      jsonResponse({ data: { ...APPROVAL, action: 'user.disable', targetId: 'user-1' } }, 202),
    )
    await disableUser('user-1', { reason: 'left' })
    expect(lastCall().url).toContain('/api/v1/admin/users/user-1/disable')
    expect(lastCall().body).toEqual({ reason: 'left' })

    fetchMock.mockResolvedValue(
      jsonResponse({ data: { ...APPROVAL, action: 'user.mfa-reset', targetId: 'user-1' } }, 202),
    )
    await resetUserMfa('user-1', { reason: 'lost phone' })
    expect(lastCall().url).toContain('/api/v1/admin/users/user-1/mfa-reset')
  })

  it('unconfigured Keycloak 503 surfaces the backend detail, not a fake success', async () => {
    fetchMock.mockResolvedValue(
      errorResponse(
        'keycloak admin not configured',
        'user lifecycle actions need a Keycloak Admin service account; KEYCLOAK_ADMIN_URL is not configured on this gateway — no approval was filed and nothing was changed in Keycloak',
        503,
      ),
    )
    await expect(
      inviteUser({ email: 'new@example.com', reason: 'join' }),
    ).rejects.toThrow(/KEYCLOAK_ADMIN_URL/)
  })
})
