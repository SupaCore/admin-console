import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { configure, screen, waitFor } from '@testing-library/react'
configure({ asyncUtilTimeout: 10000 })
import userEvent from '@testing-library/user-event'
import RuleChangeForm from './RuleChangeForm'
import { installFetchMock, jsonResponse, renderWithRouter } from '../test-helpers'

describe('structured rule forms — routing and risk', () => {
  let fetchMock: ReturnType<typeof vi.fn>
  beforeEach(() => { fetchMock = installFetchMock() })
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

  function mockCreate() {
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/change-requests') && init?.method === 'POST') {
        return Promise.resolve(jsonResponse({ data: { changeRequestId: 'cr_9', kind: 'routing', targetId: 'NG-USD main', proposedChange: {}, reason: 'x', status: 'PENDING' } }))
      }
      return Promise.resolve(jsonResponse({ data: [] }))
    })
  }

  it('routing: plain fields, condition amount in major units, checker diff', async () => {
    mockCreate()
    const user = userEvent.setup()
    renderWithRouter(<RuleChangeForm kinds={['routing']} defaultKind="routing" onSubmitted={() => {}} />, '/pricing')
    await user.click(screen.getByLabelText('Change target'))
    await user.paste('NG-USD main')
    await user.click(screen.getByLabelText('Route name'))
    await user.paste('NG-USD main')
    await user.click(screen.getByLabelText('Corridor'))
    await user.paste('NG-USD')
    await user.click(screen.getByLabelText('Rail or provider'))
    await user.paste('circle')
    await user.click(screen.getByLabelText('Currency'))
    await user.paste('USD')
    // No prefills: priority, condition and action are chosen explicitly.
    await user.click(screen.getByLabelText('Priority'))
    await user.paste('1')
    await user.click(screen.getByLabelText('When does this route apply?'))
    await user.click(await screen.findByRole('option', { name: 'Always' }))
    await user.click(screen.getByLabelText('What happens?'))
    await user.click(await screen.findByRole('option', { name: 'Use this rail' }))
    await user.click(screen.getByLabelText('Reason'))
    await user.paste('make circle the main route')
    await user.click(screen.getByText('Review what will change'))
    await waitFor(() => expect(screen.getByText('Checker review — exactly what will change')).toBeInTheDocument())
    expect(screen.getByText('Use circle')).toBeInTheDocument()
    await user.click(screen.getByText('Send for checker approval'))
    await waitFor(() => expect(screen.getByText(/Change filed \(cr_9\)/)).toBeInTheDocument())
    const post = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST')
    const body = JSON.parse(String(post?.[1]?.body))
    expect(body.kind).toBe('routing')
    expect(body.targetType).toBe('routing-rule')
    expect(body.proposedChange.rail).toBe('circle')
    expect(body.proposedChange.priority).toBe(1)
  })

  it('risk: JPY amount has no decimals and converts exactly', async () => {
    mockCreate()
    const user = userEvent.setup()
    renderWithRouter(
      <RuleChangeForm
        kinds={['limit']}
        defaultKind="limit"
        institutions={[{ id: 'inst_a', name: 'Acme Bank' }]}
        institutionId="inst_a"
        onInstitutionChange={() => {}}
        onSubmitted={() => {}}
      />,
      '/policy',
    )
    await user.clear(screen.getByLabelText('Currency'))
    await user.click(screen.getByLabelText('Currency'))
    await user.paste('JPY')
    await user.click(screen.getByLabelText('Highest exposure'))
    await user.paste('500000')
    await user.click(screen.getByLabelText('Reason'))
    await user.paste('set the yen exposure cap')
    await user.click(screen.getByText('Review what will change'))
    await waitFor(() => expect(screen.getByText('JPY 500,000')).toBeInTheDocument())
    await user.click(screen.getByText('Send for checker approval'))
    await waitFor(() => expect(screen.getByText(/Change filed/)).toBeInTheDocument())
    const post = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST')
    const body = JSON.parse(String(post?.[1]?.body))
    expect(body.kind).toBe('limit')
    expect(body.targetType).toBe('institution')
    expect(body.proposedChange.maxExposure).toBe(500000)
  })

  it('rejects minor-unit style decimals for JPY with a plain message', async () => {
    mockCreate()
    const user = userEvent.setup()
    renderWithRouter(
      <RuleChangeForm kinds={['limit']} defaultKind="limit" institutions={[{ id: 'inst_a', name: 'Acme Bank' }]} institutionId="inst_a" onInstitutionChange={() => {}} onSubmitted={() => {}} />,
      '/policy',
    )
    await user.clear(screen.getByLabelText('Currency'))
    await user.click(screen.getByLabelText('Currency'))
    await user.paste('JPY')
    await user.click(screen.getByLabelText('Highest exposure'))
    await user.paste('10.50')
    await user.click(screen.getByLabelText('Reason'))
    await user.paste('test')
    await user.click(screen.getByText('Review what will change'))
    await waitFor(() => expect(screen.getByText(/Do not enter minor units/)).toBeInTheDocument())
  })
})
