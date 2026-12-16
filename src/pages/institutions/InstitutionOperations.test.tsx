import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { configure, fireEvent, screen, waitFor } from '@testing-library/react'
configure({ asyncUtilTimeout: 10000 })
import userEvent from '@testing-library/user-event'
import { InstitutionOperations } from './InstitutionOperations'
import { installFetchMock, jsonResponse, renderWithRouter } from '../../test-helpers'

describe('Create institution (Wave B)', () => {
  let fetchMock: ReturnType<typeof vi.fn>
  beforeEach(() => {
    fetchMock = installFetchMock()
    fetchMock.mockImplementation(() =>
      Promise.resolve(jsonResponse({ data: { approvalId: 'ap_1', action: 'institution.create', targetType: 'institution', targetId: 'Demo Bank', makerId: 'user-1', status: 'PENDING', reason: 'pilot', createdAt: '2026-12-14T00:00:00Z', expiresAt: '2026-12-15T00:00:00Z', requiredSignoffs: 1, decisions: [] } })),
    )
  })
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

  it('files creation with a major-unit opening limit converted behind the scenes', async () => {
    const user = userEvent.setup()
    renderWithRouter(<InstitutionOperations onChanged={() => {}} />, '/institutions')
    await user.click(screen.getByRole('button', { name: 'Create institution' }))
    await user.type(screen.getByLabelText('Institution name'), 'Demo Bank')
    await user.type(screen.getByLabelText('Legal name'), 'Demo Bank Ltd')
    await user.selectOptions(screen.getByLabelText('Jurisdiction'), 'NG')
    await user.selectOptions(screen.getByLabelText('Institution type'), 'bank')
    await user.type(screen.getByLabelText('Contact name'), 'Adaeze Okafor')
    await user.type(screen.getByLabelText('Contact email'), 'ops@demobank.example')
    await user.type(screen.getByLabelText('Registration number'), 'RC123456')
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    fireEvent.change(screen.getByLabelText('Opening limit (optional) in USD'), { target: { value: '10000' } })
    await waitFor(() => expect(screen.getByText(/files as 1,000,000 minor units/)).toBeInTheDocument())
    await user.type(screen.getByLabelText('Reason'), 'Pilot partner')
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    expect(screen.queryByText(/Planned/)).not.toBeInTheDocument()
    expect(screen.getByText(/Nigeria \(NG\)/)).toBeInTheDocument()
    await user.click(screen.getByText('File institution creation'))
    await waitFor(() => expect(screen.getByText(/second admin must approve it in Approvals/)).toBeInTheDocument())
    const call = fetchMock.mock.calls.find(([url]) => (url as string).includes('/api/v1/admin/approvals'))
    expect(call).toBeDefined()
    const body = JSON.parse((call as [string, RequestInit])[1].body as string)
    expect(body).toMatchObject({
      action: 'institution.create',
      payload: { name: 'Demo Bank', legalName: 'Demo Bank Ltd', jurisdiction: 'NG', institutionType: 'bank', contactName: 'Adaeze Okafor', contactEmail: 'ops@demobank.example', registrationNumber: 'RC123456', openingLimitCurrency: 'USD', openingLimitMinor: 1000000 },
    })
  })

  it('keeps Continue disabled until step 1 is valid and shows inline errors', async () => {
    const user = userEvent.setup()
    renderWithRouter(<InstitutionOperations onChanged={() => {}} />, '/institutions')
    await user.click(screen.getByRole('button', { name: 'Create institution' }))
    expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled()
    await user.type(screen.getByLabelText('Contact email'), 'not-an-email')
    expect(await screen.findByText('Enter a valid contact email.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled()
    // Required markers are visible on required fields.
    expect(screen.getByText('Institution name')).toBeInTheDocument()
    expect(screen.getAllByText('*').length).toBeGreaterThan(0)
  })
})
