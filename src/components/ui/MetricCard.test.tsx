import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MetricCard } from './MetricCard'

describe('MetricCard', () => {
  it('wraps the label and hint instead of truncating them', () => {
    render(<MetricCard label="Live routes" value={3} hint="Need attention" />)
    // Full text, and no truncate class that would clip it to
    // "Live rou…" / "Need att…" in a narrow stat-card column.
    const label = screen.getByText('Live routes')
    const hint = screen.getByText('Need attention')
    expect(label.className).not.toContain('truncate')
    expect(hint.className).not.toContain('truncate')
    expect(label.className).toContain('leading-snug')
    expect(hint.className).toContain('leading-snug')
  })
})
