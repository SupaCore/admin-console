import type { ComponentType } from 'react'
import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import {
  DataStateView,
  ForbiddenState,
  ServiceUnavailableState,
} from './ApiState'
import { stateForError } from './dataState'
import {
  AlertsUnavailable,
  AuditUnavailable,
  BackendNotReady,
  ComplianceUnavailable,
  ConfigUnavailable,
  CorridorsUnavailable,
  EventsUnavailable,
  HealthUnavailable,
  InstitutionsUnavailable,
  JournalDetailUnavailable,
  LedgerCorrectionsUnavailable,
  LedgerUnavailable,
  NetworkUnavailable,
  PolicyUnavailable,
  PricingUnavailable,
  RailsUnavailable,
  RailDetailUnavailable,
  ReconciliationRunsUnavailable,
  ReconciliationUnavailable,
  ReportsUnavailable,
  ReservesUnavailable,
  SecurityKeysUnavailable,
  SettlementDetailUnavailable,
  SettlementsUnavailable,
  TreasuryUnavailable,
  UsersUnavailable,
} from '../../pages/BackendNotReady'
import { ApiError } from '../../api'

describe('stateForError', () => {
  it('maps 403 to the forbidden state with the plain backend message', () => {
    const state = stateForError(
      new ApiError({ kind: 'forbidden', status: 403, code: 'insufficient role', message: 'Admin Console requires the admin role' }),
    )
    expect(state.status).toBe('forbidden')
  })

  it('maps config errors to not-configured and network errors to unavailable', () => {
    expect(stateForError(new ApiError({ kind: 'config', message: 'VITE_API_URL is not set' })).status).toBe(
      'not-configured',
    )
    expect(stateForError(new ApiError({ kind: 'network', message: 'down' })).status).toBe('unavailable')
    expect(
      stateForError(new ApiError({ kind: 'service-unavailable', status: 503, message: 'down' })).status,
    ).toBe('unavailable')
    expect(stateForError(new ApiError({ kind: 'not-found', status: 404, message: 'nf' })).status).toBe(
      'not-found',
    )
  })
})

describe('ApiState components', () => {
  it('renders the forbidden state with a plain message and no data', () => {
    render(<DataStateView state={{ status: 'forbidden' }} />)
    expect(screen.getByText('Access denied')).toBeInTheDocument()
    expect(screen.getByText(/Admin Console requires the admin role/)).toBeInTheDocument()
  })

  it('renders the service-unavailable state without inventing a number', () => {
    render(
      <ServiceUnavailableState detail="The Admin API could not be reached. The data is unknown — it is not zero." />,
    )
    expect(screen.getByText('Service unavailable')).toBeInTheDocument()
    expect(screen.getByText(/it is not zero/)).toBeInTheDocument()
  })

  it('renders the forbidden component directly', () => {
    render(<ForbiddenState />)
    expect(screen.getByText('Access denied')).toBeInTheDocument()
  })


  it('renders the settlements stub as an honest empty state, no roadmap copy', () => {
    render(<BackendNotReady section="settlements" />)
    expect(screen.getByText('Settlements')).toBeInTheDocument()
    expect(screen.getByText('No data available')).toBeInTheDocument()
    expect(screen.queryByText(/Planned|backend not ready|E04/)).not.toBeInTheDocument()
  })

  it('renders every stub page as title + honest empty state', () => {
    // Every wrapper export must render its title and the empty state —
    // no blank page, no fake figure, no roadmap copy.
    const wrappers: Array<[string, ComponentType]> = [
      ['Settlements', SettlementsUnavailable],
      ['Settlement detail', SettlementDetailUnavailable],
      ['Ledger — accounts & balances', LedgerUnavailable],
      ['Journal detail', JournalDetailUnavailable],
      ['Ledger — corrections & reversals', LedgerCorrectionsUnavailable],
      ['Rails & corridors', RailsUnavailable],
      ['Rail / corridor controls', RailDetailUnavailable],
      ['Reconciliation — breaks', ReconciliationUnavailable],
      ['Reconciliation — runs & rail reports', ReconciliationRunsUnavailable],
      ['Treasury & liquidity', TreasuryUnavailable],
      ['Reserves & attestations', ReservesUnavailable],
      ['FX, fees & routing', PricingUnavailable],
      ['Policy & limits', PolicyUnavailable],
      ['Compliance oversight', ComplianceUnavailable],
      ['Institutions & onboarding', InstitutionsUnavailable],
      ['Users & RBAC', UsersUnavailable],
      ['Audit trail', AuditUnavailable],
      ['Alerts & incidents', AlertsUnavailable],
      ['System health', HealthUnavailable],
      ['Reporting & statements', ReportsUnavailable],
      ['Configuration & kill-switch', ConfigUnavailable],
      ['Keys & certificates', SecurityKeysUnavailable],
      ['Events, outbox & messaging', EventsUnavailable],
      ['Network & Integration Management', NetworkUnavailable],
      ['Corridor Registry', CorridorsUnavailable],
    ]
    for (const [title, Page] of wrappers) {
      const { unmount } = render(<Page />)
      expect(screen.getByRole('heading', { name: title })).toBeInTheDocument()
      expect(screen.getByText('No data available')).toBeInTheDocument()
      unmount()
    }
  })
})
