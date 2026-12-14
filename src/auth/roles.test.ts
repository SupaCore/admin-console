import { describe, expect, it } from 'vitest'
import { canAccessRoute, canPerform, consoleRoles, normalizeRole } from './roles'

describe('frontend role gating (usability only; backend enforces)', () => {
  it('normalises backend aliases and drops non-admin roles', () => {
    expect(normalizeRole('ops')).toBe('operator')
    expect(normalizeRole('audit')).toBe('auditor')
    expect(normalizeRole('issuer')).toBeNull()
    expect(consoleRoles(['admin', 'offline_access', 'default-roles-supacore-staging'])).toEqual([
      'admin',
    ])
    expect(consoleRoles(undefined)).toEqual([])
  })

  it('admin sees every screen', () => {
    for (const path of ['/', '/users', '/treasury', '/network', '/settings']) {
      expect(canAccessRoute(['admin'], path)).toBe(true)
    }
  })

  it('read-only sees read screens but not users', () => {
    expect(canAccessRoute(['read-only'], '/ledger')).toBe(true)
    expect(canAccessRoute(['read-only'], '/approvals')).toBe(true)
    expect(canAccessRoute(['read-only'], '/users')).toBe(false)
  })

  it('compliance sees overview, settlements, compliance and audit only', () => {
    expect(canAccessRoute(['compliance'], '/')).toBe(true)
    expect(canAccessRoute(['compliance'], '/settlements/abc')).toBe(true)
    expect(canAccessRoute(['compliance'], '/compliance')).toBe(true)
    expect(canAccessRoute(['compliance'], '/audit')).toBe(true)
    expect(canAccessRoute(['compliance'], '/ledger')).toBe(false)
    expect(canAccessRoute(['compliance'], '/treasury')).toBe(false)
    expect(canAccessRoute(['compliance'], '/users')).toBe(false)
  })

  it('auditor and operator (ops alias) see network and corridors', () => {
    expect(canAccessRoute(['auditor'], '/network')).toBe(true)
    expect(canAccessRoute(['auditor'], '/approvals')).toBe(true)
    expect(canAccessRoute(['auditor'], '/ledger')).toBe(false)
    expect(canAccessRoute(['ops'], '/corridors')).toBe(true)
    expect(canAccessRoute(['operator'], '/network')).toBe(true)
    expect(canAccessRoute(['operator'], '/')).toBe(false)
  })

  it('treasury and non-admin roles see no money screens', () => {
    expect(canAccessRoute(['treasury'], '/treasury')).toBe(false)
    expect(canAccessRoute(['treasury'], '/settings')).toBe(true)
    expect(canAccessRoute(['issuer'], '/')).toBe(false)
    expect(canAccessRoute([], '/')).toBe(false)
  })

  it('assets is gated and operator sees alerts, on-call and compliance (audit fix)', () => {
    expect(canAccessRoute(['operator'], '/assets')).toBe(true)
    expect(canAccessRoute(['auditor'], '/assets')).toBe(true)
    expect(canAccessRoute(['compliance'], '/assets')).toBe(false)
    expect(canAccessRoute(['treasury'], '/assets')).toBe(false)
    expect(canAccessRoute([], '/assets')).toBe(false)
    expect(canAccessRoute(['operator'], '/alerts')).toBe(true)
    expect(canAccessRoute(['operator'], '/oncall')).toBe(true)
    expect(canAccessRoute(['operator'], '/compliance')).toBe(true)
    expect(canAccessRoute(['auditor'], '/alerts')).toBe(false)
  })

  it('unknown routes stay visible so the honest 404 renders', () => {
    expect(canAccessRoute(['read-only'], '/no-such-page')).toBe(true)
  })

  it('actions mirror backend mutation gates', () => {
    expect(canPerform(['admin'], 'mutate')).toBe(true)
    expect(canPerform(['read-only'], 'mutate')).toBe(false)
    expect(canPerform(['compliance'], 'mutate')).toBe(false)
    expect(canPerform(['admin'], 'decideApproval')).toBe(true)
    expect(canPerform(['compliance'], 'decideApproval')).toBe(true)
    expect(canPerform(['read-only'], 'decideApproval')).toBe(false)
    expect(canPerform(['auditor'], 'decideApproval')).toBe(false)
    expect(canPerform(['admin'], 'operate')).toBe(true)
    expect(canPerform(['operator'], 'operate')).toBe(true)
    expect(canPerform(['ops'], 'operate')).toBe(true)
    expect(canPerform(['read-only'], 'operate')).toBe(false)
    expect(canPerform(['compliance'], 'operate')).toBe(false)
    expect(canPerform(['operator'], 'mutate')).toBe(false)
  })
})
