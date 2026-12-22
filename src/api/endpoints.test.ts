import { describe, expect, it } from 'vitest'
import { ADMIN_ENDPOINTS } from './endpoints'

/**
 * 14 Dec 2026 batch: E30/E33/E34/E36, E47, E51 and E61 moved from their
 * gateway proxy mounts to Admin BFF routes with the same suffix under
 * `/api/v1/admin`. The proxy mounts allow `admin` only at the gateway,
 * so read-only / compliance sessions could not use them; the BFF routes
 * ride the server-managed session like every other Admin read.
 */
describe('Admin BFF endpoint paths (14 Dec 2026 proxy → BFF batch)', () => {
  it('risk limits and fee schedules use the BFF routes', () => {
    expect(ADMIN_ENDPOINTS.riskLimits.path).toBe('/api/v1/admin/risk/limits')
    expect(ADMIN_ENDPOINTS.feeSchedules.path).toBe('/api/v1/admin/fees/schedules')
  })

  it('reconciliation actions use the BFF routes', () => {
    expect(ADMIN_ENDPOINTS.varianceResolve('brk 1').path).toBe(
      '/api/v1/admin/reconciliation/variances/brk%201/resolve',
    )
    expect(ADMIN_ENDPOINTS.reconRunStart.path).toBe('/api/v1/admin/reconciliation/run')
    expect(ADMIN_ENDPOINTS.railReportFetch.path).toBe(
      '/api/v1/admin/reconciliation/rail-report/fetch',
    )
    expect(ADMIN_ENDPOINTS.reconNetworkSummary.path).toBe(
      '/api/v1/admin/reconciliation/network/summary',
    )
  })

  it('reserve verify uses the BFF route', () => {
    expect(ADMIN_ENDPOINTS.reserveVerify.path).toBe('/api/v1/admin/reserves/verify')
  })

  it('issuance mint/redeem stay on the proxy mount (staff 403 is intentional)', () => {
    expect(ADMIN_ENDPOINTS.issuanceMint.path).toBe('/api/v1/issuance/mint')
    expect(ADMIN_ENDPOINTS.issuanceRedeem.path).toBe('/api/v1/issuance/redeem')
  })

  it('endpoints with no BFF route in this batch stay proxied', () => {
    expect(ADMIN_ENDPOINTS.settlementCreate.path).toBe('/api/v1/settlements')
    expect(ADMIN_ENDPOINTS.ledgerBalance('acct_9').path).toBe(
      '/api/v1/ledgers/acct_9/balances',
    )
    expect(ADMIN_ENDPOINTS.analyticsExecutive.path).toBe('/api/v1/analytics/executive')
    expect(ADMIN_ENDPOINTS.analyticsSettlement.path).toBe('/api/v1/analytics/settlement')
  })

  it('institution update save uses the BFF session route, never the proxy mount', () => {
    expect(ADMIN_ENDPOINTS.institutionStatus('inst_a').path).toBe(
      '/api/v1/admin/institutions/inst_a/status',
    )
  })

  it('KYB backfill uses the Admin BFF route', () => {
    expect(ADMIN_ENDPOINTS.institutionKybBackfill.path).toBe(
      '/api/v1/admin/institutions/kyb-backfill',
    )
    expect(ADMIN_ENDPOINTS.institutionKybBackfill.status).toBe('exists')
  })
})
