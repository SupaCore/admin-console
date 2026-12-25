import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { canonicalLabel, plainLabel } from './labels'
import { ListBox, Select } from '../components/ui/Select'
import { StatusBadge, statusLabel } from '../components/ui/StatusBadge'
import { NamePicker } from '../components/forms/NamePicker'
import { SelectField } from '../components/forms/fields'
import { MetricCard, MetricsRow } from '../components/ui/MetricCard'
import { AppSidebar } from '../components/layout/AppSidebar'

/**
 * Seal 25 Dec 2026 — shared layer only: chosen names always win,
 * plain labels humanise raw tokens, cards align start, narrow
 * widths stack/cap in code (not a true-device pass).
 */
describe('plainLabel / canonicalLabel', () => {
  it('humanises snake_case, lowercase and shouting statuses', () => {
    expect(plainLabel('pending_review')).toBe('Pending Review')
    expect(plainLabel('timing-difference')).toBe('Timing Difference')
    expect(plainLabel('ACTIVE')).toBe('Active')
    expect(plainLabel('open')).toBe('Open')
    expect(plainLabel('waiting for a decision')).toBe('Waiting for a decision')
    expect(canonicalLabel('ACTIVE')).toBe('Active')
    expect(canonicalLabel('CLOSED')).toBe('Closed')
    expect(statusLabel('read_only')).toBe('Read Only')
  })
  it('preserves proper names, codes and chosen phrases', () => {
    expect(plainLabel('Beta Bank')).toBe('Beta Bank')
    expect(plainLabel('25 per page')).toBe('25 per page')
    expect(plainLabel('NG-US')).toBe('NG-US')
    expect(plainLabel('TESTUSD')).toBe('TESTUSD')
    expect(plainLabel('usd')).toBe('USD')
    expect(canonicalLabel('TESTUSD')).toBe('TESTUSD')
    expect(canonicalLabel('NG')).toBe('NG')
  })
  it('StatusBadge humanises a lowercase phrase child', () => {
    render(<StatusBadge status="waiting">waiting for a decision</StatusBadge>)
    expect(screen.getByText('Waiting for a decision')).toBeInTheDocument()
  })
})

describe('Select chosen name wins over placeholder text', () => {
  const harness = (valueChildren: unknown) => (
    <Select aria-label="Institution" selectedKey="inst-1">
      <Select.Trigger>
        <Select.Value>{valueChildren as never}</Select.Value>
        <Select.Indicator />
      </Select.Trigger>
      <Select.Popover>
        <ListBox>
          <ListBox.Item id="inst-1" textValue="Beta Bank">Beta Bank</ListBox.Item>
        </ListBox>
      </Select.Popover>
    </Select>
  )
  it.each(['Loading choice…', 'Selected name unavailable', 'Selected (ref inst-1…)'])(
    'static %s never shadows the known name',
    (placeholder) => {
      render(harness(placeholder))
      const trigger = screen.getByRole('button', { name: /Institution/ })
      expect(trigger).toHaveTextContent('Beta Bank')
      expect(trigger).not.toHaveTextContent(placeholder)
    },
  )
  it('render-prop placeholder never shadows the known name', () => {
    render(harness(() => 'Loading choice…'))
    expect(screen.getByRole('button', { name: /Institution/ })).toHaveTextContent('Beta Bank')
  })
})

describe('NamePicker / SelectField chosen names', () => {
  it('NamePicker keeps the chosen name when options briefly empty', () => {
    const options = [{ id: 'inst-1', label: 'Beta Bank' }]
    const { rerender } = render(
      <NamePicker label="Institution" options={options} value="inst-1" onChange={vi.fn()} />,
    )
    expect(screen.getByLabelText('Institution')).toHaveValue('Beta Bank')
    rerender(<NamePicker label="Institution" options={[]} value="inst-1" onChange={vi.fn()} />)
    expect(screen.getByLabelText('Institution')).toHaveValue('Beta Bank')
  })
  it('SelectField shows the chosen value, not the first option, while options load', () => {
    render(
      <SelectField
        label="Status"
        value="pending_review"
        onChange={vi.fn()}
        options={[{ value: 'active', label: 'Active' }]}
      />,
    )
    const select = screen.getByLabelText('Status') as HTMLSelectElement
    expect(select.value).toBe('pending_review')
    expect(select.selectedOptions[0]?.textContent).toBe('Pending Review')
  })
})

describe('cards, sidebar drawer and table CSS (code-level responsive)', () => {
  it('metric cards align start and stack on narrow widths', () => {
    render(
      <MetricsRow>
        <MetricCard label="Open" value={3} />
      </MetricsRow>,
    )
    const card = screen.getByText('Open').closest('div')
    expect(card?.className).toContain('self-start')
    expect(card?.className).not.toContain('h-full')
    expect(card?.parentElement?.className).toContain('items-start')
    expect(card?.parentElement?.className).toContain('grid-cols-1')
  })
  it('sidebar drawer caps at 85vw', () => {
    render(
      <MemoryRouter>
        <AppSidebar roles={['admin']} />
      </MemoryRouter>,
    )
    expect(document.querySelector('aside')?.className).toContain('max-w-[85vw]')
  })
  it('shared CSS: word-boundary wrap, sticky action column, narrow padding', () => {
    const css = readFileSync('src/styles/index.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
    expect(css).not.toContain('overflow-wrap: anywhere')
    expect(css).toContain('word-break: normal')
    expect(css).toContain('td:last-child:has(button, a)')
    expect(css).toContain('position: sticky')
    expect(css).toContain('@media (max-width: 640px)')
  })
})
