***REMOVED*** SupaCore Admin Console

Institutional settlement operations for SupaCore: **did money move, where is it stuck, and does the ledger agree — and who did what?**

SupaCore is institutional global settlement infrastructure — one system to move value across banks, stablecoins and chains, with a single Postgres ledger as the store of record. **Not a retail wallet. Not a conventional exchange.**

***REMOVED******REMOVED*** Who this is for

SupaCore internal operators, the founder, and the CTO. Not partners, issuers, or external developers — those get their own portals (Issuer, Compliance, Developer) later, each with its own backing service. An `issuer` or `developer` token calling any Admin route gets 403.

***REMOVED******REMOVED*** Status — Phase A1 (core Admin v1: settlements + ledger), 27 November 2026

This repo is a **frontend build against a backend that does not exist yet**.
The A1–A6 pages, API layer and tests in this repo are real; the BFF
endpoints they call are not built yet:

- **Admin BFF does not exist.** There is no `/api/v1/admin/*` mount in the api-gateway (backend HEAD `6c974c4`). The A1–A6 pages call their contract paths (E01/E04/E06/E08/E10/E13/E14/E17/E19/E21) and render the honest loading / empty / error / 403 / 404 / service-unavailable states when the backend answers with 404/503 or cannot be reached. No page shows fake data, a fake zero, or a fabricated figure. A7–A26 still render the shared `BackendNotReady` state.
- **What A1 adds over A0:** real Overview figures (E01, with the labelled E02/E03 analytics fallback when E01 is unavailable), the Settlements list with filters/pagination/sorting (E04), Settlement detail with the composed-flow timeline and confirm-gated cancel (E06/E10), sandbox-only initiate (E08), Ledger accounts & balances with missing-vs-zero distinguished (E13, E14 single-account fallback only), Journal detail — immutable, no edit UI (E17), and Corrections & reversals list + maker-only request form (E21/E19). Retry (E09) and reverse (E11) render as **disabled** buttons with the reason "requires dual control — Phase A4" and make no endpoint call. Approval UI is Phase A4 — requests show as "pending approval" with no approve button.
- **Contract discrepancy found while building A1:** E06 calls the composed flow "the 13 composed steps" but enumerates 14 names (ValidateAsset → … → Audit). The detail page renders the enumerated 14; the backend must resolve the count (B-06/B-10).
- **Auth does not exist yet.** Sign-in is a server-managed session through the BFF (Keycloak Authorization Code Flow + PKCE, HttpOnly cookie, no access token in the browser). Until the BFF login flow lands, pages show the unavailable state. There is no dev token anywhere in this repo's code, config, env files, or built bundle — a CI grep gate fails the build on any such reference.
- **SupaCore is NOT production-ready.** No live bank, SWIFT or CBDC connections, no pilots or clients, no licences or certifications, no external audit evidenced. Nothing in this console may present the system as production-ready, audited, or live on a rail that has not passed its go-live gate. Planned integrations display as **planned**, never as live.
- **Verification (27 Nov 2026, local):** `pnpm build` passes; `pnpm lint` 0 errors (8 warnings, all the A0 fetch-on-mount pattern); `pnpm test` 82/82 pass; coverage lines 86.79% / statements 86.64% / functions 78% / branches 83.22% (floor 20%, D-04); largest JS chunk 199.66 kB gzipped (react-vendor), page chunks ≤ 4.53 kB gzipped — all under the 400 kB gzipped gate. **Blocked:** the A1 backend PR (B-06–B-11, E04/E06/E13/E16/E17/E19/E21), the CI file (`.github/workflows/ci.yml` — content in PR ***REMOVED***1's body, landing blocked on the GitHub 403 connector limit), and staging.

***REMOVED******REMOVED*** How to run

Prerequisites: Node 24, pnpm 10 (pinned by the `packageManager` field in `package.json`).

```bash
***REMOVED*** 1. Start the backend dev-stack first (SupaCore/backend — api-gateway + services).
***REMOVED***    See that repo's README (make dev-stack). The console calls the gateway only.
***REMOVED*** 2. Install and configure this repo:
pnpm install
cp .env.example .env.local
***REMOVED*** Edit .env.local: set VITE_API_URL to your gateway URL, e.g. http://localhost:8080
pnpm dev      ***REMOVED*** serves on http://localhost:5191
```

| Script | What it does |
|---|---|
| `pnpm dev` | Vite dev server on port **5191** (N-01 — retained; the earlier 3100 was outdated) |
| `pnpm build` | `tsc -b && vite build`. **Fails** without `VITE_API_URL` (production build gate) |
| `pnpm lint` | oxlint |
| `pnpm typecheck` | `tsc --noEmit` |
| `pnpm test` / `pnpm test:watch` | Vitest (unit + component) |
| `pnpm test:coverage` | Vitest with the v8 coverage gate (20% floor in Phase A0, D-04) |
| `pnpm preview` | Serve the production build locally |

***REMOVED******REMOVED*** How the console talks to the backend

- **Gateway only.** All calls go to `VITE_API_URL` (the api-gateway) via `src/api/`. No direct service call, no hard-coded URL. `VITE_API_URL` is the only `VITE_*` variable the browser needs — OIDC issuer/client ID live server-side in the BFF (N-05).
- **Server-managed session.** The browser sends the BFF's secure HttpOnly session cookie (`credentials: 'include'`) and never holds an access token. No token in `localStorage`/`sessionStorage`, no frontend refresh-token lifecycle, no `Authorization` header set by this client.
- **Every call** carries `X-Request-ID` (one per call) and `X-Correlation-ID` (one per user action). **Every mutation** carries `Idempotency-Key` (one per user action, not per retry) and `X-CSRF-Token` when the BFF has set the `XSRF-TOKEN` cookie.
- **Pagination:** `?page=1&pageSize=25`, default 25, maximum 100 (clamped, never rejected). No unbounded list fetch.
- **Responses** use the `{ data, page, meta }` envelope (BFF contract §2.2); the client normalises bare proxied responses. **Errors** are the typed `{ code, message }` shape (BFF contract §2.4) mapped to `ApiError` kinds: config / unauthorized / forbidden / not-found / validation / conflict / rejected / service-unavailable / server / network.
- **Money** is minor-unit integers, never floats. **Timestamps** are UTC RFC 3339.
- **States:** every data screen handles loading, empty, error, 403, 404 and service-unavailable (`src/components/ui/ApiState.tsx`). A 403 shows a plain message and no data — never a blank screen, never a partial list.

***REMOVED******REMOVED*** Routes (Admin sections A1–A26)

| Route | Section | Backend endpoint |
|---|---|---|
| `/` | A1 Overview | E01 `GET /api/v1/admin/overview` |
| `/settlements`, `/settlements/:id` | A2–A3 Settlements | E04, E06 |
| `/ledger`, `/ledger/journals/:id`, `/ledger/corrections` | A4–A6 Ledger | E13, E17, E21 |
| `/rails`, `/rails/:id` | A7–A8 Rails & corridors | E23, E24 |
| `/reconciliation`, `/reconciliation/runs` | A9–A10 Reconciliation | E29, E39 |
| `/treasury`, `/treasury/reserves` | A11–A12 Treasury & reserves | E45, E49 |
| `/pricing` | A13 FX, fees & routing | E50 |
| `/policy` | A14 Policy & limits | E60 |
| `/compliance` | A15 Compliance oversight | E64 |
| `/institutions` | A16 Institutions & onboarding | E76 |
| `/users` | A17 Users & RBAC | E80 |
| `/audit` | A18 Audit trail | E88 |
| `/alerts` | A19 Alerts & incidents | E92 |
| `/health` | A20 System health | E96 |
| `/reports` | A21 Reporting & statements | E100 |
| `/config` | A22 Configuration & kill-switch | E103 |
| `/security/keys` | A23 Keys & certificates | E107 |
| `/events` | A24 Events, outbox & messaging | E111 |
| `/network` | A25 Network & Integration Management | E115 |
| `/corridors` | A26 Corridor Registry | E126 |
| `/settings` | Console settings (local preferences) | — |
| `/_ui` | Design-system kitchen sink | — |

Every page is a lazy route (`React.lazy` / dynamic `import()` in `src/routes/`). No page component is statically imported in the route table (BFF contract §10.2). In Phase A1, the A1–A6 pages are real; A7–A26 still render the shared `BackendNotReady` state.

***REMOVED******REMOVED*** What is NOT in v1

- Production money movement (sandbox/testnet only until each rail's go-live gate passes).
- The Admin BFF itself, OIDC login, and any live data (all backend work, roadmap B-01–B-05 and Phase A1+).
- Dual-control approval UI, kill-switch execution, compliance casework (those live in Compliance Console), full institution onboarding workflow, real-time websockets (polling with explicit refresh + "last updated" in v1).
- Any page that shows a rail as "live" or "production" before its go-live gate.
- A shared `@supacore/ui` package (target after v1; v1 uses copy-sync + drift gate — see below).

***REMOVED******REMOVED*** Design system — this repo is canonical

Admin Console is the **canonical source** for the mirrored UI (`src/styles/tokens.css`, `src/components/ui/`, `src/lib/cn.ts`) — ProdGrade spec §2, Option B (copy-sync + drift gate), decided for v1.

- Change UI here first, then sync outward: `bash tools/sync-ui.sh /path/to/issuer-portal` (copies the canonical files and writes that repo's `UI_VERSION.json` pin).
- Refresh this repo's own pin: `bash tools/sync-ui.sh --self`.
- Drift gate: `bash tools/check-ui-drift.sh` (also a CI job) fails the build when the canonical files do not match the hash in `src/components/ui/UI_VERSION.json`. Never edit a mirrored file by hand in another repo.
- HeroUI v3 only (`@heroui/react` 3.2.8, compound components, no Provider) on Tailwind v4. Outfit typeface, SupaCore purple `***REMOVED***6b2bff`. Light/dark via `ThemeProvider`; verify both modes on `/_ui`.
- **JavaScript chunk budget: 400kb gzipped per chunk** (BFF contract §10.3). CI gzips every `dist/assets/*.js` and fails any chunk over 400kb. (Vite's own `chunkSizeWarningLimit: 400` is the *uncompressed* number and is only a warning — the CI gzip check is the gate.)

***REMOVED******REMOVED*** Docker

```bash
docker build --build-arg VITE_API_URL=<gateway-url> -t admin-console:<tag> .
docker run --rm -p 8080:8080 admin-console:<tag>
```

Multi-stage (Node 24 build → `nginx-unprivileged`, non-root, port 8080), no secrets baked in. The only build-time value is the public gateway URL. See `Dockerfile` and `nginx.conf`.

***REMOVED******REMOVED*** CI

`.github/workflows/ci.yml` runs on every PR and on `main`: frozen-lockfile install, oxlint, `tsc --noEmit`, tests + 20% coverage gate, production build, `VITE_DEV_TOKEN`/mock/sim grep gate, 400kb-gzipped chunk gate, UI drift gate, secret scan (grep + gitleaks), Docker build + Trivy image scan (HIGH/CRITICAL fail).

**Caveat:** GitHub CI has never run in this org (billing/spending-limit block, roadmap B-05). This workflow is written and verified step-by-step locally, but it has never executed on GitHub — the first run will prove whether the block is resolved. Until a green run exists, no merge claim may cite CI.

***REMOVED******REMOVED*** Branch protection

Require CI on `main`, no direct push to `main`. This is a GitHub setting the founder/CTO must enable — it cannot be set by this repo. Until it is set, merges are by founder review of this PR only.

***REMOVED******REMOVED*** Docs that govern this repo

- `SupaCore-Admin-Roadmap-Phase-Plan.md` §3 (Phase A0–A5) — the plan this repo implements.
- `SupaCore-Admin-BFF-Contract.md` (B-01) — every endpoint, role, error and envelope this console may call. No endpoint is built until its contract row exists.
- `SupaCore-Frontends-ProdGrade-Spec.md` — the shared prod-grade bar (§3) and the design-system decision (§2, Option B).
- `ARCHITECTURE.md`, `DESIGN_GUIDE.md` — repo architecture and design rules.
