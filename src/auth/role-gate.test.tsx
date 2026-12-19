import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { SessionProvider, RoleGate } from './session-context'
import { sessionUserWithRoles } from '../test-helpers'

describe('RoleGate explanation (leftover audit)', () => {
  it('admin sees the Create corridor button, no notice', () => {
    render(
      <SessionProvider user={sessionUserWithRoles(['admin'])}>
        <RoleGate action="mutate" label="Create corridor">
          <button type="button">Create corridor</button>
        </RoleGate>
      </SessionProvider>,
    )
    expect(screen.getByRole('button', { name: 'Create corridor' })).toBeInTheDocument()
    expect(screen.queryByRole('note')).not.toBeInTheDocument()
  })

  it('non-admin sees why the button is hidden, naming held and needed roles', () => {
    render(
      <SessionProvider user={sessionUserWithRoles(['operator'])}>
        <RoleGate action="mutate" label="Create corridor">
          <button type="button">Create corridor</button>
        </RoleGate>
      </SessionProvider>,
    )
    expect(screen.queryByRole('button', { name: 'Create corridor' })).not.toBeInTheDocument()
    expect(screen.getByRole('note')).toHaveTextContent(
      'Create corridor needs the admin role. Your signed-in role is operator, so that button is hidden.',
    )
  })

  it('unlabelled gates stay silent (per-row controls)', () => {
    render(
      <SessionProvider user={sessionUserWithRoles(['read-only'])}>
        <RoleGate action="mutate">
          <button type="button">File</button>
        </RoleGate>
      </SessionProvider>,
    )
    expect(screen.queryByRole('button', { name: 'File' })).not.toBeInTheDocument()
    expect(screen.queryByRole('note')).not.toBeInTheDocument()
  })
})
