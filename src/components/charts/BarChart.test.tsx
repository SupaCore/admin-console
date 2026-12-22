import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { BarChart, type ChartBar } from './BarChart'
import { integerRatioPercent } from '../../lib/ratios'
import { renderWithRouter } from '../../test-helpers'

const BARS: ChartBar[] = [
  { label: 'pending', value: 3, valueText: '3', href: '/settlements?status=pending', tone: 'warning' },
  { label: 'confirmed', value: 5, valueText: '5', href: '/settlements?status=confirmed', tone: 'success' },
  { label: 'failed', value: 1, valueText: '1', href: '/settlements?status=failed', tone: 'danger' },
  { label: 'reversed', value: 0, valueText: '0', href: '/settlements?status=reversed', tone: 'warning' },
]

function barWidths(container: HTMLElement): string[] {
  return [...container.querySelectorAll('[data-testid="bar-chart-fill"]')].map(
    (bar) => (bar as HTMLElement).style.width,
  )
}

describe('integerRatioPercent — exact integer ratios, no floats', () => {
  it('returns 100 for the max, 50 for half, and floors thirds', () => {
    expect(integerRatioPercent(10, 10)).toBe(100)
    expect(integerRatioPercent(5, 10)).toBe(50)
    expect(integerRatioPercent(1, 3)).toBe(33)
    expect(integerRatioPercent(2, 3)).toBe(66)
  })

  it('returns 0 for zero, negative, or a non-positive max — never NaN', () => {
    expect(integerRatioPercent(0, 5)).toBe(0)
    expect(integerRatioPercent(5, 0)).toBe(0)
    expect(integerRatioPercent(0, 0)).toBe(0)
    expect(integerRatioPercent(-1, 5)).toBe(0)
    expect(integerRatioPercent(5, -1)).toBe(0)
  })

  it('stays exact for large minor-unit amounts', () => {
    expect(integerRatioPercent(125000, 125000)).toBe(100)
    expect(integerRatioPercent(125000, 375000)).toBe(33)
    expect(integerRatioPercent(50000, 125000)).toBe(40)
  })
})

describe('BarChart — hand-rolled bars, labels wrap in full', () => {
  it('renders every bar with a text label and an exact text value', () => {
    renderWithRouter(<BarChart title="Settlements by status chart" bars={BARS} />)
    for (const bar of BARS) {
      expect(screen.getByText(bar.label)).toBeInTheDocument()
      expect(screen.getByText(bar.valueText)).toBeInTheDocument()
    }
  })

  it('scales bar widths from integer ratios only', () => {
    const { container } = renderWithRouter(<BarChart title="Settlements by status chart" bars={BARS} />)
    expect(barWidths(container)).toEqual(['60%', '100%', '20%', '0%'])
  })

  it('long labels render in full, never truncated', () => {
    renderWithRouter(
      <BarChart title="Categories" bars={[{ label: 'Category not recorded — a very long corridor label', value: 1, valueText: '1' }]} />,
    )
    expect(screen.getByText('Category not recorded — a very long corridor label')).toBeInTheDocument()
  })

  it('links every bar to its filtered list', () => {
    const { container } = renderWithRouter(<BarChart title="Settlements by status chart" bars={BARS} />)
    for (const bar of BARS) {
      const link = container.querySelector(`a[href="${bar.href}"]`)
      expect(link).not.toBeNull()
    }
  })

  it('renders bars without links when no href is given', () => {
    const { container } = renderWithRouter(
      <BarChart title="No links" bars={[{ label: 'a', value: 2, valueText: '2' }]} />,
    )
    expect(container.querySelector('a')).toBeNull()
    expect(barWidths(container)).toEqual(['100%'])
  })

  it('renders the empty text — never fake bars — when there are no bars', () => {
    render(<BarChart title="Empty" bars={[]} emptyText="No settlement value reported by rail." />)
    expect(screen.getByText('No settlement value reported by rail.')).toBeInTheDocument()
    expect(screen.queryByRole('presentation')).not.toBeInTheDocument()
  })

  it('zero-max edge: all-zero values render labels and "0" values with zero-width bars', () => {
    const { container } = renderWithRouter(
      <BarChart
        title="All zero"
        bars={[
          { label: 'reversed', value: 0, valueText: '0' },
          { label: 'cancelled', value: 0, valueText: '0' },
        ]}
      />,
    )
    expect(barWidths(container)).toEqual(['0%', '0%'])
    expect(screen.getAllByText('0')).toHaveLength(2)
  })

  it('the list carries the chart title as its accessible label', () => {
    renderWithRouter(<BarChart title="Settlements by status" bars={BARS} />)
    expect(screen.getByRole('list', { name: 'Settlements by status' })).toBeInTheDocument()
  })
})
