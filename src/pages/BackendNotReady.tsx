import { BackendNotReadyCard } from '../components/ui/ApiState'
import { SECTION_META, type SectionKey } from './sections'

/**
 * Honest placeholder for Admin sections A1–A26 (roadmap §2.3) in Phase A0.
 *
 * Every section except Overview renders this page until its backend
 * endpoint exists: an honest "unavailable — backend not ready" state with
 * the contract row and backend work item that unblocks it. No page pretends
 * to show data it cannot fetch (roadmap Phase A0, "Re-scope the bootstrap
 * pages"). When a phase lands the endpoint, its route swaps this stub for
 * the real page — the route table line is the only change.
 *
 * The route table (`src/routes/index.tsx`) lazy-loads this module once per
 * section; each export below is a thin wrapper so the route keeps its own
 * chunk identity and title.
 */
export function BackendNotReady({ section }: { section: SectionKey }) {
  const meta = SECTION_META[section]
  return (
    <BackendNotReadyCard
      title={meta.title}
      description={meta.description}
      contractId={meta.endpoint.contractId}
      backendItem={meta.endpoint.backendItem}
    />
  )
}

export const SettlementsUnavailable = () => <BackendNotReady section="settlements" />
export const SettlementDetailUnavailable = () => <BackendNotReady section="settlement-detail" />
export const LedgerUnavailable = () => <BackendNotReady section="ledger" />
export const JournalDetailUnavailable = () => <BackendNotReady section="journal-detail" />
export const LedgerCorrectionsUnavailable = () => <BackendNotReady section="ledger-corrections" />
export const RailsUnavailable = () => <BackendNotReady section="rails" />
export const RailDetailUnavailable = () => <BackendNotReady section="rail-detail" />
export const ReconciliationUnavailable = () => <BackendNotReady section="reconciliation" />
export const ReconciliationRunsUnavailable = () => <BackendNotReady section="reconciliation-runs" />
export const TreasuryUnavailable = () => <BackendNotReady section="treasury" />
export const ReservesUnavailable = () => <BackendNotReady section="reserves" />
export const PricingUnavailable = () => <BackendNotReady section="pricing" />
export const PolicyUnavailable = () => <BackendNotReady section="policy" />
export const ComplianceUnavailable = () => <BackendNotReady section="compliance" />
export const InstitutionsUnavailable = () => <BackendNotReady section="institutions" />
export const UsersUnavailable = () => <BackendNotReady section="users" />
export const AuditUnavailable = () => <BackendNotReady section="audit" />
export const AlertsUnavailable = () => <BackendNotReady section="alerts" />
export const HealthUnavailable = () => <BackendNotReady section="health" />
export const ReportsUnavailable = () => <BackendNotReady section="reports" />
export const ConfigUnavailable = () => <BackendNotReady section="config" />
export const SecurityKeysUnavailable = () => <BackendNotReady section="security-keys" />
export const EventsUnavailable = () => <BackendNotReady section="events" />
export const NetworkUnavailable = () => <BackendNotReady section="network" />
export const CorridorsUnavailable = () => <BackendNotReady section="corridors" />
