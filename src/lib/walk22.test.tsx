import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { StatusBadge, statusLabel, statusVariantFor } from '../components/ui/StatusBadge'
import { BreakdownDonut } from '../pages/waveC'
import { scopeLabel } from './summaryCounts'

describe('Praise walk 22 Dec fixes', () => {
  it('status colours are semantic, never grey neutral for known states', () => {
    expect(statusVariantFor('REGISTERED')).toBe('success')
    expect(statusVariantFor('cancelled')).toBe('accent')
    expect(statusVariantFor('inactive')).toBe('info')
    expect(statusVariantFor('posted')).toBe('success')
    expect(statusLabel('KYB_APPROVED')).toBe('KYB approved')
    render(<StatusBadge status="REGISTERED" />)
    expect(screen.getByText('Registered')).toBeInTheDocument()
  })

  it('currency/type donut slices get distinct palette colours, not one grey', () => {
    const rows = [
      { c: 'NGN' }, { c: 'USD' }, { c: 'EUR' }, { c: 'NGN' },
    ]
    render(
      <MemoryRouter>
        <BreakdownDonut title="By currency" rows={rows} labelOf={(r) => r.c} />
      </MemoryRouter>,
    )
    const dots = screen.getAllByTestId('donut-legend-dot')
    const colours = dots.map((d) => (d as HTMLElement).style.background)
    expect(new Set(colours).size).toBe(colours.length)
    expect(colours.join(' ')).not.toMatch(/113, 113, 122|#71717a/)
  })
  it('scope.label renders verbatim', () => {
    expect(scopeLabel({ scope: { label: 'All institutions' } })).toBe('All institutions')
    expect(scopeLabel({ scope: 'All institutions' })).toBe('All institutions')
    expect(scopeLabel({})).toBeUndefined()
  })
})
