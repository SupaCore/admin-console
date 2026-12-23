import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { settledVolumeToday } from './todayVolume'
import { normaliseAnalyticsExecutive } from '../api/admin'
import { normaliseAttestation } from '../api/a2a3'
import { verifierDisplayLabel } from '../pages/Reserves'
import { DonutChart } from '../components/charts/DonutChart'
import { AreaChart } from '../components/charts/AreaChart'

describe('wave2 — settled volume today', () => {
  // 00:30 Lagos on 23 Dec = 23:30 UTC on 22 Dec.
  const now = new Date('2026-12-22T23:30:00Z')

  it('daily series point for today wins over a zero dailyVolume', () => {
    expect(
      settledVolumeToday(
        { dailyVolume: 0, daily: [{ date: '2026-12-23', volume: 7000 }] },
        now,
      ),
    ).toBe(7000)
  })

  it('falls back to the UTC bucket, then to dailyVolume, then unavailable', () => {
    expect(
      settledVolumeToday(
        { dailyVolume: 0, daily: [{ date: '2026-12-22', volume: 5000 }] },
        now,
      ),
    ).toBe(5000)
    expect(settledVolumeToday({ dailyVolume: 1234, daily: [] }, now)).toBe(1234)
    expect(settledVolumeToday({}, now)).toBeUndefined()
    expect(settledVolumeToday(undefined, now)).toBeUndefined()
  })

  it('numeric-string analytics figures are not dropped', () => {
    const executive = normaliseAnalyticsExecutive({
      dailyVolume: '7000',
      settlementSuccessRate: '99.5',
    } as never)
    expect(executive?.dailyVolume).toBe(7000)
    expect(executive?.settlementSuccessRate).toBe(99.5)
  })
})

describe('wave2 — verifier name, not ID', () => {
  const uuid = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
  const noName = () => 'Institution not reported (ref aaaaaaaa…)'

  it('backend name hint wins; issuer name next; short ref only as last resort', () => {
    expect(verifierDisplayLabel(uuid, noName, 'Custodian Co')).toBe('Custodian Co')
    expect(
      verifierDisplayLabel(uuid, noName, undefined, { id: uuid, name: 'Issuer Ltd' }),
    ).toBe('Issuer Ltd')
    expect(verifierDisplayLabel(uuid, noName)).toBe(
      'Verifier not reported (ref aaaaaaaa…)',
    )
    expect(verifierDisplayLabel(uuid, () => 'TEST Institution A')).toBe('TEST Institution A')
  })

  it('attestation normaliser keeps verifier name aliases', () => {
    expect(
      normaliseAttestation({ id: 'a1', attestedBy: uuid, attestedByName: 'Custodian Co' })
        .verifierName,
    ).toBe('Custodian Co')
    expect(
      normaliseAttestation({ id: 'a2', verifierInstitutionId: uuid }).verifier,
    ).toBe(uuid)
  })
})

describe('wave2 — chart layout', () => {
  it('donut legend is a full-width stacked list (no overlap with the ring)', () => {
    render(
      <MemoryRouter>
        <DonutChart
          centreLabel="settlements"
          slices={[
            { label: 'Completed', value: 2181, valueText: '2181', tone: 'success', href: '/settlements?status=confirmed' },
            { label: 'Pending', value: 3, valueText: '3', tone: 'warning' },
          ]}
        />
      </MemoryRouter>,
    )
    const legend = screen.getByTestId('donut-legend')
    expect(legend.className).toContain('w-full')
    expect(screen.getByText('2181')).toBeInTheDocument()
    expect(screen.getByText('Completed')).toBeInTheDocument()
  })

  it('compact area chart is shorter than the default', () => {
    const data = [{ label: '2026-12-23', value: 1, valueText: '1' }]
    const { rerender } = render(<AreaChart data={data} />)
    expect(screen.getByTestId('area-chart').className).toContain('h-64')
    rerender(<AreaChart compact data={data} />)
    expect(screen.getByTestId('area-chart').className).toContain('h-40')
  })
})
