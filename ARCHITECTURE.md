***REMOVED*** Admin Console — Architecture

Independent Vite + React 19 app. **This repo is the canonical source for the shared UI** (`tokens.css`, `components/ui/`, `cn.ts`) — ProdGrade spec §2, Option B (copy-sync + drift gate). The other portals mirror FROM Admin; Admin mirrors from nobody.

***REMOVED******REMOVED*** Purpose

Internal SupaCore operations: did money move, where is it stuck, and does the ledger agree — and who did what? Admin is the screen; the Admin BFF / admin-service inside `SupaCore/backend` (behind the api-gateway) is the brain. This repo is a static Vite site only — no new server, no new backend repo.

***REMOVED******REMOVED*** Access

| Item | Value |
|------|--------|
| Audience | SupaCore operators, founder, CTO (7 Admin roles, roadmap §2.6) |
| Dev port | `5191` (N-01 — retained; 3100 in older docs was outdated) |
| Canonical design | **Yes — this repo** (Option B; target after v1 is a shared `@supacore/ui` package, D-23) |
| Auth | Server-managed session via the BFF (N-05): Keycloak Auth Code + PKCE, HttpOnly cookie, no access token in the browser. No OIDC client library in this repo — the BFF owns the flow. |

***REMOVED******REMOVED*** Stack

Vite 8, React 19, Tailwind v4, HeroUI v3, lazy `react-router-dom` v7, pnpm 10, oxlint, Vitest + Testing Library. No data-fetching library — `src/api/` is a thin typed `fetch` client (gateway only).

***REMOVED******REMOVED*** Structure

| Path | What lives there |
|------|------------------|
| `src/api/` | Gateway-only client: `client.ts` (fetch, tracing/idempotency/CSRF), `errors.ts` (typed `ApiError`), `ids.ts` (UUIDs), `pagination.ts` (page/pageSize 25/100), `endpoints.ts` (BFF path table + contract status), `types.ts` (envelope, money, errors), `admin.ts` (Phase A1 domain types + E01–E22 calls) |
| `src/lib/` | `cn.ts`, `slots.ts`, `variants.ts`, `money.ts` (exact BigInt minor-unit formatting, Africa/Lagos time) |
| `src/config/` | `app.ts` (portal identity), `navigation.ts` (A1–A26 nav + route titles), `env.ts` (`VITE_API_URL`, the only `VITE_*` var) |
| `src/routes/` | Route table (`index.tsx`) + lazy page components (`pages.ts`). No static page imports. |
| `src/pages/` | `Overview.tsx` (A1, E01 + E02/E03 fallback), `Settlements.tsx` (A2, E04 + E08 initiate), `SettlementDetail.tsx` (A3, E06/E10; E09/E11 disabled), `Ledger.tsx` (A4, E13 + E14 fallback), `JournalDetail.tsx` (A5, E17, immutable), `LedgerCorrections.tsx` (A6, E21/E19), `BackendNotReady.tsx` + `sections.ts` (A7–A26 honest unavailable states), `Settings.tsx`, `DesignSystem.tsx` (`/_ui`), `NotFound.tsx` |
| `src/components/ui/` | Canonical design-system primitives + `ApiState.tsx`/`dataState.ts` (loading/empty/error/403/404/unavailable states) + `Money.tsx` (exact minor-unit display, "unavailable" never zero) + `PaginationControls.tsx` (pageSize 25/50/100) + `UI_VERSION.json` pin |
| `src/components/layout/` | `AppHeader`, `AppSidebar` (grouped A1–A26 nav) |
| `src/layouts/` | `DashboardLayout` (Suspense + Outlet) |
| `src/styles/` | `index.css`, `tokens.css` (canonical brand tokens) |
| `src/theme/` | `ThemeProvider` (light/dark/system; theme preference only in `localStorage` — never a token) |
| `tools/` | `sync-ui.sh` (sync canonical UI out), `check-ui-drift.sh` (CI drift gate) |

***REMOVED******REMOVED*** Portal routes (A1–A26)

| Path | Page | Contract |
|------|------|----------|
| `/` | Overview | E01 |
| `/settlements`, `/settlements/:id` | Settlements, detail | E04, E06 |
| `/ledger`, `/ledger/journals/:id`, `/ledger/corrections` | Ledger, journal detail, corrections | E13, E17, E21 |
| `/rails`, `/rails/:rail` | Rails & corridors, controls | E23, E24 |
| `/reconciliation`, `/reconciliation/runs` | Breaks, runs & rail reports | E29, E39 |
| `/treasury`, `/treasury/reserves` | Treasury, reserves | E45, E49 |
| `/pricing` | FX, fees & routing | E50 |
| `/policy` | Policy & limits | E60 |
| `/compliance` | Compliance oversight (summary only) | E64 |
| `/institutions` | Institutions & onboarding | E76 |
| `/users` | Users & RBAC | E80 |
| `/audit` | Audit trail | E88 |
| `/alerts` | Alerts & incidents | E92 |
| `/health` | System health | E96 |
| `/reports` | Reporting & statements | E100 |
| `/config` | Configuration & kill-switch | E103 |
| `/security/keys` | Keys & certificates | E107 |
| `/events` | Events, outbox & messaging | E111 |
| `/network` | Network & Integration Management | E115 |
| `/corridors` | Corridor Registry | E126 |
| `/settings` | Settings | — |
| `/_ui` | Design system | — |
| `*` | Not found | — |

The bootstrap `/tenants` and `/operations` routes were deleted in Phase A0 — their duties are A7–A8 (rails) and A16 (institutions).

***REMOVED******REMOVED*** Mirror workflow (Option B)

Change UI in Admin → `bash tools/sync-ui.sh /path/to/<portal>` → the script opens/updates a PR in the target repo with the same files + updated `UI_VERSION.json` → target CI runs its tests → merge independently. Refresh this repo's pin with `bash tools/sync-ui.sh --self`. The drift gate (`tools/check-ui-drift.sh`, CI) fails the build when the canonical files do not match the pin's hash. **Never** edit a mirrored file by hand in another repo.

***REMOVED******REMOVED*** Claim discipline

- A number with no backend source shows "unavailable", never a fake zero. A page with no backend endpoint shows "unavailable — backend not ready" with its contract row and backend work item.
- Planned integrations display as planned, never as live. No rail is shown as "live" or "production" before its go-live gate.
- SupaCore is NOT production-ready: no live bank/SWIFT/CBDC connections, no pilots/clients, no licences, no external audit evidenced. Nothing in this console claims otherwise.
- Compliance oversight only: Admin never clears a case, edits a sanctions list, reviews KYB documents, or releases a hold — those live in Compliance Console (BFF returns 403 `requires Compliance Console`).
