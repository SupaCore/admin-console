import { EmptyState } from '../components/ui/ApiState'
import { PageHeader } from '../components/ui/PageHeader'
import { SECTION_META, type SectionKey } from './sections'

/**
 * Honest unavailable state for a section with no data source yet:
 * title + empty state only. No descriptive or roadmap copy, no
 * fabricated figures. Routes currently render real pages; these
 * wrappers remain for any section that loses its endpoint.
 */
export function BackendNotReady({ section }: { section: SectionKey }) {
  const meta = SECTION_META[section]
  return (
    <>
      <PageHeader title={meta.title} />
      <EmptyState title="No data available" description="Nothing to show here yet." />
    </>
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
