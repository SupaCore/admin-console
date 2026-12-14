import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { SessionProvider, RoleGate } from '../../auth/session-context'
import { sessionUserWithRoles } from '../../test-helpers'
import { Drawer } from './Drawer'
import { LedgerSection, PlannedNote } from './LedgerSection'
import { Modal } from './Modal'

describe('ledger anatomy primitives (waves 3+)', () => {
  it('renders a ruled section with a serif heading, not a card', () => {
    render(
      <LedgerSection title="Balances" eyebrow="Treasury" description="As returned.">
        <p>Rows</p>
      </LedgerSection>,
    )
    expect(screen.getByRole('heading', { name: 'Balances' })).toBeInTheDocument()
    expect(screen.getByText('Treasury')).toBeInTheDocument()
    expect(screen.getByText('Rows')).toBeInTheDocument()
  })

  it('labels planned surfaces honestly and offers no working control', () => {
    render(
      <PlannedNote title="Inviting a new person">
        Invites are not available here yet.
      </PlannedNote>,
    )
    expect(screen.getByText(/Planned — not live/)).toBeInTheDocument()
    expect(screen.getByText('Inviting a new person')).toBeInTheDocument()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it('drawer closes on Escape and modal closes from its close control', async () => {
    const user = userEvent.setup()
    const closeDrawer = vi.fn()
    const closeModal = vi.fn()
    render(
      <>
        <Drawer open title="Asset detail" onClose={closeDrawer}>
          <p>Drawer body</p>
        </Drawer>
        <Modal open title="Request a correction" onClose={closeModal}>
          <p>Modal body</p>
        </Modal>
      </>,
    )
    expect(screen.getByText('Drawer body')).toBeInTheDocument()
    expect(screen.getByText('Modal body')).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(closeDrawer).toHaveBeenCalled()
    expect(closeModal).toHaveBeenCalled()
  })

  it('role gates hide actions the session cannot use (usability only)', () => {
    const { rerender } = render(
      <SessionProvider user={sessionUserWithRoles(['read-only'])}>
        <RoleGate action="mutate"><button type="button">File</button></RoleGate>
        <RoleGate action="operate"><button type="button">Acknowledge</button></RoleGate>
        <RoleGate action="decideApproval"><button type="button">Approve</button></RoleGate>
      </SessionProvider>,
    )
    expect(screen.queryByRole('button', { name: 'File' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Acknowledge' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument()

    rerender(
      <SessionProvider user={sessionUserWithRoles(['operator'])}>
        <RoleGate action="mutate"><button type="button">File</button></RoleGate>
        <RoleGate action="operate"><button type="button">Acknowledge</button></RoleGate>
        <RoleGate action="decideApproval"><button type="button">Approve</button></RoleGate>
      </SessionProvider>,
    )
    expect(screen.queryByRole('button', { name: 'File' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Acknowledge' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument()

    rerender(
      <SessionProvider user={sessionUserWithRoles(['compliance'])}>
        <RoleGate action="mutate"><button type="button">File</button></RoleGate>
        <RoleGate action="operate"><button type="button">Acknowledge</button></RoleGate>
        <RoleGate action="decideApproval"><button type="button">Approve</button></RoleGate>
      </SessionProvider>,
    )
    expect(screen.queryByRole('button', { name: 'File' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Approve' })).toBeInTheDocument()
  })
})
