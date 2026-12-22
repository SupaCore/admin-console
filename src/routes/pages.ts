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
export const Login = lazy(() => import('../pages/Login'))
export const Settlements = lazy(() => import('../pages/Settlements'))
export const SettlementDetail = lazy(() => import('../pages/SettlementDetail'))
export const Ledger = lazy(() => import('../pages/Ledger'))
export const JournalDetail = lazy(() => import('../pages/JournalDetail'))
export const LedgerCorrections = lazy(() => import('../pages/LedgerCorrections'))
export const Settings = lazy(() => import('../pages/Settings'))
export const NotFound = lazy(() => import('../pages/NotFound'))

// Phases A1–A4: every A1–A26 route below is a real page. The
// BackendNotReady wrappers are no longer referenced here — a page whose
// BFF endpoint is still missing renders its own honest unavailable state.
export const Rails = lazy(() => import('../pages/Rails'))
export const RailDetail = lazy(() => import('../pages/RailDetail'))
export const Reconciliation = lazy(() => import('../pages/Reconciliation'))
export const ReconciliationRuns = lazy(() => import('../pages/ReconciliationRuns'))
export const Treasury = lazy(() => import('../pages/Treasury'))
export const Reserves = lazy(() => import('../pages/Reserves'))
export const Pricing = lazy(() => import('../pages/Pricing'))
export const Policy = lazy(() => import('../pages/Policy'))
export const Compliance = lazy(() => import('../pages/Compliance'))
export const ComplianceInstitutionDetail = lazy(() => import('../pages/ComplianceInstitutionDetail'))
export const ComplianceCaseDetail = lazy(() => import('../pages/ComplianceCaseDetail'))
export const Institutions = lazy(() => import('../pages/Institutions'))
export const InstitutionDetail = lazy(() => import('../pages/InstitutionDetail'))
export const KybKyc = lazy(() => import('../pages/KybKyc'))
export const KybKycDetail = lazy(() => import('../pages/KybKycDetail'))
export const ApprovalDetail = lazy(() => import('../pages/ApprovalDetail'))
export const Assets = lazy(() => import('../pages/Assets'))
export const Users = lazy(() => import('../pages/Users'))
export const Audit = lazy(() => import('../pages/Audit'))
export const Alerts = lazy(() => import('../pages/Alerts'))
export const Oncall = lazy(() => import('../pages/Oncall'))
export const Health = lazy(() => import('../pages/Health'))
export const Reports = lazy(() => import('../pages/Reports'))
export const Config = lazy(() => import('../pages/Config'))
export const SecurityKeys = lazy(() => import('../pages/SecurityKeys'))
export const Events = lazy(() => import('../pages/Events'))
export const Approvals = lazy(() => import('../pages/Approvals'))
export const Network = lazy(() => import('../pages/Network'))
export const Corridors = lazy(() => import('../pages/Corridors'))

export const IssuerExecutionQueue = lazy(() => import('../pages/IssuerExecutionQueue'))
export const DeveloperGoLive = lazy(() => import('../pages/DeveloperGoLive'))
export const DeveloperGoLiveDetail = lazy(() => import('../pages/DeveloperGoLiveDetail'))
export const DeveloperRevocationApprovals = lazy(() => import('../pages/DeveloperRevocationApprovals'))
export const DeveloperRevocationApprovalDetail = lazy(() => import('../pages/DeveloperRevocationApprovalDetail'))
