import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ListBox, Select } from './Select'

/**
 * Shared Select wrapper (W4, Stage 1).
 *
 * Pins the dropdown popover to the solid floating surface: the popover must
 * carry `bg-overlay text-overlay-foreground` (HeroUI's solid overlay, white
 * in light mode / ~#1c1c1f in dark mode) — never the translucent scrim the
 * old `--overlay` redefinition produced. The token fix in `tokens.css`
 * already restores HeroUI's solid `--overlay`; this test pins the wrapper's
 * half of the contract.
 */
function Harness() {
  return (
    <Select aria-label="Pick one" defaultSelectedKey="a">
      <Select.Trigger>
        <Select.Value />
        <Select.Indicator />
      </Select.Trigger>
      <Select.Popover>
        <ListBox>
          <ListBox.Item id="a" textValue="Alpha">
            Alpha
          </ListBox.Item>
          <ListBox.Item id="b" textValue="Beta">
            Beta
          </ListBox.Item>
        </ListBox>
      </Select.Popover>
    </Select>
  )
}

describe('Select (shared wrapper)', () => {
  it('renders the selected value with the popover closed', () => {
    render(<Harness />)
    const trigger = screen.getByRole('button', { name: /Pick one/ })
    expect(trigger).toBeInTheDocument()
    // The value text also appears on the matching option once open, so
    // assert on the trigger itself, not the whole document.
    expect(trigger).toHaveTextContent('Alpha')
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
  })

  it('opens on a solid-surface popover and shows every option', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.click(screen.getByRole('button', { name: /Pick one/ }))
    const listbox = await screen.findByRole('listbox')
    expect(screen.getByRole('option', { name: 'Alpha' })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'Beta' })).toBeInTheDocument()
    const popover = document.querySelector('.bg-overlay')
    expect(popover, 'popover must carry the solid-surface class').not.toBeNull()
    expect(popover).toContainElement(listbox)
    expect(popover).toHaveClass('text-overlay-foreground')
  })

  it('selects an option and closes the popover', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.click(screen.getByRole('button', { name: /Pick one/ }))
    await user.click(await screen.findByRole('option', { name: 'Beta' }))
    expect(screen.getByRole('button', { name: /Pick one/ })).toHaveTextContent('Beta')
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
  })

  it('never flashes a raw UUID key while options are still loading', () => {
    const uuid = '11111111-1111-4111-8111-111111111111'
    render(
      <Select aria-label="Institution" selectedKey={uuid}>
        <Select.Trigger>
          <Select.Value />
          <Select.Indicator />
        </Select.Trigger>
        <Select.Popover>
          <ListBox>
            <ListBox.Item id="other" textValue="Other Bank">
              Other Bank
            </ListBox.Item>
          </ListBox>
        </Select.Popover>
      </Select>,
    )
    const trigger = screen.getByRole('button', { name: /Institution/ })
    expect(trigger).not.toHaveTextContent(uuid)
    expect(trigger).toHaveTextContent('Loading choice…')
  })
})
