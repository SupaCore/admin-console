import { describe, expect, it } from 'vitest'
import { screen } from '@testing-library/react'
import { VolumeBarChart } from './VolumeBarChart'
import { renderWithRouter } from '../../test-helpers'

describe('VolumeBarChart (Admin seal slice B)', () => {
  it('renders a real bar and axes for a single day with volume', () => {
    renderWithRouter(
      <VolumeBarChart data={[{ label: '2026-12-26', value: 7000, valueText: '7,000' }]} />,
    )
    expect(screen.getByTestId('volume-chart')).toBeInTheDocument()
    const bars = screen.getAllByTestId('volume-bar')
    expect(bars).toHaveLength(1)
    expect(bars[0].style.height).toBe('100%')
    expect(screen.getByText('26 Dec')).toBeInTheDocument()
    expect(screen.getByText('0')).toBeInTheDocument()
  })

  it('scales bars to the max day and keeps zero days at zero height', () => {
    renderWithRouter(
      <VolumeBarChart
        data={[
          { label: '2026-12-24', value: 0, valueText: '0' },
          { label: '2026-12-25', value: 2000, valueText: '2,000' },
          { label: '2026-12-26', value: 4000, valueText: '4,000' },
        ]}
      />,
    )
    const bars = screen.getAllByTestId('volume-bar')
    expect(bars.map((bar) => bar.style.height)).toEqual(['0%', '50%', '100%'])
  })

  it('all-zero or empty series is a compact honest empty state', () => {
    renderWithRouter(
      <VolumeBarChart data={[{ label: '2026-12-26', value: 0, valueText: '0' }]} emptyText="No volume yet." />,
    )
    expect(screen.getByTestId('volume-chart-empty')).toBeInTheDocument()
    expect(screen.queryByTestId('volume-chart')).not.toBeInTheDocument()
    expect(screen.getByText('No volume yet.')).toBeInTheDocument()
  })
})
