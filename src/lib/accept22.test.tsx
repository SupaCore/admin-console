import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { environmentLabel } from '../config/env'
import { activeNavItem, primaryNav } from '../config/navigation'
import { assetCodeLabel, canonicalLabel, environmentLabelText, railLabel } from './labels'
import { dedupeBy, dedupeExact, mergeCountsByLabel } from './dedupe'
import { statusLabel, StatusBadge } from '../components/ui/StatusBadge'
import { PaginationControls } from '../components/ui/PaginationControls'
import { CopyableRef, shortRef } from '../components/ui/CopyableRef'
import { DonutChart, sliceColour, SEGMENT_PALETTE } from '../components/charts/DonutChart'
import { plainStatus } from '../pages/wave3-helpers'
import { categoryLabel, plainFigureLabel, unavailableItems } from '../pages/wave5-plain'
import { integrationCategory, normaliseCounts } from '../api/a2a3'
import { AppSidebar } from '../components/layout/AppSidebar'

/**
 * Acceptance re-walk 22 Dec 2026 — frontend defect clusters.
 * Each block names the defect it guards.
 */

describe('defect 2 — environment label never defaults to Production on staging', () => {
  it('admin.supacore.xyz is Staging', () => {
    expect(environmentLabel('admin.supacore.xyz', '', 'https://api.supacore.xyz')).toBe('Staging')
  })
  it('staging hostnames and APIs are Staging', () => {
    expect(environmentLabel('staging.example.com', '', '')).toBe('Staging')
    expect(environmentLabel('console.example.com', '', 'https://api-staging.example.com')).toBe('Staging')
  })
  it('unknown hosts do not claim Production', () => {
    expect(environmentLabel('console.example.com', '', 'https://api.example.com')).toBe('Staging')
  })
  it('explicit build label wins, localhost is Local', () => {
    expect(environmentLabel('admin.supacore.xyz', 'Production', '')).toBe('Production')
    expect(environmentLabel('localhost', '', '')).toBe('Local')
  })
})

describe('defect 13 — exactly one active nav item', () => {
  it('ledger corrections lights only Ledger corrections', () => {
    expect(activeNavItem(primaryNav, '/ledger/corrections')?.label).toBe('Ledger corrections')
  })
  it('reconciliation runs lights only Runs', () => {
    expect(activeNavItem(primaryNav, '/reconciliation/runs')?.label).toBe('Reconciliation runs')
    expect(activeNavItem(primaryNav, '/reconciliation')?.label).toBe('Reconciliation')
  })
  it('reserves lights only Reserves, overview only Overview', () => {
    expect(activeNavItem(primaryNav, '/treasury/reserves')?.label).toBe('Reserves')
    expect(activeNavItem(primaryNav, '/')?.label).toBe('Overview')
  })
})

describe('defect 1 — sidebar quick actions and independent nav scroll', () => {
  it('only the create action carries a plus icon; nav scrolls itself', () => {
    const { container } = render(
      <MemoryRouter initialEntries={['/']}>
        <AppSidebar roles={['admin']} />
      </MemoryRouter>,
    )
    const nav = container.querySelector('nav[aria-label="Primary"]')
    expect(nav?.className).toContain('overflow-y-auto')
    const aside = container.querySelector('aside')
    expect(aside?.className).toContain('overflow-hidden')
    const create = screen.getByRole('link', { name: /Create institution/ })
    const approvals = screen.getAllByRole('link', { name: 'Approvals' }).at(-1)!
    expect(create.querySelector('svg')).not.toBeNull()
    expect(approvals.querySelector('svg')).toBeNull()
  })
})

describe('defects 3/14/16 — dedupe helpers', () => {
  it('dedupeBy keeps first per id and keeps id-less rows', () => {
    const rows = [{ id: 'a' }, { id: 'a' }, { id: 'b' }, { id: '' }, { id: '' }]
    expect(dedupeBy(rows, (r) => r.id)).toHaveLength(4)
  })
  it('dedupeExact drops exact corridor duplicates only', () => {
    const rows = [
      { corridor: 'NG-US', currency: 'USD', amountMinor: 5 },
      { corridor: 'NG-US', currency: 'USD', amountMinor: 5 },
      { corridor: 'NG-US', currency: 'USD', amountMinor: 7 },
    ]
    expect(dedupeExact(rows, (r) => [r.corridor, r.currency, r.amountMinor])).toHaveLength(2)
  })
  it('mergeCountsByLabel merges synonyms under one label', () => {
    const merged = mergeCountsByLabel({ matched: 3, completed: 2, variance: 1 }, (k) =>
      k === 'variance' ? 'Runs with differences' : 'Matched',
    )
    expect(merged).toEqual([
      { key: 'matched', label: 'Matched', value: 5 },
      { key: 'variance', label: 'Runs with differences', value: 1 },
    ])
  })
})

describe('defect 6 — badge never breaks mid-word', () => {
  it('badge is nowrap', () => {
    render(<StatusBadge status="PENDING_KYB" />)
    const badge = screen.getByText('Pending KYB')
    expect(badge.className).toContain('whitespace-nowrap')
  })
})

describe('defect 7 — short refs, full ID only on copy', () => {
  const uuid = '3ebc7f73-1234-4abc-9def-0123456789ab'
  it('shortRef truncates a UUID', () => {
    expect(shortRef(uuid)).toBe('3ebc7f73…')
  })
  it('CopyableRef shows the short ref, not the full UUID', () => {
    render(<CopyableRef id={uuid} label="incident reference" />)
    expect(screen.getByText('3ebc7f73…')).toBeInTheDocument()
    expect(screen.queryByText(uuid)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Copy full incident reference' })).toBeInTheDocument()
  })
})

describe('defect 8 — distinct chart segment colours, legend matches', () => {
  it('palette entries are distinct concrete colours', () => {
    expect(new Set(SEGMENT_PALETTE).size).toBe(SEGMENT_PALETTE.length)
    for (const colour of SEGMENT_PALETTE) expect(colour).toMatch(/^#[0-9a-f]{6}$/i)
  })
  it('adjacent slices get different colours and legend dots match', () => {
    const slices = [
      { label: 'Alpha', value: 3, valueText: '3' },
      { label: 'Beta', value: 2, valueText: '2' },
      { label: 'Gamma', value: 1, valueText: '1' },
    ]
    expect(sliceColour(slices[0], 0)).not.toBe(sliceColour(slices[1], 1))
    render(
      <MemoryRouter>
        <DonutChart slices={slices} centreLabel="total" />
      </MemoryRouter>,
    )
    const dots = screen.getAllByTestId('donut-legend-dot')
    expect(dots).toHaveLength(3)
    const colours = dots.map((d) => (d as HTMLElement).style.background)
    expect(new Set(colours).size).toBe(3)
  })
})

describe('defect 9 — keys banner structured items', () => {
  it('splits a run-on string into one item per source', () => {
    expect(
      unavailableItems(['mtls: no source configured; mle: no source, oauth: no source']),
    ).toEqual([
      'mTLS certificates: no source configured',
      'MLE keys: no source',
      'OAuth credentials: no source',
    ])
  })
  it('consumes structured objects', () => {
    expect(unavailableItems([{ source: 'mtls', detail: 'not configured' }])).toEqual([
      'mTLS certificates: not configured',
    ])
  })
})

describe('defects 10/12 — one not-live label, canonical casing', () => {
  it('planned and not-activated share one label everywhere', () => {
    expect(statusLabel('planned')).toBe('Planned — not live')
    expect(statusLabel('NOT_ACTIVATED')).toBe('Planned — not live')
    expect(plainStatus('not-activated')).toBe('Planned — not live')
    expect(plainStatus('planned')).toBe('Planned — not live')
  })
  it('rail, asset, environment and unknown casing', () => {
    expect(railLabel('xrp')).toBe('XRP')
    expect(railLabel('xrpl')).toBe('XRPL')
    expect(railLabel('stellar')).toBe('Stellar')
    expect(assetCodeLabel('testusd')).toBe('TESTUSD')
    expect(canonicalLabel('TESTUSD')).toBe('TESTUSD')
    expect(environmentLabelText('sandbox')).toBe('Sandbox')
    expect(environmentLabelText('unknown')).toBe('Environment not reported')
    expect(statusLabel('unknown')).toBe('Not reported')
    expect(statusLabel('sandbox')).toBe('Sandbox')
  })
  it('report figure keys are plain labels', () => {
    expect(plainFigureLabel('totalVolumeMinor')).toBe('Total settled volume (minor units)')
    expect(plainFigureLabel('daysWithActivity')).toBe('Days with activity')
    expect(plainFigureLabel('someRawKey')).toBe('Some raw key')
  })
})

describe('defect 11 — network categories from real fields', () => {
  it('category under alternate field names is consumed', () => {
    expect(integrationCategory({ categoryName: 'banking' })).toBe('banking')
    expect(integrationCategory({ integrationCategory: 'stablecoins' })).toBe('stablecoins')
    expect(categoryLabel('stablecoins')).toBe('Stablecoins')
  })
  it('counts as rows normalise to a map', () => {
    expect(
      normaliseCounts([
        { category: 'banking', count: 2 },
        { category: 'banking', count: 1 },
        { category: 'fx', total: 4 },
      ]),
    ).toEqual({ banking: 3, fx: 4 })
  })
})

describe('defect 15 — pagination text spacing and counts', () => {
  it('renders "Page 1 of 1" with spaces', () => {
    render(
      <PaginationControls
        page={{ page: 1, pageSize: 25, totalItems: 3, totalPages: 1 }}
        onPageChange={vi.fn()}
        onPageSizeChange={vi.fn()}
      />,
    )
    expect(screen.getByText(/Page 1 of 1 — showing 1–3 of 3 items/)).toBeInTheDocument()
  })
  it('clamps a stale page number to the last page', () => {
    render(
      <PaginationControls
        page={{ page: 9, pageSize: 25, totalItems: 30, totalPages: 2 }}
        onPageChange={vi.fn()}
        onPageSizeChange={vi.fn()}
      />,
    )
    expect(screen.getByText(/Page 2 of 2/)).toBeInTheDocument()
  })
})
