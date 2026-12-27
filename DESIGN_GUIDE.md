# SupaCore Admin Console — Design Guide

## Founder 12 rules (27 Dec 2026) — whole app, light/dark, mobile/desktop

1. No gradients — flat fills only.
2. Real icons (react-icons hi2), never emojis or symbol glyphs as icons.
3. Badges only for meaningful status (success/warning/danger pills);
   roles, categories, planned/sandbox labels are plain text with a dot.
4. No cards-in-cards — a panel/metric/table inside a panel flattens
   to hairline separation (`.panel` descendant rules in index.css).
5. Concentric radius: modal 16 → panel 12 → inner 8 → control 6 → pill.
6. No looping animation; finite 150ms transitions; reduced-motion wins.
   Loading is a finite bar / one fade-in, never a pulse or endless spin.
7. Every block layout is the one 12-column grid (`grid-12` +
   `grid-12-2/3/4/5` span variants; explicit `col-span-*` wins).
8. One type scale (11/12/13/14/16/20/28, weights 400/500/600),
   4px spacing scale, one radius system (rule 5).
9. Hierarchy: in a metrics row the first number leads at 32px,
   the rest step back to 20px/500.
10. One typeface (system sans, tabular numerals — no mono/serif),
    one accent #6B2BFF, one neutral tone. Charts are a purple tonal
    scale + neutrals; red is kept only for danger, semantic text
    colours only where status meaning needs them.
11. Frosted glass layers (`.glass`/`.glass-strong`: translucent +
    backdrop blur + hairline + one shadow), separation by layer,
    not by colour fills.
12. Same mobile/desktop: same components, same order; columns
    collapse on the 12-grid, sidebar becomes a drawer of the same nav.

Shared implementation: `src/styles/tokens.css` (tokens),
`src/styles/index.css` design-system layer (grid/glass/flatten/
hierarchy/motion), shared components (MetricCard/MetricsRow,
LedgerSection, ChartCard, StatusBadge, Modal, Drawer, Skeleton,
LoadingPage). Pages use these; no page-level design hacks.

Keycloak sign-in (login/TOTP/enrolment/error/signed-out) uses the
shared `supacore` login theme in the backend repo
(`infra/kubernetes/staging/09-keycloak.yaml`, ConfigMap
`keycloak-login-theme`, mounted `/opt/keycloak/themes/supacore/login`;
Admin realm `supacore-staging` `loginTheme=supacore`). It is shared
by all surfaces — one owner edits it, others coordinate; deploying
it needs `kubectl apply` + Keycloak rollout (annotation bump rolls
the pod). Original logo unaltered on white, purple #6B2BFF.

Exact references. No drifting to other styles (no serif/paper/ledger
theme, no ink rail, no gradients).

| Reference | What it governs here |
|---|---|
| Vercel | Top bar, section top tabs (underline, purple active), status panels, hairline borders, neutral canvas |
| Mercury | Calm grouped sidebar, logo beside name, search, quick actions, quiet panels |
| Linear | Dense grouped rows, properties, 32px nav rows, dense tables with sticky headers |
| Stripe (Today) | Money hierarchy: quiet label → large tabular value → one-line context; real charts; failed/needs-action first |

## Brand

- Logo: `/brand/mark.png` beside "SupaCore / Admin Console" (sidebar, login).
- Accent: SupaCore purple `#6B2BFF` (`--accent`), flat only — primary
  buttons, active nav/tab, focus ring, avatar. Never a gradient.
- Light and dark both first-class; header toggle is an icon
  (sun/moon), Settings keeps the System/Light/Dark picker.

## Shell

- Sidebar 240px, grouped collapsible sections, active item purple-soft
  pill, settlement status panel (backend pause state; unconfirmed is
  never shown as all-clear), quick actions at the foot.
- Header: page context, environment pill (`VITE_ENVIRONMENT_LABEL`
  build var wins, else derived Local/Staging/Production), ⌘K
  name-first search, notifications bell with live incident count
  (no badge when the count cannot be read), theme icon, profile menu
  (name, role, Settings, Sign out).
- Section top tabs under the header when the active section has
  more than one page.

## Content rules

- No descriptive page/section text. Title, filters, actions, data.
  `PageHeader`/`LedgerSection`/`ChartCard` accept `description` for
  call-site compatibility and do not render it — do not add new
  descriptive copy in later waves; remove the prop when touching a page.
- No "Backend not ready" or "Planned" cards. Honest empty/error/
  unavailable states only. A capability that does not exist gets no
  fake control; a safety-critical status (e.g. pages recorded, not
  sent) is one inline status line, not a card.
- Confirm dialogs keep their operational explanation (what will
  happen, dual control) — that is not descriptive page text.
- Names first; IDs are secondary references. Search by name, ID is
  one filter. Major-unit currency input, minor units behind the scenes.
- No Design System menu, no backend/phase jargon in the UI.

## Feature rules (Wave B)

- Detail is a dedicated page, not a drawer: institution
  (`/institutions/:id`), KYB/KYC submission (`/kyb/:institutionId`)
  and approval (`/approvals/:id`) each have their own page, reached
  by name from lists and ⌘K search.
- Reactive filters: typing filters instantly, no Search button,
  no reload, no stuck spinners (skeleton, then content, empty
  or error with Retry).
- Institution pickers default to the session institution, never
  the first directory row; with no matching session institution
  the picker stays unselected.
- Money is entered in major units and converted to minor units
  behind the scenes from the currency exponent (USD 2, JPY/KRW
  0, KWD/BHD 3). Never hardcode ×100, never ask for minor units.
- Status is a pill with a label, never colour alone. Numbers
  tabular, money right-aligned in tables.
- Forms are modals with grouped fields; privileged saves file
  for a second person and say so in the result, not in a card.
  Maker ≠ checker, no self-approval.
- Frontend role gating is usability only; the backend enforces
  every permission.
- Never blank: the static boot shell in `index.html` and the
  session-check shell frame paint before content loads.

## Feature rules (Wave C)

- Assets, Reserves, Settlements, Ledger, Reconciliation, Treasury,
  Fees & routing, Policy, On-call and Configuration follow the same
  anatomy: title + actions, KPI cards, a real chart of the rows
  currently shown (search/filter moves the chart), filter bar,
  `LedgerTable`, and export/share of exactly the visible rows
  (CSV + copy/share link). Missing data is no chart, never an
  invented series.
- Create/file actions open modals; Policy and Fees & routing file
  changes in a multi-step modal (Details → Review) with the
  institution picker defaulting to the session institution.
- Loading never blanks data already on screen: refresh/filter keeps
  shown rows, a slow earlier response never overwrites a newer one
  (latest-request guard), and text filters debounce their fetch.
- Reconciliation breaks are per institution: the picker defaults to
  the session institution and no breaks call is made without one.
- Displayed money is exactly what the service returned — never
  recomputed, never totalled across currencies, missing =
  "unavailable", zero = zero.

## Tables

- `LedgerTable` owns the scroll region (`.table-scroll`); the header
  sticks to the region top (`top: 0`, opaque, z-20). Never offset a
  sticky header by the app-header height inside an overflow
  container — that overlaps the first row.
- Header markup is always `<thead><tr><th scope="col">…`.

## Library

Existing stack only: React 19, HeroUI v3 compound components,
Tailwind v4 tokens in `src/styles/tokens.css`, react-icons (hi2),
recharts. No new packages without audit + founder approval; never
point external design services at this private code.
