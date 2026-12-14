import { describe, expect, it } from 'vitest'
import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AppSidebar } from './AppSidebar'
import { renderWithRouter } from '../../test-helpers'

describe('AppSidebar (Wave 1 shell)', () => {
  it('groups nav into collapsible sections and has no Design System entry', async () => {
    renderWithRouter(<AppSidebar roles={['admin']} />)
    expect(screen.getByRole('link', { name: /overview/i })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /settlements/i })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /design system/i })).not.toBeInTheDocument()
    const oversight = screen.getByRole('button', { name: /oversight/i })
    expect(oversight).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('link', { name: /approvals/i })).toBeInTheDocument()
    await userEvent.click(oversight)
    expect(oversight).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('link', { name: /approvals/i })).not.toBeInTheDocument()
    await userEvent.click(oversight)
    expect(screen.getByRole('link', { name: /approvals/i })).toBeInTheDocument()
  })

  it('hides screens outside the session role', () => {
    renderWithRouter(<AppSidebar roles={['compliance']} />)
    expect(screen.getByRole('link', { name: /compliance/i })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /users & roles/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /treasury/i })).not.toBeInTheDocument()
  })
})
