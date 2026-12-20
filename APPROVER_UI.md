# Admin approver UI — developer go-live, production entitlement, revocation approvals

Built on the Admin console tree, rebased by the verifier onto exact
main `8cd951d` (the first scratch base was stale: its DashboardLayout
would have reverted the 16 Dec founder-walk shell, so only the two
header-title lines were carried onto main's layout; route imports and
the backend's `key_prefix`/`key_environment`/`key_status` field names
were also fixed at verification). Purple `#6B2BFF` and the logo are
untouched — no token, asset or brand file was changed.

## Audited backend contract (real, in tree)

Source: `SupaCore/backend` `apps/api-gateway/internal/developerbff/golive_approver.go`
+ README §"Go-live approver queue + production entitlement (Wave C W1)".
Backend main `a6f630d` verified at verification.
Mounted at `/api/v1/admin/developer-go-live`, admin session + CSRF.
Every route: role `admin` + MFA (`amr` otp/mfa); 401 no claims, 403
wrong role / no MFA (audited). Mutations need `Idempotency-Key`
(shared client sends it + `X-CSRF-Token`). Until gateway migration
`000020` runs: honest 503 naming it.

| Route | Body / query | Notes |
|---|---|---|
| `GET /requests?status=pending_review\|approved\|rejected\|all&q=&page&pageSize` | — | Default pending; `q` matches institution/requester/support-contact/id |
| `GET /requests/:id` | — | Row: request + `entitlement` + `production_api_keys` |
| `POST /requests/:id/approve` | `{note?}` ≤2000 | Exactly once; decider ≠ requester (403 `go_live_self_decision`); 409 `go_live_already_decided`; entitlement written in same transaction |
| `POST /requests/:id/reject` | `{note}` required | Institution told the reason |
| `GET /institutions/:id/entitlement` | — | Entitlement + latest request + `production_api_keys` |
| `POST /institutions/:id/entitlement` | `{status:"entitled"\|"revoked", note}` note required to revoke | Grant needs approved latest request (409 `go_live_not_approved`); no-op 409 `entitlement_conflict`; revoke with no record 404 |

Unlock rule: latest request approved **and** entitlement `entitled`.
Revoking locks new production key creation; existing keys untouched.
No production API surface exists yet (D-08) — the UI says so plainly.

## Revocation approvals (Admin contract, aligned 20 Dec 2026)

`GET /api/v1/admin/developer-revocation-approvals?status&q&page&pageSize`,
`GET /:id`, `POST /:id/approve {}` , `POST /:id/reject {}`.
Same gate: admin + MFA, `Idempotency-Key` on mutations.
Row: `approval_id, institution_id, key_id, key_name, key_prefix,
key_environment, key_status, maker_subject, reason, status, created_at, expires_at,
approver, decided_at, can_approve, can_reject`.
Maker cannot approve their own filing (`maker_cannot_approve`);
backend error messages are shown plainly in the modal.

## Screens (nested routes, no drawers)

- `/developer-go-live` — queue list: reactive search (institution /
  requester / support contact), status filter, skeletons, pagination,
  RefreshBar live refresh, role notice.
- `/developer-go-live/:requestId` — detail: approve / reject /
  grant / revoke modals (reason required where backend requires),
  entitlement panel, reactive refetch after every decision.
- `/developer-go-live/revocation-approvals` + `/:approvalId` — as above,
  prefix/environment shown, maker self-approve explained.
- Nav: "Developer go-live" under Identity. Route visible to every
  Admin role; buttons never silently hide — disabled with the exact
  reason beside them (role needed, MFA needed, already decided,
  own request, entitlement state). Backend still enforces.

## Files changed / added

Added: `src/api/developerApprover.ts`, `src/api/developerApprover.test.ts`,
`src/pages/DeveloperGoLive.tsx`, `src/pages/DeveloperGoLiveDetail.tsx`,
`src/pages/DeveloperRevocationApprovals.tsx`,
`src/pages/DeveloperRevocationApprovalDetail.tsx`,
`src/pages/developerApproverShared.tsx`, `src/pages/DeveloperGoLive.test.tsx`,
this file.
Edited (wiring only): `src/routes/pages.ts`, `src/routes/index.tsx`,
`src/config/navigation.ts`, `src/auth/roles.ts`, `src/api/index.ts`,
`src/layouts/DashboardLayout.tsx` (header titles).
