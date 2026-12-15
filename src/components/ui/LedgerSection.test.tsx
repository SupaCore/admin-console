import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { SessionProvider, RoleGate } from '../../auth/session-context'
import { sessionUserWithRoles } from '../../test-helpers'
import { Drawer } from './Drawer'
import { LedgerSection } from './LedgerSection'
import { Modal } from './Modal'

describe('panel anatomy primitives (Wave A)', () => {
  it('renders a panel section with title only — no descriptive subtitle', () => {
    render(
      <LedgerSection title="Balances" eyebrow="Treasury" description="As returned.">
        <p>Rows</p>
      </LedgerSection>,
    )
    expect(screen.getByRole('heading', { name: 'Balances' })).toBeInTheDocument()
    expect(screen.queryByText('Treasury')).not.toBeInTheDocument()
    expect(screen.queryByText('As returned.')).not.toBeInTheDocument()
    expect(screen.getByText('Rows')).toBeInTheDocument()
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
