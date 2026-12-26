import { describe, expect, it } from 'vitest'
import { screen } from '@testing-library/react'
import { AreaChart } from './AreaChart'
import { ChartCard } from './ChartCard'
import { renderWithRouter } from '../../test-helpers'

describe('AreaChart sizing (founder walk 16 Dec 2026)', () => {
  it('fills its card at a proper fixed minimum height, never floating', () => {
    renderWithRouter(
      <ChartCard title="Settlement volume by day">
        <AreaChart
          valueLabel="Volume"
          data={[
            { label: '2026-12-15', value: 3, valueText: '3' },
            { label: '2026-12-16', value: 5, valueText: '5' },
          ]}
        />
      </ChartCard>,
    )
    const chart = screen.getByTestId('area-chart')
    // Fixed floor + flex growth: fills the stretched card instead of
    // sitting at a small fixed height with dead space around it.
    expect(chart.className).toContain('h-64')
    expect(chart.className).toContain('min-h-64')
    expect(chart.className).toContain('flex-1')
    expect(chart.className).toContain('w-full')
    // Card aligns to content height (seal 25 Dec): no stretched
    // blank space beside a taller neighbour.
    const card = screen.getByText('Settlement volume by day').closest('section')
    expect(card?.className).toContain('self-start')
    expect(card?.className).not.toContain('h-full')
    expect(card?.className).toContain('flex-col')
  })

  it('empty series is a compact empty state, not chart-height blank', () => {
    renderWithRouter(<AreaChart data={[]} emptyText="No daily volume points returned." />)
    const empty = screen.getByTestId('area-chart-empty')
    expect(empty.className).not.toContain('h-64')
    expect(empty.className).not.toContain('min-h-64')
    expect(screen.getByText('No daily volume points returned.')).toBeInTheDocument()
  })
})

describe('AreaChart all-zero series (re-walk 26 Dec 2026)', () => {
  it('is a compact empty state, not a flat blank chart', () => {
    renderWithRouter(
      <AreaChart data={[{ label: '2026-12-15', value: 0, valueText: '0' }]} emptyText="No volume reported yet." />,
    )
    expect(screen.getByTestId('area-chart-empty')).toBeInTheDocument()
    expect(screen.queryByTestId('area-chart')).not.toBeInTheDocument()
  })
})
