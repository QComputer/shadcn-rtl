# Agent 8 — Accommodation Management Controlled Handoff

Prepared by Agent 6 with Agent 7's frontend handoff. The Accommodation Management code milestone is integrated; do not extend its feature scope during retirement.

## Accepted delivery

- PR268 backend contract: head `d0388760d70408fa50b5c5d5f15daf8ed8c5f35d`, merge `4c3449d0a5aa2d64da96ef71f0934a909eca40ad`.
- PR269 unified management UI: head `918a835d49e28a305227f7e624e86d606a8d63c1`, merge `6483655aabdb381f6eea0d9d034d406ed90f40c8`.
- PR274 compatibility/type-edit protections: head `d5e8f1ce02b448f5fe212da08af58f0076d94cd2`, merge `7559115b78a3d7aa0ff3fa62dbcf7ff3d9ee5354`.
- PR270 legacy-route retirement and full lifecycle acceptance: rebased head `12a25a7b692790c22e1732b62733770e44f7cecd`, base `7559115b78a3d7aa0ff3fa62dbcf7ff3d9ee5354`, squash merge/current main `e71771a8164d8e1aefb2e29873bd07751b248016`.
- PR270 exact-head gates passed: Hotel Phase 1 PostgreSQL/browser `46752571629`, request-to-reception `46752571478`, guest ownership `46752571445`, focused regressions `46752571306`, RunFlare TypeScript `46752571278`; browser fixture cleanup passed. Preview Comments passed; Vercel Preview remains suspended.
- PR274 exact-head gates passed: migration-gap upgrade rehearsal `46751009472`, Hotel Phase 1 PostgreSQL/browser `46751009528`, request-to-reception `46751009395`, guest ownership `46751009453`, focused regressions `46751009963`, RunFlare TypeScript `46751009550`.

## Frontend structure and reuse

- Property-scoped manager work is unified at `/accommodations/units` and `/accommodations/types`. Legacy manager `/rooms` and `/accommodation-drafts` routes check authorized workspace context before redirecting. API compatibility endpoints and public-site `/rooms` remain intact.
- Reusable UI is in `hotel-accommodation-units.tsx`, `hotel-accommodation-unit-actions.tsx`, and `hotel-accommodation-unit-types.tsx`; changed-field PATCH construction is isolated in `hotel-accommodation-unit-type-payload.ts`. Navigation reuses `HotelWorkspaceNavigation` and existing property context/role checks. Reservation counts continue to use the property-scoped dashboard metrics.
- Existing rates/inventory workflows are reused. The UI preserves FA/EN/AR localization, RTL behavior, STAFF read-only behavior, and Operations/Training/property scope.
- Unit capacity, beds, and amenities inherit from the accommodation unit type. Only descriptive area can be overridden/reset. Source review is an explicit manager action; finalization creates `OUT_OF_SERVICE`, and reviewed activation is separate.

## Remaining requirements and limits

- Runflare project `37622` app `90895` links `QComputer/shadcn-rtl`/`main` with Auto Pull enabled. DB service `87429` (`maindb`) maps internal `maindb-uvy-service:5432` to external `remote-pishgaman.runflare.com:32511`. The owner-supplied app DB settings and sanitized local `DB_REMOTE_URI` host/port/database/user metadata match this service; owner is verifying private URI equality. Internal/external hostnames differ by design and do not indicate a target mismatch.
- Production migration and manager acceptance remain pending. PostgreSQL SSLRequest to the external endpoint was declined (`N`); the available URI has no certificate-validation mode and names user `postgres`, whose privileges are unverified. No dedicated read-only principal was supplied. No DB login or SQL was attempted, no credentials were exposed, and no Production data/schema changed. Auto Pull may initiate release builds; provider showed a request initialized after PR274 merge, but no exact completed running revision was verified.
- **Minimum owner/provider action:** provide a provider-supported TLS endpoint that verifies certificate and hostname (`verify-full`) and a dedicated least-privilege read-only database role; inject its URI through the secure environment. Then follow `READ-ONLY-PRODUCTION-PREFLIGHT-RUNBOOK.md` for current ledger/schema attestation, reuse accepted backup/restore/lineage evidence, apply PR255 migration `20261201120000_hotel_draft_source_field_review` then PR268 migration `20261201150000_hotel_accommodation_management_contract` through the approved provider migration path, verify postflight and exact app revision, then complete authorized manager B003 source-review acceptance. Do not run `prisma migrate deploy/resolve` from the workstation. Runtime SHA and Production manager acceptance remain unverified.
- Keep booking, payment, rates, inventory and publication gates unchanged. Vercel Preview remains the known suspended exception. Hotel Guest Experience / Guest and Customer Dashboard is the next planned product focus, but no work starts before owner direction. No Housekeeping work is authorized; Retail stays maintenance-only.

## CI and integration lessons

- When a route is replaced, update acceptance to exercise the new manager route and retain separate checks for compatibility APIs and unchanged legacy workflows.
- Browser locators must match visible content in the rendered component. Duplicate H1/H2 names need heading-level scope; type names in `<select>` options can be hidden duplicates, so assertions should target visible card content. Diagnose the exact failing locator and page state before changing application behavior.
- Keep lifecycle acceptance through manual draft edit/finalization, inherited attributes, area override/reset, source review, and explicit activation. Confirm fixture teardown (`HOTEL_OPERATIONS_HTTP_CLEANUP=PASSED`) before accepting the run.
- Read exact-head failure logs, fix the narrow cause, then use the refreshed exact-head gates; avoid duplicate same-head retries and retain passed evidence only for the SHA/environment it covers.

## Worktree and branch preservation

- Frontend worktree: `C:\Users\disso\.codex\worktrees\agent7-reception-workspace`.
- Branch: `codex/hotel-unified-accommodation-legacy-redirects`, preserved at pre-squash accepted head `12a25a7b692790c22e1732b62733770e44f7cecd`; the worktree was clean after the PR merge. Preserve this worktree and branch with all prior evidence; do not delete, reset, or reuse them as cleanup.
- Canonical current status and release authority remain Agent 6’s responsibility until retirement. Agent 7 completed the frontend integration and is on standby; Agent 6 is awaiting the owner’s retirement instructions.
