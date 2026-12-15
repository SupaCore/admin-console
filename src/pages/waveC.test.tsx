import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { BreakdownDonut, CopyLinkButton, countsBy, csvText } from './waveC'
import { sessionInstitutionDefault } from './wave5-plain'
import { renderWithRouter } from '../test-helpers'

describe('waveC csvText', () => {
  it('quotes commas/quotes/newlines and guards formula injection', () => {
    const csv = csvText(['name', 'note'], [['a,b', '=cmd'], ['say "hi"', 'line1\nline2'], [null, 42]])
    expect(csv).toContain('"a,b",\'=cmd')
    expect(csv).toContain('"say ""hi""","line1\nline2"')
    expect(csv).toContain(',42')
  })
})

describe('waveC countsBy + BreakdownDonut', () => {
  it('counts visible rows only, sorted desc', () => {
    expect(countsBy([{ s: 'open' }, { s: 'open' }, { s: null }], (r) => r.s)).toEqual([
      ['open', 2],
      ['unknown', 1],
    ])
  })
  it('renders a real chart legend from rows and reacts to a new row set', () => {
    const { rerender } = renderWithRouter(
      <BreakdownDonut title="By status" rows={[{ s: 'active' }, { s: 'active' }, { s: 'failed' }]} labelOf={(r) => r.s} />,
    )
    expect(screen.getByText('By status')).toBeInTheDocument()
    expect(screen.getAllByText('3').length).toBeGreaterThan(0)
    rerender(
      <BreakdownDonut title="By status" rows={[{ s: 'failed' }]} labelOf={(r) => r.s} />,
    )
    expect(screen.getAllByText('1').length).toBeGreaterThan(0)
  })
})

describe('waveC CopyLinkButton', () => {
  it('copies the current URL when no share sheet exists', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.assign(navigator, { clipboard: { writeText }, share: undefined })
    render(<CopyLinkButton />)
    await userEvent.click(screen.getByText('Copy link'))
    expect(writeText).toHaveBeenCalledWith(window.location.href)
    expect(await screen.findByText('Link copied')).toBeInTheDocument()
  })
})

describe('sessionInstitutionDefault — session wins over first directory row', () => {
  it('picks the session institution even when a TEST row is first', () => {
    expect(sessionInstitutionDefault([{ id: 'test-id' }, { id: 'harness-id' }], 'harness-id')).toBe('harness-id')
  })
  it('never falls back to another institution when the session is absent from the directory', () => {
    expect(sessionInstitutionDefault([{ id: 'inst_a' }], 'missing')).toBe('')
    expect(sessionInstitutionDefault([{ id: 'inst_a' }], '')).toBe('')
    expect(sessionInstitutionDefault([{ id: 'inst_a' }], null)).toBe('')
  })
})
