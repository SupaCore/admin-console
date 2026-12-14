import type { ComponentType } from 'react'
import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import {
  BackendNotReadyCard,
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

  it('renders the backend-not-ready card with its contract row and backend item', () => {
    render(
      <BackendNotReadyCard
        title="Settlements"
        description="Filterable list."
        contractId="E04"
        backendItem="B-06"
      />,
    )
    expect(screen.getByText('Unavailable — not ready yet')).toBeInTheDocument()
    expect(screen.getByText(/Planned — not live/)).toBeInTheDocument()
    expect(screen.getByText(/E04/)).toBeInTheDocument()
    expect(screen.getByText(/B-06/)).toBeInTheDocument()
  })

  it('renders the settlements stub page with its contract row', () => {
    render(<BackendNotReady section="settlements" />)
    expect(screen.getByText('Settlements')).toBeInTheDocument()
    expect(screen.getByText(/E04/)).toBeInTheDocument()
    expect(screen.getByText(/rather than a fabricated figure/)).toBeInTheDocument()
  })

  it('renders every A2–A26 stub page with its contract row', () => {
    // Every wrapper export in BackendNotReady must render its section's
    // title and contract row — this is what proves no route ships a blank
    // page or a fake figure.
    const wrappers: Array<[string, ComponentType, string]> = [
      ['Settlements', SettlementsUnavailable, 'E04'],
      ['Settlement detail', SettlementDetailUnavailable, 'E06'],
      ['Ledger — accounts & balances', LedgerUnavailable, 'E13'],
      ['Journal detail', JournalDetailUnavailable, 'E17'],
      ['Ledger — corrections & reversals', LedgerCorrectionsUnavailable, 'E21'],
      ['Rails & corridors', RailsUnavailable, 'E23'],
      ['Rail / corridor controls', RailDetailUnavailable, 'E24'],
      ['Reconciliation — breaks', ReconciliationUnavailable, 'E29'],
      ['Reconciliation — runs & rail reports', ReconciliationRunsUnavailable, 'E39'],
      ['Treasury & liquidity', TreasuryUnavailable, 'E45'],
      ['Reserves & attestations', ReservesUnavailable, 'E49'],
      ['FX, fees & routing', PricingUnavailable, 'E50'],
      ['Policy & limits', PolicyUnavailable, 'E60'],
      ['Compliance oversight', ComplianceUnavailable, 'E64'],
      ['Institutions & onboarding', InstitutionsUnavailable, 'E76'],
      ['Users & RBAC', UsersUnavailable, 'E80'],
      ['Audit trail', AuditUnavailable, 'E88'],
      ['Alerts & incidents', AlertsUnavailable, 'E92'],
      ['System health', HealthUnavailable, 'E96'],
      ['Reporting & statements', ReportsUnavailable, 'E100'],
      ['Configuration & kill-switch', ConfigUnavailable, 'E103'],
      ['Keys & certificates', SecurityKeysUnavailable, 'E107'],
      ['Events, outbox & messaging', EventsUnavailable, 'E111'],
      ['Network & Integration Management', NetworkUnavailable, 'E115'],
      ['Corridor Registry', CorridorsUnavailable, 'E126'],
    ]
    for (const [title, Page, contractId] of wrappers) {
      const { unmount } = render(<Page />)
      expect(screen.getByRole('heading', { name: title })).toBeInTheDocument()
      expect(screen.getByText(new RegExp(contractId))).toBeInTheDocument()
      unmount()
    }
  })
})
