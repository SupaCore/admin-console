# Admin walkthrough 21 Dec — sync notes

- Admin console base verified: SupaCore/admin-console main `206a3d2e26f812f16279314e5c325c93ab431e3f`.
- Backend main noted 21 Dec 2026: `b4bc3b7c638447c6d413ce8ee76f68e5e2fb2314` (PR #299, developer invite provisioning, spec 1.10.0, migration 000030).
- PR #299 scope checked: developer BFF only (`apps/api-gateway/internal/developerbff/**`, plus its docs/spec/migration/infra in the full PR). No Admin Console API contract change found; the admin console does not call `/team/invites/*` or the new pre-session `POST /team/invites/activate/inspect` / `POST /team/invites/activate` routes, so no admin-frontend sync change was needed for PR #299.
- Security note carried into the admin Invite copy: no role choice at invite, read-only first, stronger role only afterwards through Change role after screening under dual control. Invite secrets/tokens are never shown in mail text or entered/seen on the frontend.
- No PR, push, merge or deploy was made from this workspace.

## Verifier pass (21 Dec)

- Full gates on the walk21 tree: `tsc -b` clean, full Vitest 73 files /
  451 tests passed, oxlint 0 errors (102 pre-existing warnings).
- Defects found in audit and fixed before shipping: MoneyInput no longer
  shows a blank/`USD`/`NGN` currency before one is chosen (amount stays
  disabled with "Choose a currency first"); Ledger dedupe keeps id-less
  rows instead of dropping them; Reserves loads a URL asset even if the
  asset-picker fetch fails; Treasury currency picker still offers a
  choice when no positions exist and validates currency before amount;
  go-live / revocation detail pages are name-first like their lists
  (institution name, plain actor, masked support contact).
- `PaginationControls.tsx` and `tokens.test.ts` keep main's CRLF line
  endings so their diffs stay minimal.
- Backend main moved to `41714436ed1ebb123cf411040252b796b0fad169`
  (PR #307, institution onboarding / canonical KYB decision) and
  admin-console main to `32c85c613ae634e773efc827bf44fb235b282528`
  (PR #73, its paired frontend). PR #307 adminbff changes are
  institutions/KYB/activation only; no walk21 file overlaps PR #73,
  so this tree rebases onto `32c85c61` unchanged. The new
  `institution.activate` approval action gets a plain label here.
- Admin main then moved to `7cadba99aecc15347817455649fe3941dbbda35f`
  (PR #72, issuer execution queue, merged). Its only overlap with
  walk21 is `src/routes/index.tsx`; the Reserves alias was re-applied
  onto PR #72's route table so the issuer-execution-queue route is
  preserved. Branch `feat/admin-walk21` is cut from `7cadba99`.
