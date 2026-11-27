import { lazy } from 'react'

/**
 * Lazy page components for the route table.
 *
 * Every entry is a `lazy(() => import(...))` dynamic import — this module
 * contains no static import of any page, so the route table
 * (`./index.tsx`) keeps its "no static page imports" contract (BFF
 * contract §10.2). Shared layout, theme and the API client stay in the
 * initial bundle; page code lives in the page chunk.
 *
 * Phase A0: only Overview calls the API. Every other A1–A26 route resolves
 * to a `BackendNotReady` wrapper — an honest "unavailable — backend not
 * ready" state — until its BFF endpoint lands.
 */
export const Overview = lazy(() => import('../pages/Overview'))
export const Settings = lazy(() => import('../pages/Settings'))
export const DesignSystem = lazy(() => import('../pages/DesignSystem'))
export const NotFound = lazy(() => import('../pages/NotFound'))

// One lazy import of the shared stub module per section, each resolving to
// that section's wrapper component. All wrappers share one small chunk.
export const Settlements = lazy(() =>
  import('../pages/BackendNotReady').then((m) => ({ default: m.SettlementsUnavailable })),
)
export const SettlementDetail = lazy(() =>
  import('../pages/BackendNotReady').then((m) => ({ default: m.SettlementDetailUnavailable })),
)
export const Ledger = lazy(() =>
  import('../pages/BackendNotReady').then((m) => ({ default: m.LedgerUnavailable })),
)
export const JournalDetail = lazy(() =>
  import('../pages/BackendNotReady').then((m) => ({ default: m.JournalDetailUnavailable })),
)
export const LedgerCorrections = lazy(() =>
  import('../pages/BackendNotReady').then((m) => ({ default: m.LedgerCorrectionsUnavailable })),
)
export const Rails = lazy(() =>
  import('../pages/BackendNotReady').then((m) => ({ default: m.RailsUnavailable })),
)
export const RailDetail = lazy(() =>
  import('../pages/BackendNotReady').then((m) => ({ default: m.RailDetailUnavailable })),
)
export const Reconciliation = lazy(() =>
  import('../pages/BackendNotReady').then((m) => ({ default: m.ReconciliationUnavailable })),
)
export const ReconciliationRuns = lazy(() =>
  import('../pages/BackendNotReady').then((m) => ({ default: m.ReconciliationRunsUnavailable })),
)
export const Treasury = lazy(() =>
  import('../pages/BackendNotReady').then((m) => ({ default: m.TreasuryUnavailable })),
)
export const Reserves = lazy(() =>
  import('../pages/BackendNotReady').then((m) => ({ default: m.ReservesUnavailable })),
)
export const Pricing = lazy(() =>
  import('../pages/BackendNotReady').then((m) => ({ default: m.PricingUnavailable })),
)
export const Policy = lazy(() =>
  import('../pages/BackendNotReady').then((m) => ({ default: m.PolicyUnavailable })),
)
export const Compliance = lazy(() =>
  import('../pages/BackendNotReady').then((m) => ({ default: m.ComplianceUnavailable })),
)
export const Institutions = lazy(() =>
  import('../pages/BackendNotReady').then((m) => ({ default: m.InstitutionsUnavailable })),
)
export const Users = lazy(() =>
  import('../pages/BackendNotReady').then((m) => ({ default: m.UsersUnavailable })),
)
export const Audit = lazy(() =>
  import('../pages/BackendNotReady').then((m) => ({ default: m.AuditUnavailable })),
)
export const Alerts = lazy(() =>
  import('../pages/BackendNotReady').then((m) => ({ default: m.AlertsUnavailable })),
)
export const Health = lazy(() =>
  import('../pages/BackendNotReady').then((m) => ({ default: m.HealthUnavailable })),
)
export const Reports = lazy(() =>
  import('../pages/BackendNotReady').then((m) => ({ default: m.ReportsUnavailable })),
)
export const Config = lazy(() =>
  import('../pages/BackendNotReady').then((m) => ({ default: m.ConfigUnavailable })),
)
export const SecurityKeys = lazy(() =>
  import('../pages/BackendNotReady').then((m) => ({ default: m.SecurityKeysUnavailable })),
)
export const Events = lazy(() =>
  import('../pages/BackendNotReady').then((m) => ({ default: m.EventsUnavailable })),
)
export const Network = lazy(() =>
  import('../pages/BackendNotReady').then((m) => ({ default: m.NetworkUnavailable })),
)
export const Corridors = lazy(() =>
  import('../pages/BackendNotReady').then((m) => ({ default: m.CorridorsUnavailable })),
)
