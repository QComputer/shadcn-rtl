# Hotel Booking PR 3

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
