import { describe, expect, it } from 'vitest'
import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AppSidebar } from './AppSidebar'
import { renderWithRouter } from '../../test-helpers'
import { beforeEach, vi } from 'vitest'

describe('AppSidebar (Wave A calm sidebar)', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(
          new Response(JSON.stringify({ data: { globalPause: { active: false } } }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        ),
      ),
    )
  })
  it('groups nav into collapsible sections and has no Design System entry', async () => {
    renderWithRouter(<AppSidebar roles={['admin']} />)
    expect(screen.getByRole('link', { name: /overview/i })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /^settlements$/i })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /design system/i })).not.toBeInTheDocument()
    const oversight = screen.getByRole('button', { name: /^identity$/i })
    expect(oversight).toHaveAttribute('aria-expanded', 'true')
    const nav = within(screen.getByRole('navigation', { name: 'Primary' }))
    expect(nav.getByRole('link', { name: /approvals/i })).toBeInTheDocument()
    await userEvent.click(oversight)
    expect(oversight).toHaveAttribute('aria-expanded', 'false')
    expect(nav.queryByRole('link', { name: /approvals/i })).not.toBeInTheDocument()
    await userEvent.click(oversight)
    expect(nav.getByRole('link', { name: /approvals/i })).toBeInTheDocument()
  })

  it('highlights only Reserves on the reserves route, not Treasury too', () => {
    renderWithRouter(<AppSidebar roles={['admin']} />, '/treasury/reserves')
    expect(screen.getByRole('link', { name: /^reserves$/i })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link', { name: /^treasury$/i })).not.toHaveAttribute('aria-current')
  })

  it('hides screens outside the session role', () => {
    renderWithRouter(<AppSidebar roles={['compliance']} />)
    expect(screen.getByRole('link', { name: /compliance/i })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /users & roles/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /treasury/i })).not.toBeInTheDocument()
  })
})
