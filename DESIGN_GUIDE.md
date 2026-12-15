# SupaCore Admin Console — Design Guide (Waves A+B+C)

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
