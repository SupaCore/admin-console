import { Navigate, useLocation, type RouteObject } from 'react-router-dom'
import DashboardLayout from '../layouts/DashboardLayout'
import RouteError from '../pages/RouteError'
import {
  Alerts,
  Approvals,
  ApprovalDetail,
  Audit,
  Compliance,
  ComplianceInstitutionDetail,
  ComplianceCaseDetail,
  Config,
  DeveloperGoLive,
  IssuerExecutionQueue,
  DeveloperGoLiveDetail,
  DeveloperRevocationApprovals,
  DeveloperRevocationApprovalDetail,
  Corridors,
  Events,
  Health,
  Assets,
  Institutions,
  InstitutionDetail,
  KybKyc,
  KybKycDetail,
  JournalDetail,
  Ledger,
  LedgerCorrections,
  Login,
  Network,
  NotFound,
  Oncall,
  Overview,
  Policy,
  Pricing,
  Rails,
  RailDetail,
  Reconciliation,
  ReconciliationRuns,
  Reports,
  Reserves,
  SecurityKeys,
  SettlementDetail,
  Settlements,
  Settings,
  Treasury,
  Users,
} from './pages'

/**
 * Route table — Admin sections A1–A26 (roadmap §2.3).
 *
 * Contract rule (BFF contract §10.2): every page is a lazy route. No page
 * component is statically imported here — the page components live in
 * `./pages` as `lazy(() => import(...))` dynamic imports. Shared layout,
 * theme and the API client stay in the initial bundle; page code lives in
 * the page chunk.
 *
 * Phase A1: A1–A6 routes are real pages calling E01/E04/E06/E08/E10/E13/
 * E14/E17/E19/E21. Every other A7–A26 route renders `BackendNotReady` — an
 * honest "unavailable — backend not ready" state — until its BFF endpoint
 * lands.
 * Phase A4: A17–A24 routes are real pages calling E22/E22b/E80–E83/E87/E88/
 * E90/E92–E95a/E96/E100–E105/E107/E108/E111/E111b/E112/E114, plus the shared
 * approvals queue at `/approvals`. A7–A16, A25–A26 remain `BackendNotReady`
 * stubs until their backend endpoints land.
 * The bootstrap placeholders `Operations` (`/operations`) and `Tenants`
 * (`/tenants`) are deleted in this phase, not carried forward: their duties
 * are covered by the A7–A8 rail pages and the A16 institutions page.
 * `Settings` is kept as-is. The Design System page was removed in
 * the Wave 1 shell redesign — it is not a product screen.
 */
function ReservesAlias() {
  const location = useLocation()
  return <Navigate to={{ pathname: '/treasury/reserves', search: location.search }} replace />
}

export const routes: RouteObject[] = [
  // Sign-in (B-03 plan §5.2) sits outside the dashboard layout: it renders
  // standalone, with no sidebar or header, and it needs no session — it is
  // where an unauthenticated visitor lands. `DashboardLayout` guards the
  // protected tree (below) by checking the session on load.
  {
    path: '/login',
    element: <Login />,
    errorElement: <RouteError />,
  },
  {
    path: '/',
    element: <DashboardLayout />,
    errorElement: <RouteError />,
    children: [
      { index: true, element: <Overview /> },
      { path: 'settlements', element: <Settlements /> },
      { path: 'settlements/:id', element: <SettlementDetail /> },
      { path: 'ledger', element: <Ledger /> },
      { path: 'ledger/journals/:id', element: <JournalDetail /> },
      { path: 'ledger/corrections', element: <LedgerCorrections /> },
      { path: 'ledger/corrections/:id', element: <LedgerCorrections /> },
      { path: 'rails', element: <Rails /> },
      { path: 'rails/:rail', element: <RailDetail /> },
      { path: 'reconciliation', element: <Reconciliation /> },
      { path: 'reconciliation/runs', element: <ReconciliationRuns /> },
      { path: 'treasury', element: <Treasury /> },
      { path: 'treasury/reserves', element: <Reserves /> },
      { path: 'reserves', element: <ReservesAlias /> },
      { path: 'pricing', element: <Pricing /> },
      { path: 'policy', element: <Policy /> },
      { path: 'compliance', element: <Compliance /> },
      { path: 'compliance/institutions/:institutionId', element: <ComplianceInstitutionDetail /> },
      { path: 'compliance/cases/:caseId', element: <ComplianceCaseDetail /> },
      { path: 'institutions', element: <Institutions /> },
      { path: 'institutions/:id', element: <InstitutionDetail /> },
      { path: 'kyb', element: <KybKyc /> },
      { path: 'kyb/:institutionId', element: <KybKycDetail /> },
      { path: 'assets', element: <Assets /> },
      { path: 'users', element: <Users /> },
      { path: 'approvals', element: <Approvals /> },
      { path: 'approvals/:id', element: <ApprovalDetail /> },
      { path: 'issuer-execution-queue', element: <IssuerExecutionQueue /> },
      { path: 'developer-go-live', element: <DeveloperGoLive /> },
      { path: 'developer-go-live/revocation-approvals', element: <DeveloperRevocationApprovals /> },
      { path: 'developer-go-live/revocation-approvals/:approvalId', element: <DeveloperRevocationApprovalDetail /> },
      { path: 'developer-go-live/:requestId', element: <DeveloperGoLiveDetail /> },
      { path: 'audit', element: <Audit /> },
      { path: 'alerts', element: <Alerts /> },
      { path: 'oncall', element: <Oncall /> },
      { path: 'health', element: <Health /> },
      { path: 'reports', element: <Reports /> },
      { path: 'config', element: <Config /> },
      { path: 'security/keys', element: <SecurityKeys /> },
      { path: 'events', element: <Events /> },
      { path: 'network', element: <Network /> },
      { path: 'corridors', element: <Corridors /> },
      { path: 'settings', element: <Settings /> },
      { path: '*', element: <NotFound /> },
    ],
  },
]
