## Rollout follow-up — 2026-12-20

PR #351 merged at `d35bd0c235732e3f668f2c47daaea74dd3970c29`. The release plan below is the original PR 3 checkpoint. Current rollout evidence and outstanding amenity release status are tracked in [Hotel status](../hotel/damoon/STATUS-AND-DECISIONS.md) and [canonical status](../AI_HANDOFF_CURRENT_STATE.md). Preserve the recovery, migration and activation safeguards for future releases.

# Hotel Booking PR 3

## Release gate — 2026-12-20

PR #349 merged at `b181a5938568cb1c3818dd411e5982a959c7e94e` and owner-approved PR #350 merged at `dd6f79a9af3ea35649348ea996726f477d99cb70`. Development is complete. Production migration, deployment, activation and acceptance remain pending separate authorization. Exact-head GitHub engineering CI passed, including Hotel operational PostgreSQL/browser and Docker runtime. Vercel Preview is suspended under the existing exception. All 347 Damoon manifest hashes and the booking source assets match.

The ordered [154-entry source inventory](HOTEL-BOOKING-PR3-MIGRATIONS.txt) ends at `20261219190000_hotel_guest_request_lines`. The last applied Production migration and exact pending subset are unverified. PR #350 adds no migration. Earlier pending migrations may include destructive operations or dependencies and require individual review before execution.

### Authorized release procedure

1. Obtain separate owner authorization for the exact release SHA and environment. Verify the Runflare target, running revision, healthy service and available storage. Keep booking, publication, payment and notification gates unchanged.
2. Take a fresh encrypted provider-approved PostgreSQL backup and retain it in the approved private location. Record recovery ownership and retention. Restore into an isolated PostgreSQL 17 database, verify restore completion, migration ledger and representative tenant/reservation/payment counts. Stop if restore verification fails.
3. Through the approved private channel read `_prisma_migrations`. Compare finished migration names and checksums with the ordered source files, including failed or unfinished entries. Run `pnpm exec prisma migrate status` against the explicitly authorized target. Review every pending SQL file in order for data loss, locks, dependencies and compatibility with the running version. Rehearse on the restored copy.
4. With migration authorization, use the existing controlled release process to run `pnpm exec prisma migrate deploy` once against the verified target. Confirm ledger completion and preserved data before deploying the exact approved image. Keep feature gates unchanged. Verify runtime revision, health, Chromium and fonts.
5. Obtain separate activation and acceptance authorization before enabling booking or payment capabilities. Use controlled synthetic test data and the checklist below. Stop on discrepancies.
6. Application rollback requires checking the prior image against the migrated schema and preserving new writes. Prisma migrations are not automatically reversed. Any database restore requires an independently approved recovery plan and reconciliation of subsequent writes.

The final Docker CI image generated a searchable A4 PDF as the runtime user with Chromium `149.0.7827.55` and packaged Vazirmatn regular/bold. The renderer uses isolated contexts, a two-render concurrency cap and timeouts. Verify available memory and CPU in the target before activation. Remote assets are denied.

### Production acceptance checklist — separately authorized

- [ ] Availability search and room-type/quantity selection
- [ ] Unified gallery and virtual-tour dialog
- [ ] Submit request and download request receipt
- [ ] Management review, physical allocation, approval and rejection
- [ ] Customer-visible management messages and secure tracking
- [ ] Offline payment submission, verification and outstanding balance using controlled records
- [ ] Download confirmation PDF and print A4 in FA/EN/AR
- [ ] Mobile and desktop behavior, tenant isolation and cross-tenant denial

No real payment, SMS or notification is required. Retail shares the existing tenant, commerce and media contracts; its exact-head Website Studio PostgreSQL/browser CI passed. Shop/Retail development can proceed under the next owner-directed scope.

## Scope and evidence

Shared Hotel request receipts, confirmed vouchers and outcome documents are generated on demand from the authorized booking projection. The HTML print view and downloadable PDF use the same A4 HTML/CSS template. These documents are not invoices or payment receipts.

The original PDFKit/fontkit pipeline disrupted mixed-direction text and Persian digit order. The shared renderer now uses Playwright 1.61.1 and its pinned Chromium 149 native print engine. Native RTL/LTR direction, isolated identifiers and amounts, repeating table headers and locally packaged regular and bold Vazirmatn preserve readable, selectable text. The template includes the configured public tenant logo when available from packaged assets or tenant-scoped persistent media. Remote logo URLs are never fetched. Nightly rates are shown only when the stored hold breakdown matches the stay and total. The renderer reuses a browser with isolated contexts, a two-render concurrency limit and timeouts. Its network requests are restricted to explicitly supplied in-memory assets.

The final Docker image installs the pinned Chromium browser and system dependencies. The Docker workflow checks browser version and a native PDF render as the runtime user.

The six synthetic cases cover a pending request, partial-payment voucher, eight units and sixteen guests, Arabic and English vouchers, and a cancelled outcome. Each PDF page and the Chromium A4 print output were rasterized and visually reviewed. The group sample retains all eight assigned rooms and sixteen guest rows with repeated headers. Focused tests compare source dates, amounts and logical PDF text. Owner visual approval remains pending.

Local PostgreSQL and Chromium acceptance covers request submission, management allocation, tracking, PDF download, HTML print and rejection. Public activation and external media/tour responses are simulated. The print dialog is stubbed for headless automation. The Docker workflow checks packaged PDF dependencies and fonts in the built Linux runtime image.

The tracking capability and tenant host are required for guest requests. Account-linked reservations require a customer session and a persisted ownership record in the same tenant. The response is private and non-cacheable. No receipt image or internal management note is included. Documents show their issue time and data version and are regenerated from current authorized state. Request policy terms use the stored snapshot. Existing legacy coordination requests without a saved document token cannot be recovered by reference alone.

## Offline payment capability review

| Capability | State | Existing behavior |
| --- | --- | --- |
| Bank and card-to-card transfer | EXISTS | Both use property-specific bank-transfer instructions. |
| Verified paid amount | EXISTS | Only verified or authorized ledger entries count toward paid totals. |
| Property-specific bank details | EXISTS | Property-scoped transfer instructions are managed separately from public website content. |
| Configurable offline methods | EXISTS | Property settings allow cash, bank transfer and POS. Card-to-card and IBAN instructions share the bank-transfer method. |
| Deposit requirements | EXISTS | Manual confirmation policy supports a minimum verified deposit. |
| Payment deadlines | PARTIAL | Pending reservation holds have expiry; a separate per-payment deadline is not modeled. |
| Full payment on arrival | EXISTS | Cash-on-arrival policy allows confirmation without advance cash payment. Bank transfers require verified full payment under that policy. |
| Partial payments | EXISTS | Verified ledger entries accumulate up to the outstanding amount. |
| Multiple payments per reservation | EXISTS | Multiple scoped offline ledger entries are supported. |
| Customer receipt upload | EXISTS | Authenticated, identity-linked customers can attach private image receipts to submitted transfers when offline payments are enabled. |
| Receipt approval and rejection | EXISTS | Authorized staff verify or reject a submitted transfer. Upload alone does not increase paid amount. |
| Manual cash and POS recording | EXISTS | Authorized recording is supported, subject to feature and schema gates. |
| Outstanding balance | EXISTS | Stored totals and verified paid/refunded amounts support the balance. |
| Manual refund recording | PARTIAL | Cash and POS reversal commands exist with audit history. A general partial refund or bank refund command is not provided. |
| Payment audit history | EXISTS | Append-only offline payment audit events and idempotency records are maintained. |

The smallest follow-up, if the owner needs it, is a distinct payment deadline and an authorized, auditable refund record for methods without a reversal. No gateway, transfer verification automation or payment architecture is introduced here.

## Production release plan — deferred

No Production access, migration, deployment or activation was performed for this PR. PR 3 adds no migration. The source inventory contains 154 migration directories through `20261219190000_hotel_guest_request_lines`. The [ordered source inventory](HOTEL-BOOKING-PR3-MIGRATIONS.txt) lists the current directories. The actual unapplied Production set remains unverified until an authorized ledger comparison.

1. Obtain owner authorization and verify the exact release SHA and environment. Confirm a fresh restorable backup, the restore procedure and recovery ownership before any schema change.
2. Read the Production `_prisma_migrations` ledger through the approved operational channel. Compare names, checksums, failed or unfinished entries and the complete ordered source inventory. Resolve discrepancies before proceeding. Run Prisma migration status against the explicitly authorized target.
3. Review every pending migration and its compatibility with the running application. The known PR 2 migration adds request lines. Verify tenant/property constraints and preservation of existing reservations. Apply approved migrations before deploying code that reads the new tables. Use the existing controlled Prisma deployment process once.
4. Deploy the approved application revision after verifying migration completion. Keep existing publication, guest request, multi-room, manual room management, operational reservation and offline-payment gates unchanged until the owner authorizes activation. Verify runtime revision and health.
5. Smoke-test tenant host resolution, public room media, request submission, secure tracking, management allocation, confirmation and rejection, PDF and print in FA/EN/AR. Verify cross-tenant denial and no real messages or financial transactions. Use synthetic data with owner approval.
6. If application rollback is needed, assess the prior version against the migrated schema and preserve new records. Additive migrations are not automatically reversed. Do not reset the database or restore a backup over live writes without a separately approved recovery plan.
