import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { configure, fireEvent, screen, waitFor } from '@testing-library/react'

configure({ asyncUtilTimeout: 10000 })
import userEvent from '@testing-library/user-event'
import { InstitutionOperations } from './InstitutionOperations'
import { installFetchMock, jsonResponse, renderWithRouter } from '../../test-helpers'

const INSTITUTIONS = [
  { id: 'inst_a', name: 'Bank A', status: 'active', kybStatus: 'pending', kybExpiresAt: null },
  { id: 'inst_b', name: 'Bank B', status: 'active', kybStatus: 'approved', kybExpiresAt: '2099-01-01T00:00:00Z' },
]
const ONBOARDING = [
  { id: 'ob_1', institutionId: 'inst_a', status: 'IN_REVIEW', updatedAt: '2026-11-20T00:00:00Z' },
]

describe('InstitutionOperations (Wave 1)', () => {
  let fetchMock: ReturnType<typeof vi.fn>

  beforeEach(() => {
    fetchMock = installFetchMock()
    fetchMock.mockImplementation(() =>
      Promise.resolve(
        jsonResponse({
          data: {
            approvalId: 'ap_1',
            action: 'institution.create',
            targetType: 'institution',
            targetId: 'Demo Bank',
            makerId: 'user-1',
            status: 'PENDING',
            reason: 'pilot',
            createdAt: '2026-12-14T00:00:00Z',
            expiresAt: '2026-12-15T00:00:00Z',
            requiredSignoffs: 1,
            decisions: [],
          },
        }),
      ),
    )
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  function renderOps() {
    return renderWithRouter(
      <InstitutionOperations
        institutions={INSTITUTIONS}
        onboarding={ONBOARDING}
        onboardingUnavailable={false}
        onChanged={() => {}}
      />,
      '/institutions',
    )
  }

  it('files institution creation for checker approval with structured fields', async () => {
    const user = userEvent.setup()
    renderOps()
    await user.click(screen.getByRole('button', { name: 'Create institution' }))
    await user.type(screen.getByLabelText('Institution name'), 'Demo Bank')
    await user.type(screen.getByLabelText('Legal name'), 'Demo Bank Ltd')
    await user.type(screen.getByLabelText('Jurisdiction'), 'NG')
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    // Opening limit in major units converts to minor behind the scenes.
    fireEvent.change(screen.getByLabelText('Opening limit (optional) in USD'), { target: { value: '10000' } })
    await waitFor(() => expect(screen.getByText(/files as 1,000,000 minor units/)).toBeInTheDocument())
    await user.type(screen.getByLabelText('Reason'), 'Pilot partner')
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    expect(screen.getByText(/Planned enforcement/)).toBeInTheDocument()
    await user.click(screen.getByText('File institution creation'))

    await waitFor(() =>
      expect(screen.getByText(/second admin must approve it in Approvals/)).toBeInTheDocument(),
    )
    const call = fetchMock.mock.calls.find(([url]) =>
      (url as string).includes('/api/v1/admin/approvals'),
    )
    expect(call).toBeDefined()
    const body = JSON.parse((call as [string, RequestInit])[1].body as string)
    expect(body).toMatchObject({
      action: 'institution.create',
      targetType: 'institution',
      reason: 'Pilot partner',
      payload: {
        name: 'Demo Bank',
        legalName: 'Demo Bank Ltd',
        jurisdiction: 'NG',
        openingLimitCurrency: 'USD',
        openingLimitMinor: 1000000,
      },
    })
  })

  it('KYB queue lists only pending/expired and approves by name picker', async () => {
    const user = userEvent.setup()
    renderOps()
    expect(screen.getAllByText('Bank A').length).toBeGreaterThan(0)
    await user.click(screen.getByLabelText('Institution for KYB approval'))
    // Two Bank A options exist (KYB + onboarding pickers); pick the first.
    await user.click(screen.getAllByRole('button', { name: /Bank A/ })[0])
    await user.click(screen.getByText('Approve KYB'))
    await waitFor(() => expect(screen.getByText(/KYB approved for Bank A/)).toBeInTheDocument())
    const call = fetchMock.mock.calls.find(([url]) =>
      (url as string).includes('/api/v1/admin/compliance/kyb/inst_a/approve'),
    )
    expect(call).toBeDefined()
    const body = JSON.parse((call as [string, RequestInit])[1].body as string)
    expect(body.expiresAt).toMatch(/T00:00:00Z$/)
  })

  it('onboarding approve sends actor from the session', async () => {
    const user = userEvent.setup()
    renderOps()
    await user.click(screen.getByText('Approve'))
    await waitFor(() =>
      expect(screen.getByText(/Onboarding for Bank A: approve recorded/)).toBeInTheDocument(),
    )
    const call = fetchMock.mock.calls.find(([url]) =>
      (url as string).includes('/api/v1/admin/onboarding/ob_1/approve'),
    )
    expect(call).toBeDefined()
    const body = JSON.parse((call as [string, RequestInit])[1].body as string)
    expect(body.actor).toBe('Ada Admin')
  })

  it('onboarding reject without a reason is refused locally', async () => {
    const user = userEvent.setup()
    renderOps()
    await user.click(screen.getByText('Reject'))
    await waitFor(() =>
      expect(screen.getByText(/reason is required to reject/)).toBeInTheDocument(),
    )
    expect(
      fetchMock.mock.calls.some(([url]) => (url as string).includes('/reject')),
    ).toBe(false)
  })
})
