import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import RefreshBar from './RefreshBar'

describe('RefreshBar', () => {
  it('shows Loading… instead of "Last updated: never" while first load runs', () => {
    render(<RefreshBar lastUpdated={null} loading onRefresh={() => {}} />)
    expect(screen.getByText(/Loading…/)).toBeInTheDocument()
    expect(screen.queryByText(/never/)).not.toBeInTheDocument()
  })

  it('keeps the timestamp after load', () => {
    render(
      <RefreshBar lastUpdated={new Date('2026-12-16T00:00:00Z')} loading={false} onRefresh={() => {}} />,
    )
    expect(screen.getByText(/Last updated:/)).toBeInTheDocument()
  })
})
