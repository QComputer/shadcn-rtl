# Bazarbaaz Retail/Payments Delivery 06

Updated 2026-11-29. This handoff records exact branch/CI facts and local evidence; it does not authorize a merge or Production deployment. Agent 1 controls main merges and Production.

## Delivered

- **Theme selector:** PR203, branch `codex/retail-storefront-theme-fix`, head `eafcf6cd7bbac5ab84cd6b372a02414769779f15`. Base UI `Menu.RadioItem.closeOnClick` defaults to false; explicitly enabling it fixes the reproduced behavior. Desktop (1440×900) and mobile (390×844) local production browser acceptance passed: Persian RTL, all five theme choices, close-on-select, system light/dark changes, persisted reload and route navigation, no horizontal overflow or page errors. This does not independently establish cross-tenant branding isolation. Exact-head RunFlare TypeScript and focused regressions passed; Vercel deployment remains suspended under the known exception.
- **PR200:** branch `codex/bb-retail-snappay-tag-search`, head `336e0c63f38fba4c77330a1e52dbd9451b1728a3`, base `ba0f2303a612e6f4b6366489345d4e4c5a5f9216`. Excluded `public/damoon-front/vendor/**` from ESLint because its unchanged bundled Leaflet source produced the vendor acceptance error. Full lint passed with existing warnings; exact-head RunFlare TypeScript (46237240490) and focused regressions (46237240479) passed. Vercel deployment is suspended. No merge was performed here.
- **Migration integration candidate:** branch `codex/bb-snapppay-pr197-integration-candidate`, HEAD `dd1435f7e661a16b8b46141977f553042f3c0dff`, tree `1e0cf7c821e4ad4dfb3314c6165a953f4c09dc64`. Published separately, preserving the accepted Hotel PR197 path. Agent 1 directed PR197 remain independent for its delivery sequence; the combined candidate stays separate. SnappPay remains disabled pending the official provider contract and Stage acceptance.

## Credential vault work in progress

Branch `codex/payment-credential-vault` is based on current main `ba0f2303a612e6f4b6366489345d4e4c5a5f9216`. The credential model is tenant/integration-scoped with a composite foreign key and encrypted value, random IV, GCM authentication tag and key version. A separate `PAYMENT_CREDENTIAL_VAULT_KEY_V{n}` 32-byte base64 key ring and `PAYMENT_CREDENTIAL_VAULT_ACTIVE_KEY_VERSION` provide purpose-specific encryption; the key is not stored in the database. Server-side APIs allow tenant ADMIN/MANAGER to set, mask, remove and rotate credentials; secret mutations record audit metadata without secret values. An exported server-only retrieval service is intended for provider adapters. No provider protocol, live provider behavior or activation is added.

For a future authorized runtime setup, provision random 32-byte keys out of band (for example `openssl rand -base64 32`) as secret environment variables. During rotation, retain the old `PAYMENT_CREDENTIAL_VAULT_KEY_V{n}`, provision the next version, set the active version to it, call the integration-scoped rotate endpoint for each integration, verify every descriptor reports the new version, then retire the old key only after confirming no records reference it. This sequence has not been run against live infrastructure.

Initial validation: Prisma schema valid; Prisma Client generated; crypto tests pass 3/3 with synthetic secrets and tenant-context tampering. `prisma migrate status` found the shared local fixture has three database-only Hotel migrations (`20261127130000_hotel_guest_reservation_proof`, `20261127150000_hotel_reservation_ownership`, `20261128120000_hotel_guest_recovery`) and has not applied this vault migration. I did not run migrations against that divergent fixture. TypeScript and UI lint remain in progress. Still required before PR: finish TypeScript/lint, exercise the additive migration and tenant-scoped CRUD on a clean disposable schema/CI, complete route/UI regression checks, update this record to exact-head evidence, then commit/push/open a focused PR. Production key provisioning/migration, provider activation, and any live credential use remain unverified and outside scope.

## Release coordination

- No merge or Production deployment was performed from this workspace.
- Agent 1 is the single main-merge and Production controller and currently prioritizes Damoon data delivery.
- Preserve `RETAIL_GUEST_CHECKOUT_ENABLED=1`, guest checkout, cash/bank-transfer options, existing pricing policies, and the configurable 11% Aka Shoes installment policy. SnappPay remains disabled. Searchwise is deferred by the owner.
