<!-- BB-HOTEL-FIRST-20261130:START -->
> **Active continuation — 2026-11-30 (Hotel First).** Read the canonical live status at ../../AI_HANDOFF_CURRENT_STATE.md first. Agent 5 is Main Agent and sole Production release controller; Agents 1, 2 and 3 are retired. Agent 4 transitions from public frontend to the adaptive dashboard. PR230 and PR236 are merged at `2c19b75ea0629e89593c8b16b8c980ad85eefcc5` and `752255246fa86c2f6d20e75363c05fc75c38b668`; exact heads/checks are in canonical status. RunFlare supplied a successful PR230 build, but “Reverting Commit” wording does not prove runtime activation. Exact Docker/runtime identity remains UNVERIFIED. Authenticated manager pages were observed; public CMS API HTML 503 remains a distinct unresolved response-path issue. B003 integrity and lineage are validated and source coverage is complete; exception and operational review remain, with no Production writes or activation. Retail maintenance only; no Housekeeping. Preserve owner decisions, provenance and contracts. Use canonical status for current evidence.
<!-- BB-HOTEL-FIRST-20261130:END -->

## Website and visual delivery update — 2026-11-30

The owner-approved A/D Hermes assets and palettes remain unchanged, and Hotel management retains the final identity selection. PR #224 refines the shared Damoon frontend: Heritage has a warm translucent hero treatment, soft editorial room cards and restrained depth; Premium Minimal has a precise image-led composition, fine borders and minimal shadow. Both use a compact responsive reservation bar and collapsed secondary tracking panel. The eight source categories, CMS projection and static fallback remain in the merged base. Conceptual-image disclosures, verified facts, source tariffs, request-only booking semantics and approved logos are unchanged.

PR224 merged at main 3db01c9169a8fb48f94dcaf85d96f1da149c64f4 after its applicable hosted checks passed. Earlier 7/7 local visual/guest-request checks and 120 comparable A/D screenshots remain candidate evidence, not proof of current live delivery. PR225 then merged as main 7023c186238fc7c9ebee3f2ebf8821752b0ea2d6; its five applicable hosted checks passed. It adds same-publication HERO_MOBILE category media at phone width, keeps alt text synchronized and preserves the static fallback. Current live manifest/app/accommodation asset hashes now match PR227 main; the exact Docker runtime revision remains unverified. Vercel remains the suspended-preview exception; final A/D selection remains with Hotel management.

PR220 scoped follow-up acceptance passed at exact head 24270dc3ef96e03d37286ed90d51b6da0ab4b8ec (workflow 46367988104). PR218 backend migration is applied and postflight-verified. Public Production CMS availability remains unaccepted because the latest CMS route probe returned nginx HTML 503.

Published CMS media (2026-11-30): the public Damoon frontend now renders approved property desktop/mobile hero assets and same-publication property gallery media. Category galleries also use their `HERO_MOBILE` variant when paired with an approved desktop/gallery image. Responsive sources select the correct localized alt text; the media alt is not reused as an invented visible caption. The browser regression uses a synthetic PUBLISHED payload and synthetic image responses, checks category/property images and gallery behavior at 390px and 1440px, and creates no provider, CMS write or Production request. Focused browser/unit checks passed 13/13; `node sites/damoon/build.mjs --shared-runtime --sync-public` regenerated the checked-in bundle. The CMS contract and publication gates are unchanged.

## Current owner priority — public completion then Hotel dashboard (2026-11-30)

Complete essential public frontend acceptance quickly: PR230 plus Round03, real browser taps, responsive layout, A/D Hermes in light/dark, FA/EN/AR RTL/LTR, eight distinct categories, published CMS media/gallery and VTour integration where available, guest request/tracking, stable PWA and safe conceptual fallback. Engineering completion is distinct from owner photography/content approval. After acceptance, freeze optional public expansion and transition Agent 4 to the professional management dashboard. Do not wait for owner photography/VTour production.

Reuse the existing shared dashboard architecture. Derive navigation/data scope from active membership, selected organization, vertical, active capabilities, effective role/permissions and server-authorized property. Preserve all organization administration and hybrid capabilities. Keep real Hotel and demo/training data separate. Reuse existing PMS/CMS components and APIs; do not invent unavailable metrics or treat them as zero.

The ChatGPT supervisor now owns complete questionnaire transcription, handwritten answer extraction, physical/technical row reconciliation, tariff extraction and structured source-data preparation. Preserve previous archive/hash/source-inventory checks and structured data, but do not inspect raw images or duplicate extraction. The private handoff B000 checkpoint was integrity-checked and records an initial wait state; it is not the current validated extraction package. No operational approval follows from transcription alone.

## Hotel dashboard delivery update — 2026-11-30 21:08 UTC

Current main is `92d682d13632059e5e0c276ef03cc9d3b6b15d75`. PR242 merged at `958bfbca35f19ea681e8789b74d9eda59c71f7f1`; it moved build-only Tailwind/shadcn tools to development dependencies and added a Docker production-prune assertion. Its lockfile-backed audit reduced production dependency findings from 27 High/32 Moderate/6 Low to 6 High/1 Moderate/0 Low; the development audit reports 31 High/33 Moderate/7 Low (scopes overlap; do not sum). This is dependency-scope evidence, not proof that remaining advisories are exploitable or resolved.

PR241 merged at `92d682d13632059e5e0c276ef03cc9d3b6b15d75` from head `ba89117475b504fc56ac8e41432861a92202aa54`. It adds localized property-scoped shortcuts to the existing Hotel workspace for daily metrics, guest requests/settings, accommodation drafts, rooms/rates/inventory and the reservation center. All five applicable hosted engineering checks passed; Vercel remains suspended. It reuses the already authorized organization/property route and does not change backend authorization, operational data or booking gates.

Agent 4 PR243 is a follow-up dashboard navigation IA slice based on PR241 main. Exact head `5cb1d77bb90a59d87cd4093f3d4f35e740f4bb92` is based on `92d682d13632059e5e0c276ef03cc9d3b6b15d75`. It gives Hotel website/operations a dedicated shared-sidebar group; existing role/capability filtering remains authoritative for display, while common organization settings and hybrid Shop/Appointment navigation remain in their current groups. The corrected role-navigation validator now checks the existing `useAuth` + membership-role path instead of stale `useSession` text. Focused policy tests passed 3/3; dashboard navigation copy and role validators, TypeScript, and scoped lint passed locally. Exact-head RunFlare TypeScript `46514061434`, focused regressions `46514061341` and Hotel guest ownership `46514061331` passed; Vercel Preview Comments passed and the suspended Vercel deployment check remains the known exception. Agent 5 remains sole main/Production controller and owns current canonical runtime evidence.

## Hotel dashboard continuation — 2026-11-30 21:42 UTC

PR243 merged at main `d6388a6cc017405de9fc540a2a68bd4b60276ad5` from exact head `dc3953c3f46966d6e9a507561cec1bbcdcc9e9d1`; its TypeScript, focused regressions and guest-ownership checks passed (46516389718, 46516390060, 46516389957), with the suspended Vercel deployment exception. It separates Hotel links in the shared dashboard while preserving active role/capability filtering and common settings.

PR244 continues the property-scoped metrics view with localized manual refresh/retry, property-timezone `generatedAt`, explicit last-good-data messaging after a refresh failure, and a scope guard that hides cached metrics as soon as organization/property props change. It does not change API authorization or metric definitions. Focused tests pass 2/2 for locale semantics, refresh labels, real zero/unavailable, and cross-organization/property scope; scoped ESLint and TypeScript pass locally. PR244 is being rebased onto the PR243 main merge; refreshed hosted checks are pending. Agent 5 owns the separate STAFF selector API in PR245; a read-only STAFF overview frontend remains sequenced after that server contract is merged. The management workspace remains restricted to its existing roles and controls.

## Current verified status — 2026-11-30 20:20 UTC

At the 2026-11-30 20:20 UTC refresh, main is `24c78a191c803015b2cee7c5a471930cc3ec4ffd`. PR237’s approved lobby embed and deferred, static-first room-tour rotation merged at `52fa493a7da2ab31764364a96bf5d1d2e3e73f72`. PR238’s property-scoped dashboard metrics API merged at `26779cc20fe91e6383aa23d9c0ed98b3f2d46c61`; PR239’s dashboard UI merged at `24c78a191c803015b2cee7c5a471930cc3ec4ffd` after all five applicable hosted checks passed. It displays localized reservation/guest/room units and the property civil business date, and rejects mismatched organization or property scope. A focused local browser regression now checks the lobby-tour iframe against its visual slot at mobile and desktop sizes, plus the Round03 matrix across FA/AR/EN, A/D, light/dark and 360–1920px. The A/D theme-token stylesheet defines the `visual` grid area; the original `grid-area: visual` placement is valid. Agent 5 retains main merge and Production authority.

Latest Production observations supplied by Agent 5: on both `damoon-hotel.ir` hosts, `release-manifest.json` and `app.js` matched PR230 merge `2c19b75ea0629e89593c8b16b8c980ad85eefcc5`, not current main; `accommodation.js` also matched. PR237’s lobby/tour behavior is merged in source but is not confirmed on the live sites. `/api/health` returned 200 JSON with status `ok`, checks present and `revision: null`; an unauthenticated dashboard API probe returned 401 JSON. The public property, website-property and room-category routes returned identical 503 `text/html` responses from nginx/1.31.7 (8514 bytes). This is observed path-wide proxy/upstream behavior; its root cause is not established, and it is not evidence that the website feature gate caused it. Provider CLI logs were unavailable due to network timeout, and the authenticated computer-use helper failed initialization. Exact Docker/runtime SHA remains unverified. Keep request-only booking, noindex, approved-tour associations and conceptual-media disclosures in force. Final A/D selection and approved hotel photography remain pending.

Navigation refinement: the current stay selection now remains on desktop and mobile navigation, the brand-home link, and room breadcrumbs. This is presentation state only; it does not create a reservation or change operational availability.

## Questionnaire B003 — source coverage complete; operational exceptions remain (2026-11-30)

The supervisor-supplied private package passed its 27-entry SHA-256 manifest and B002→B003 checkpoint hash lineage; the immutable B002 subpackage manifest passed 9/9. B003 covers 90 historical brand questions, 66 manager questions, 31 physical and 31 technical room rows, eight exact printed IRR tariffs, 16 printed policies and 12 manager confirmation records. Independent human handwriting review is not performed; extraction coverage is not operational, legal or publication approval. Keep package contents, raw images, hashes and contact details private.

The existing 31 physical identifiers/categories/floors continue to match the private draft crosswalk. The only safe mappings to current draft fields are exact `physicalCode` to `temporaryCode`, source Persian category label to `category`, and an explicit integer floor to the draft's string `floor`; the original importer already used these when creating the 31 drafts. PR247 source review compares those values and reports matches/conflicts. Preserve existing records and manager-confirmed values; do not overwrite or rerun the original Production import. No B003 capacity, bed candidate, area, amenity or extra-service observation maps safely into the current operational draft fields. Child dashes remain unknown; do not infer maximum occupancy or adult/child interchangeability. Royal/VIP bed rules, extra-service conditions, tariff unit/tax/transaction rules, cancellation/refund boundaries, and remaining source conflicts require controlled exception resolution. Do not promote rooms or activate rates, booking, payments or publication from the questionnaire alone.

Reception priorities are arrivals, departures, in-house, then out-of-service. Requested reporting includes occupancy, daily/monthly revenue, average rate, channel, collections, cancellations and shift performance; show unavailable where a property-scoped source is absent. Intake-channel preferences do not authorize new automation. SMS/tracking identity/consent/sender and room-recommendation rules remain unresolved; full-amount online payment is a preference only and no gateway is activated. Existing owner-approved PWA, A/D Hermes/logo, request-only booking, breakfast and website decisions continue to take precedence over conflicting historical form responses.

### Dashboard metrics API contract

`GET /api/organizations/{id}/hotels/{propertyId}/dashboard` returns authorized organization/property identity, effective database role, active enabled capability keys, Hotel vertical, `timezone`, explicit `environment` (`OPERATIONS` or `TRAINING`) and marker source, server-computed property-local business date, generation timestamp and four unit-tagged metrics. `arrivals` counts CONFIRMED reservations with check-in date equal to business date (`RESERVATIONS`); `departures` counts CHECKED_IN reservations with exclusive check-out date equal to business date (`RESERVATIONS`); `inHouse` sums stored adults plus children for checked-in stays active on business date (`GUESTS`), and is unavailable if an included occupant count is null; `outOfService` sums that date's HotelInventory out-of-service counts across active room types (`ROOMS`) and is unavailable when room types/inventory are not fully configured. Available metrics include value, unit, source and `asOf`; value `0` is distinct from unavailable. Every query is organization/property scoped. Tenant actors cannot switch organization; SUPER_ADMIN must provide one organization and property. Unauthorized scope returns 403, unauthenticated 401; all responses are private/no-store. No property-wide or training/real aggregation.

The private package SHA manifest passed validation and its B000→B001→B002 checkpoint/archive lineage is consistent with the preserved records. It transcribes 31 physical and 31 technical rows, eight exact IRR tariffs, sixteen printed policy statements and fourteen unresolved/conflicting groups. The offline crosswalk matched all 31 identifiers, source categories and floors against the existing private staging records, and all eight tariff categories/amounts matched; a private prefill plan was generated with zero database writes. This validates record mapping only, not live Production row contents.

Safe field mapping: source physical code maps only to the existing draft identity; category and floor already match. The manager-facing prefill implementation now treats a reviewed exact-code adult count and an explicit child count as source candidates for empty draft fields; each remains explicitly unconfirmed until a manager confirms it against the current source import. The 20 child-column dashes remain null with a `DASH_NOT_ZERO` marker. Extra-person counts, area and transcribed bed labels remain source evidence only; they do not populate operational fields. The 29 bed normalization candidates remain suggestions, two Royal/VIP configurations remain unresolved, and maximum total occupancy remains unknown. Source `REPORTED_USABLE` status is not live inventory. The printed tariff inventory count of 29, including a six-person suite, conflicts with the 31-row/eight-category physical list. Keep the exact printed amounts informational; tax, unit, transactional rules and approval remain unresolved.

B002 checkpoint state `TABLES_AND_TARIFFS_TRANSCRIBED_PARTIAL_REVIEW_REQUIRED` is a historical snapshot superseded by validated B003. B003 completed the delivered questionnaire/source extraction coverage but is not a Production import, human handwriting re-review, operational/legal approval or activation decision. Preserve all 31 source-backed drafts and nine legacy drafts. Do not rerun the original import, promote rooms, infer beds/maximum occupancy, or activate inventory, rates, publication, booking or payments from source extraction alone.

### B003 source-backed draft candidate workflow (implementation in progress)

The current backend slice implements versioned, organization/property-scoped prefill and confirmation for only empty `maxAdults`/`maxChildren` fields matched by exact physical code. A nullable internal review record binds candidates and manager confirmation actor/time to the source import ID and digest; the digest and private state are excluded from public draft responses. Source dashes remain null, explicit zero remains data, and extra-person counts, beds and `maxOccupancy` are never mapped. Existing values are preserved for review. Prefill/confirmation does not verify operational policy, create inventory, promote drafts, enable rates/bookability, publish content or alter activation gates. Migration and Production application remain pending the normal acceptance/release process.

## Published source categories and editorial media (2026-11-30)

The existing HOME publication exposes the eight Damoon source category codes with source-owned kinds, quantities and totals. Managers and editors control localized text, display order, visibility and approved media. A category media association uses the same approved revision and is suppressed when the category is hidden or the publication is revoked. The existing room-type association continues to require PMS availability approval. The Production property slug is `damoon-hotel`. The established `damoon` slug remains supported for scoped legacy properties.

The additive PR218 category-media migration was rehearsed on an isolated local restore, applied to Production and postflight-verified: the ledger row is complete, nullable category target/constraint/indexes exist, source aggregates are unchanged and no inventory/media writes occurred. Both public CMS read routes still returned nginx HTML 503 on both public hosts at the latest probe; this is not the application JSON gate response. The PR227 frontend merge did not change the backend route. Preserve static fallback and existing publication controls while resolving exact route/upstream behavior.

## Real-room manager review (2026-11-30)

The property-scoped draft list shows pending and promoted counts, searches by code or category, and displays verified occupancy fields and beds alongside separately labeled estimates. Managers can configure multiple verified bed types in the operational room-type editor. Promotion shows the selected type’s occupancy limits before creating an out-of-service room. Existing source facts and promotion audit records retain their original provenance.

The recorded Production baseline is 31 physical source records, 31 drafts, eight informational tariff records and zero bookable rooms. Managers must confirm the missing physical facts and tariff conditions before operational acceptance. CMS publication remains revision-scoped. Customer booking, transactional tariffs and live payment stay subject to their existing gates.

Historical PR211 live acceptance verified eight category detail URLs and its manifest; later PR216 acceptance covered 213/213 entries, eight routes, A/D light/dark, approved logos and PWA identity. Historical pre-PR225 comparison found app.js matched main while theme CSS/JS differed. Post-PR227 comparison shows live manifest/app/accommodation still at PR225; theme CSS/JS now match main. Health revision remains null and exact Docker source is unverified. See canonical current status.

## PMS Professional 1C-F — reception waitlist (PR182 merged; Production acceptance pending)
- PR182 head dad985808e06a5fceef89de9806b0ce17fa5c4e5, merge 1e50f5c2a9d6374014b5aca685e9dc57cff947a8; eight hosted checks passed. Implementation is merged and default-off. Production migration and endpoint/runtime acceptance are not verified.
- Staff-only property-scoped waitlist: one requested room, dates and party, Iranian mobile contact, bounded status pages, idempotent intake, versioned contact/requeue/cancel/expire, explicit confirmed reservation reference matching date/type/party (no automatic identity matching). Completion is a historical reference, not a live reservation status or guarantee. No hold, reservation, price, payment, capacity mutation or automated notification. Contact number is stored for staff manual callback, private/no-store, not copied to audit records. No automatic expiration, availability alerts or conversion. Default-off `HOTEL_RECEPTION_WAITLIST_ENABLED` plus existing manual-room gate; only disposable HTTP test enables it. Additive migration 20261126180000_hotel_reception_waitlist is not verified as applied to Production. Keep the feature off until Agent 5 verifies current schema, deployed source and operational acceptance.
- Next: final PMS Professional acceptance and consolidated production-readiness evidence; STOP before Housekeeping for owner-defined intervening phase. Playbook v1.1 canonical `docs/handoffs/KILO-OVERLAY-PLAYBOOK.md` and exact local checks.

## PMS Professional 1C-E — atomic manual group reservations (PR180 merged; live acceptance pending)
- Accepted base: PR180 squash `46a30dc0d6c92f49294f8146b5f4ab99a73cc940`, head `b0012e45bf449584bc80f8d2b356ef02d2b67232`; four hosted workflows independently confirmed successful (45830423460, 45830423736, 45830423451, 45830423424). Prisma validation/generation and disposable migration step succeeded. Production application of guest-profile migration is not verified or authorized by this package. Vercel preview blocked under the existing exception.
- E: 2–8 distinct physical rooms with shared dates, independent room/rate/guest details; one serializable transaction reuses manual pricing, inventory and reservation creation. Unpaid reservations only; stable lock order, scoped idempotent receipt, recent 25 groups and exact group-reference lookup with current member status. Group receipt is stored in the existing durable HotelInventoryIdempotency record under its own operation scope, not a new mutable group model; preserve these records. No schema change or production writes.
- No group-wide amendment, cancellation, check-in/out, combined quote or settlement; use existing per-reservation workflows. No automated contact, discount, group-wide payment or allocation outside the existing manual reception contract. Remaining: waitlist and final PMS acceptance; STOP before Housekeeping for owner-defined intervening phase.

## PMS Professional 1C-D2 — individual guest profiles (PR179 merged; Production migration/runtime acceptance pending)
- Accepted base: PR179 squash `de8e2e2f0605cdc7fd794679ff969054c8b3dff9`, head `1f2a55b1aa2550c05a59530c355cdb626d1b51bf`; four hosted CI workflows independently confirmed successful. Vercel Preview blocked under existing exception; deployment SHA not verified.
- D2: property-scoped individual dossiers separate from booking contacts/accounts; explicit manager-confirmed create/link/unlink and versioned rename, staff read-only, paged list and linked stays, audit identifiers without copying names or phone hashes, original guest snapshots unchanged. No automatic name/phone/account matching, profile merge, CRM account mutation or cross-property identity.
- Additive migration `20261126170000_hotel_guest_profiles`: disposable CI only. Production migration requires explicit owner authorization and verified backup/restore path. Existing reception/directory remains independent of the new tables until profile endpoint is used. No production writes, real payments or SMS.
- Remaining after acceptance: group reservations, waitlist, PMS final acceptance; STOP before Housekeeping for the owner-directed intervening phase. No Housekeeping implementation.

## PMS Professional 1C-D1 — property-wide reception directory (PR178 merged; live acceptance pending)
- Accepted baseline: PR178 squash merge `eca6b80721113d9e73b460164fdd860f2d58b3c0`; head `0316f4ffc20f3e4faa066ceb0bf2def38dee5b85`; all four hosted gates verified (45809441111, 45809441082, 45809441342, 45809440895); Vercel preview blocked, live deployment unverified. UTF-8 repair verified on merged main.
- D1 adds read-only server-side search of all reservations in the selected property, literal normalized guest/companion/reference/room search, exact hashed phone search, bounded pages of 25 and related-stay projection via existing customer linkage or shared primary contact. Neither shared account nor contact is proof of individual identity; no name-only linking. No schema change, no payment or inventory mutation. Existing recent-reservation list/filters and actions remain unchanged.
- Remaining: persistent editable guest identity dossier (explicit linking), group reservations, waitlist, final PMS acceptance, mandatory owner diversion gate before Housekeeping. Do not claim full guest identity resolution or complete audit history.

## PMS Professional 1C-C — reception lifecycle (PR176 merged; live acceptance pending)
- Base main `5e1819c9746e125aeab28b22fb35aade5b19e1ca`: PR176 merged, three PR-head gates successful and manually dispatched request-to-reception on merged main successful ([run 45729895850](https://github.com/QComputer/shadcn-rtl/actions/runs/45729895850)). Vercel Preview suspended; live Runflare not verified.
- 1C-C: property-local arrival window and early-arrival acknowledgement; late arrival inside the booked dates; block arrival/move to a room still occupied by a checked-in guest (including overdue). Actual timestamps, localized FA/EN/AR controls and existing idempotency audit. Early checkout of unpaid manual stays may shorten via versioned amount preview and atomic checkout, retaining today's night. Explicit retain-all departure records physical checkout without financial or inventory changes; finance reconciliation remains deferred. No same-day inventory release or automatic late charges. CI trigger includes all hotel-operations components.
- Remaining: global search, durable guest dossier, grouped reservations, waitlist, PMS acceptance, then mandatory owner diversion gate before any Housekeeping. No migration, production mutation, real payment or SMS.

> **۱C-B — تقویم پذیرش (پیشنهاد اجرایی، در انتظار CI):** PR175 با merge `54dcbfc82de5f6548dfb6bb0572015474c864e06` و چهار گیت اجرایی موفق ادغام شد. انتخابگر تک‌تاریخ شمسی در ثبت رزرو پذیرش، تغییر اقامت و تاریخ شروع تقویم اشغال، با موتور مشترک جلالی، تاریخ ISO، و کنترل حدود تاریخ؛ ورودی میلادی نیز حفظ شده است. بازه ۳۱روزه همچنان بازه متحرک است، نه نمای ماه واقعی. ورود/خروج زودهنگام و قواعد مالی/ظرفیت، جست‌وجوی سراسری، پرونده مستقل مهمان، رزرو گروهی و لیست انتظار باز هستند. هیچ Migration یا فعال‌سازی عملیاتی واقعی در این بسته انجام نمی‌شود. توقف مالک پیش از Housekeeping برقرار است.

## PMS Professional 1C-A — پیشنهاد اجرایی (در انتظار CI)
- مبنا: dabe8b52d9a81e3ad05de6b26ed75e78d5ddce04؛ PR174 ادغام‌شده و چهار گیت روی head تأیید شده‌اند.
- محدوده: عدم مراجعه دستیِ پرداخت‌نشده پس از روز ورود محلی، آزادسازی اتمیک همه شب‌های رزرو و حفظ نرخ/مبالغ و تاریخچه؛ نمایش مهمانان همان رزرو و رخدادهای پذیرش از ۲۰۰ رکورد اخیر، جست‌وجوی همراهان و کد اتاق در لیست بارگذاری‌شده.
- بدون Migration، پرداخت واقعی، فعال‌سازی Feature Flag یا تغییر داده تولید. سه آزمون واحد خالص در محیط تولید بسته پاس شده؛ پذیرش کامل TypeScript/CI و Runflare هنوز تأیید نشده.
- باقیمانده PMS: ورود/خروج زودهنگام، انتخابگر کامل شمسی، پرونده مستقل مهمان، جست‌وجوی سراسری، گروه و انتظار؛ بعد از تکمیل PMS توقف الزامی مالک.

## به‌روزرسانی PMS Professional 1B — ۲۰۲۶-۱۱-۲۶

- مبنا: main 0e34f38b5a658920fe64e1f882999130cd00a697؛ PR173 با merge c9d6ea2ca98bc4d2b47e74cb2fe4a75e05d5d241 و هر چهار گیت اجرایی موفق، طبق GitHub API مستقل. SHA دقیق استقرار 1A هنوز مشاهده نشده است.
- بسته 1B (ادغام شده): پیش‌نمایش/تأیید تغییر تاریخ رزرو دستی پرداخت‌نشده، تمدید و کوتاه‌کردن با حفظ نرخ شب‌های مشترک، همگام‌سازی شب‌ها/موجودی/hold/مبلغ، انتقال شب جاری و آینده مهمان مقیم به اتاق هم‌نوع، FA/EN/AR، ثبت رخداد در idempotency موجود. PR #174 ادغام شده: merge `3ec5967e102e840bfb84eb1afeb5d1d57b6fe63a` (head `b689070e5f686fe9f6c3a1bf330d3c64842a61da`). گیت‌های CI: RunFlare TypeScript موفق، focused-regressions موفق، hotel-phase1-operational-pg موفق، request-to-reception موفق. Vercel Preview معلق است (استثنا suspended-preview). بدون Migration و پرداخت واقعی.
- باقی‌مانده: تست واقعی محیط نمایش، تکمیل چرخه پذیرش/خروج زودهنگام/عدم مراجعه، 1C (گروه، پرونده، جست‌وجو، انتظار و تاریخچه)، تسویه تغییر رزرو پرداخت‌دار در فاز مالی.
- **تصمیم قطعی مالک:** قبل از Housekeeping توقف کنید؛ فاز انحرافی با دستور مالک تعریف خواهد شد. پس از تکمیل PMS Professional بدون مجوز مالک هیچ توسعه Housekeeping آغاز نشود.

# وضعیت جاری دامون — ۲۰۲۶-۱۱-۲۶

**مرجع ادامه:** [نقشه راه جاری](ROADMAP.md). نقطه شروع این بسته main/PR172 merge = 935b26b1e48ca3f31b49fc42409d693979d04cb4 (GitHub API مشاهده‌شده). شواهد قبلی و تصمیم‌های تاریخی زیر حفظ شده‌اند، اما وضعیت اجرایی فعلی بر این بخش تکیه دارد.

- PR160–172: موتور رزرو نمایشی، پذیرش/مدیریت نرخ و امکانات، تقویم، آماده‌سازی کاتالوگ و Hotfix null-safe. PR171 و PR172 در main ادغام شدند؛ چهار گیت اجرایی CI PR172 موفق گزارش و مستقل از metadata GitHub تأیید شدند. Vercel Preview معلق است و تنها در صورت مجاز بودن قواعد مخزن استثنای قبلی معتبر است.
- محیط واقعی: دامون نمایش آزمایشی جداگانه است، نه فعال‌سازی رزرو واقعی. org cmvbltspu0000jt08zfn7xltj؛ demo property cmwugpopd0007kj0j7q25vrsy؛ operational property cmvbltsrc0009jt08k3o8jdip بدون مجوز فعال نشود. Runflare project 37622/app 87432/PG service 87429؛ Neon Production نیست. نسخه و SHA دقیق pod فعال هنوز از provider تأیید نشده‌اند؛ از رفتار مشاهده‌شده نتیجه محدود بگیرید.
- ۳۱ اتاق فیزیکی و پنج دسته (۳/۱۷/۶/۳/۲)، نرخ ساختگی ۱۲۵۰۰۰ تومان، ظرفیت شبانه، و حفظ رزروهای قبلی از پنل مدیر مشاهده شدند. هشدار تعمیرات قبلی بعد از Migration در مرکز رزرو برطرف شد.
- Migration 20261122110000_hotel_room_maintenance_blocks: مالک اجرای همان Migration را مجاز کرد. Kilo گزارش داد اتصال Runflare PG، ۱۳۰ Migration، یک معلق، اجرای prisma migrate deploy موفق، سپس migrate status: Database schema is up to date. این گزارش اجرایی است؛ وضعیت پشتیبان/Restore کامل جمع‌آوری نشد. خود UI مرکز رزرواسیون پس از اجرا فعال شدن فرم و تقویم را نشان داد. هیچ Migration دیگری در این بسته لازم نیست.
- پذیرش واقعی نمایش: رزرو حضوری HD-E6F42A57-8CB، ۲۷–۲۸ نوامبر ۲۰۲۶، DEMO_DOUBLE-001، ۱۲۵۰۰۰ تومان، پرداخت واقعی صفر. کد رزرو و تخصیص در UI مدیر مستقیماً مشاهده شد. بعد از Refresh تقویم ۲۷ نوامبر را رزروشده و روز خروج را خالی نشان داد. رزروهای قبلی حفظ شدند. تلاش قبلی ناموفق با تاریخ اولیه و پیام کلی؛ پاسخ دقیق API در دسترس نبود، بنابراین علت قطعی خطای تاریخ تأیید نشده است. Check-in/out زنده هنوز آزمایش نشده؛ مانع توسعه نیست.
- P1A (این تغییر، ادغام شده): اشتراک تاریخ محلی پایدار ISO در UI و سرویس، اعتبارسنجی تاریخ قبل از ثبت، کنترل ۱/۷/۳۱ روز و تازه‌سازی scoped تقویم بعد از عملیات/Refresh، پیام خطای FA/EN/AR مبتنی بر allowlist، انتخاب مجدد اتاق فقط هم‌نوع، و حذف برچسب اشتباه پرداخت شبیه‌سازی‌شده موفق برای رزرو دستی پرداخت‌نشده. PR #173 Edغام شده: merge `c9d6ea2ca98bc4d2b47e74cb2fe4a75e05d5d241` (head `d88cbcc70e8f91dffdedcfee882f02f6b9e796cf`). گیت‌های CI: RunFlare TypeScript موفق، focused-regressions موفق، hotel-phase1-operational-pg موفق، request-to-reception موفق. Vercel Preview معلق است (استثنا suspended-preview).
- بعدی: P1B عملیات تراکنشی تغییر تاریخ و انتقال اتاق مقیم و تکمیل جریان پذیرش. P1C گروه/پرونده/لیست انتظار. بدون تغییر schema یا فعال کردن پرداخت واقعی در 1A.

قانون مالک: سرعت اولویت اصلی؛ هر PR کاربردی مستندات موجود را به‌روز کند. ایجنت جدید از README، ROADMAP، STATUS-AND-DECISIONS و AGENTS شروع کند. از ساخت گزارش‌ها و PRهای تکراری پرهیز شود؛ امنیت مستاجر، اطلاعات واقعی و پرداخت حفظ شوند.

<!-- DAMOON_CURRENT_REFERENCE_2026_11_23 -->
> **مرجع وضعیت اجرایی دامون — ۲۰۲۶-۱۱-۲۳:** این سند شامل شواهد تاریخی و تصمیم‌های معتبر زمان نگارش خود است. برای آخرین وضعیت Git/Runflare، وضعیت PR145، اختلاف واقعیت‌های اتاق، آخرین نقشه راه و گیت‌های انتشار به [مرجع جاری](./CURRENT-STATE-2026-11-23.md) و [نقشه راه اجرایی](./EXECUTION-ROADMAP-2026-11-23.md) رجوع کنید. تصمیم‌های مالک و گیت‌های امنیتی قدیمی با این ارجاع حذف یا لغو نشده‌اند.

# وضعیت و تصمیم‌های دامون

> یادداشت تاریخی: تصمیم‌های عمومی جدیدتر در [OWNER-DECISION-OVERRIDE-2026-11-17.md](OWNER-DECISION-OVERRIDE-2026-11-17.md) جایگزین هر بند متعارض این snapshot هستند؛ به‌ویژه ادعاهای رستوران و کافی‌شاپ.

آخرین به‌روزرسانی: ۲۰۲۶-۱۰-۲۸. مبنا: درخواست‌های مستقیم صاحب پروژه، پرسشنامه، تصاویر بازنویسی و ممیزی کد.

## تصمیم‌های قطعی محصول

- مقصد عمومی: `https://damoon-hotel.ir`؛ لندینگ باید اولین خروجی قابل مشاهده روی این دامنه باشد.
- ظاهر اختصاصی در کد؛ مستقل از قالب‌سازی و سایت‌ساز پروژه.
- فارسی و RTL در اولویت، طراحی مناسب موبایل؛ مسیر توسعه برای انگلیسی و عربی حفظ شود.
- لوگوی فعلی حفظ شود. مرجع تصویری ارسالی مبنای چیدمان است، نه سند صحت تصاویر یا متن داخل تصویر.
- تم روشن: سفید/کرم گرم، هدر سفید یا بی‌رنگ، نارنجی هرمسی برای اقدامات اصلی، سبز روشن و زنده به‌جای یشمی. تم تاریک: قهوه‌ای چوبی. کد دقیق رنگ‌ها در اجرای بصری تثبیت شود.
- شخصیت برند: گرم، صمیمی و آرام؛ تأکید بر موقعیت مکانی و مهمان‌نوازی، بدون اغراق.
- رستوران هتل آماده است و از نسخهٔ اول معرفی می‌شود. این تأیید مستقیم کاربر، برداشت قبلی از پرسشنامه مبنی بر آینده‌بودن رستوران را اصلاح می‌کند.
- کافی‌شاپ لوکس در حال تکمیل است؛ در سایت با همین وضعیت معرفی شود، بدون تاریخ افتتاح یا خدمات اختراعی.
- هتل سرویس VTour دارد؛ اتصال آن به فرانت‌اند سایت هنوز اثبات نشده است. وجود سرویس با آماده‌بودن اتصال کد یکی نیست.
- نسخهٔ نهایی مطلوب شامل رزرو مستقیم و پرداخت است؛ آماده‌بودن عملیات رزرو از وجود فرم تقویم استنباط نشود.

## آنچه در کد موجود است

مبنای ممیزی `origin/main` در SHA `c03176f2d884bc167e8544b98a941d1d633325b4` است؛ پیش از اجرا دوباره بررسی شود.

| بخش | وضعیت و حد ادعا |
| --- | --- |
| اجزای تقویم، مهمان و گالری | موجود با شواهد تست تاریخی؛ برای ظاهر جدید باید ارزیابی و آزموده شوند |
| رندر عمومی سازمان هتل | مسیر مورد اعتماد سازمان و محتوای منتشرشده در main ادغام شده |
| مدیریت محتوا | پیش‌نویس، بازبینی، انتشار، لغو انتشار و رسانه در کد موجود است |
| F5 | گزارش بعدی LIVE و موفقیت تست محیط آزمایشی، گزارش قدیمی BLOCKED را پشت سر گذاشته؛ دلیل سلامت فعلی Production نیست |
| پیش‌نمایش مفهومی | موجود؛ تصاویر مفهومی و داده‌های synthetic محتوای واقعی عمومی نیستند |
| فرانت اختصاصی مطابق مرجع جدید | لندینگ، صفحات داخلی و سه زبان روی RunFlare v45 فعال؛ D2 عمومی ۱۰۵/۱۰۵ موفق و پذیرش عمومی زبان‌ها ۱۲۷/۱۲۷ موفق |
| VTour | قرارداد نوع بخش موجود؛ پلیر، مقصد و اتصال واقعی در ممیزی پیدا نشد |
| رزرو و پرداخت دامون | زیرساخت بخشی موجود؛ عملیات واقعی دامون و پذیرش نهایی تأیید نشده |

مسیرهای کلیدی در نسخهٔ ممیزی‌شده: `components/damoon-home.tsx`، `components/published-hotel-website-page.tsx`، `lib/hotel/organization-site-public.server.ts`، `app/[locale]/[slug]/page.tsx` و `app/[locale]/dashboard/hotel-website/`.

## ادغام‌های لازم و غیرلازم

- F2 و F5 و اتصال عمومی سازمان، عمدتاً در main موجودند؛ شاخهٔ قدیمی هتل یکجا مرج نشود.
- اتصال ارائهٔ اختصاصی دامون به مسیر و دامنهٔ انتخاب‌شده، رسانه و صفحات سرویس‌ها کار جدید لازم است.
- H4.1 ترکیب پیشنهاد اتاق هنوز جداست؛ اختیاری است و مانع لندینگ نیست.
- مخزن اصلی محلی در بررسی، قدیمی و دارای تغییرات ثبت‌نشده بود. پیش از تغییر شاخه یا انتقال کد، کارهای موجود حفظ و اختلاف با مبنای جاری تعیین شود. کار تجمیع ورک‌تری‌ها ناتمام است؛ ورک‌تری جدید صرفاً برای این شروع ساخته نشود.

## محتوا و منابع

- پرسشنامهٔ محلی: `C:/Users/disso/Downloads/Damoon-Questionnaire-Typed-Updated-2026-10-10.pdf`؛ ۹ صفحه، شامل خوانش‌های نامطمئن و ارقام نیازمند تأیید.
- بازنویسی پاسخ‌ها: `photo_2026-10-27_17-52-56.jpg` و `photo_2026-10-27_17-52-46.jpg` در Downloads؛ سؤال‌های ۱۸–۲۰ و ۲۷ باید همراه PDF تطبیق داده شوند.
- تصویر مرجع فعلی: `C:/Users/disso/AppData/Local/Temp/codex-clipboard-35073af3-9340-4e09-af8f-43e387070498.png`؛ مسیر موقت است و برای اتکا درازمدت باید نسخهٔ پروژه‌ای آن حفظ شود.
- تعداد اتاق/سوئیت، ظرفیت، تاریخچه، شماره‌ها، آدرس دقیق، نرخ‌ها و سیاست‌ها تا رفع اختلاف، دادهٔ عملیاتی قطعی نیستند.
- وجود ورودی مالک به معنی آماده‌بودن همهٔ محتوای عمومی نیست. تصاویر قدیمی یا مفهومی به‌عنوان وضعیت فعلی هتل معرفی نشوند.
- جزئیات بازنویسی‌ها هنوز رونویسی قطعی کامل نیستند؛ برای پرکردن فاصله‌ها حدس زده نشود.

## دامنه و انتشار

### پیشرفت اجرای ۲۰۲۶-۱۰-۲۷

- D0 بررسی شد: مبنای کد `c03176f` در ورک‌تری موجود آکاشوز انتخاب و شاخهٔ `codex/damoon-coded-front` از آن ساخته شد؛ ورک‌تری جدید ایجاد نشد و تغییرات قبلی پوشهٔ اصلی حفظ شدند.
- فرانت مستقل بدون وابستگی جدید در `sites/damoon` شروع شده است. میزبانی مستقل ترجیح اولیه بود، اما درخواست ساخت سرویس `damoon-front` با خطای سقف دو سرویس پلن رد شد؛ سرویس تازه‌ای ساخته نشد و پلن ارتقا نیافت.
- تصمیم اجرای فعلی: بستهٔ استاتیک `/damoon-front` روی سرویس موجود بازارباز، با مسیریابی عمومی محدود به Host واقعی دامون؛ API، ورود، داشبورد و میزبان‌های دیگر از مسیر قبلی استفاده می‌کنند. این ظاهر با سایت‌ساز تولید نمی‌شود.
- دامنه در RunFlare پروژهٔ `36927`، رکورد `85480`، به سرویس `85798` و پورت ثبت‌شدهٔ `99717` متصل است؛ DNS connected، SSL Free. درخواست HTTPS روت به www و سپس مسیر قدیمی `/fa/damoon-hotel` ریدایرکت می‌شد. این مشاهده وضعیت قبل از انتشار جدید است.
- اولین تست مرورگر ۱۴ مسیر و تصاویر، تم تیره و گالری را پاس کرد؛ یک ایراد بازگرداندن فوکوس منوی موبایل پیدا و اصلاح شد. پذیرش نهایی پس از تغییرات بصری و بازآزمایی ثبت می‌شود.
- دو مرجع جدید دسکتاپ و موبایل در پوشهٔ `references/` حفظ شده‌اند؛ جزئیات چیدمان آن‌ها بر طرح عمومی اولیه اولویت دارد. پالت قابل توسعه و حالت روشن/تاریک از هم جدا هستند.
- تصاویر فعلی سایت مفهومی‌اند و با همین عنوان نمایش داده می‌شوند. هیچ خروجی آمادهٔ پلیر VTour یا لوگوی اصلی مستقل در بررسی محدود پیدا نشد؛ سرویس VTour طبق تأیید کاربر وجود دارد.
- تست کامل محلی فرانت: ۶۸ بررسی مرورگر، PASSED و exitCode=0؛ ۱۴ مسیر و aliasهای /fa، شش ترکیب پالت/حالت، ذخیره و reload، تقویم، مهمان، منو، گالری و overflow. فایل شواهد بیرون از بستهٔ سایت در `Documents/Codex/2026-10-27/damoon-browser/result.json` حفظ شده است. ایراد فوکوس منو رفع شد؛ ترتیب تصویر موبایل نیز بازبینی متمرکز دارد.
- شمارهٔ عمومی پذیرش `+98 38 3226 1988` در Waze و اعلان عمومی استخدام هتل همخوان بود؛ نشانی خیابان دوازده محرم شمالی/میدان بسیج در منابع عمومی و Master Data همخوان بود و برای تماس/مسیریابی وارد شد. این تطبیق منابع است، نه تماس آزمایشی یا تأیید دوبارهٔ مالک. جزئیات ورود ۱۴/خروج ۱۲ و امکانات منتخب از پرسشنامه گرفته شد.
- مرجع برگشت انتشار: RunFlare v40، image `609725`، مبنای `c03176f`. قبل از جایگزینی دوباره بررسی شود. درخواست ساخت سرویس اضافی نتیجهٔ موفق نداشت؛ هزینهٔ پلن ارتقا داده نشد.

در بررسی ۲۰۲۶-۱۰-۲۷، A دامنه `178.239.147.37` بود؛ ابزار وب نتوانست صفحه را باز کند. این مشاهده به‌تنهایی مقصد سرویس، TLS، وضعیت www یا سلامت سایت را اثبات نمی‌کند. اتصال دامنه، سرویس RunFlare، مسیر میزبان و گواهی باید جدا تأیید شوند. اطلاعات دسترسی در اسناد یا Git ثبت نشود.

## اجرای جاری ۲۰۲۶-۱۰-۲۸

- D2: متن صفحات خدمات و جزئیات اقامت تکمیل؛ مرورگر محلی ۴۳/۴۳ موفق. PR #39 با main `11c55c08ef426d5f7ea4f707729171c338ef7cea` ادغام شده؛ v44 image612265 فعال شد؛ پذیرش عمومی تازه ۱۰۵/۱۰۵ با exitCode=0 و cleanup=PASSED پاس شد.
- انتخاب زبان و متن انگلیسی/عربی با ۱۱۳/۱۱۳ بررسی محلی آماده و در PR #40 ادغام شد؛ v45 image612360 فعال است، پذیرش عمومی ۱۲۷/۱۲۷ با exitCode=0 موفق است.
- فعال‌سازی رزرو واقعی، تعیین نرخ و موجودی یا انتشار عکس واقعی از این مرحله استنباط نمی‌شود.

## بازطراحی ۲۰۲۶-۱۰-۲۹

ظاهر v45 توسط صاحب پروژه رد و D1 بصری بازگشایی شد. بازسازی PR #41 روی RunFlare v46، image613731 فعال است؛ ۱۸۱ بررسی محلی و ۲۰۱ بررسی عمومی موفق‌اند. گزارش `DELIVERY-2026-10-29.md` مرجع جدید این انتشار است. تأیید بصری صاحب پروژه از تست عملکرد استنباط نمی‌شود.


### DAMOON-REAL-DATA-01 — local candidate

Management source is authoritative for proposed physical-code reconciliation; historical draft IDs are hypothetical. The guarded staging importer preserves exact IRR and unresolved values, uses tenant-scoped serializable transactions and exact replay, and leaves new units and supersession as proposals. Two tariff entries cannot be represented exactly as integer TOMAN and remain inactive along with all other proposed rates. Local disposable PostgreSQL checks do not establish production state, physical-code verification or VTour-link absence. See real-data/HANDOFF.md for the next action and release restrictions.

### DAMOON-REAL-DATA-02 — Production import and public publication (2026-11-29)

The seven additive Hotel/Damoon migrations from merged main `967acbddc3f796c3034740cf43e964fab3214c8d` were applied to PostgreSQL 17 service `87429`. Prisma 6.19.3 found exactly those seven pending migrations. The ledger now has 141 rows: 137 finished successfully, 4 rolled back, 0 unfinished. Earlier counts reconciled: 134 was the total ledger row count before release; 130 was the number of successfully finished migrations. The 26 historical checksum differences were not rewritten; the live schema met the pending migrations' prerequisites. Pre-migration backup `bazarbaaz-pre-damoon-migration-20261129T150348Z.dump` (SHA-256 `33484cac5ce84049e7c70bd06f250de7627363ca801910f465bc6e1a88642255`) and post-import backup `bazarbaaz-post-import-20261129T155648Z.dump` (SHA-256 `7be2813ec13613457d59168155f0ba7a7612dbc1f0bdfb75ed1d0a720bc8e00d`) are in the existing PostgreSQL data volume; both custom-format archives passed `pg_restore --list`. They are preserved on the existing database volume; no separate backup resource was created.

The reviewed production import was applied transactionally to organization `damoon-hotel` and its matching property. Imported source records: 31/31 physical identifiers across eight categories and 8/8 tariff categories; all were newly created, with no prior imports. The exact IRR amounts remain `BigInt` source values. Room source snapshots retain unknowns and are separately stored from assignable `HotelRoom` inventory; the real property's assignable-room count remains 0 until a verified active room type defines capacity and bed rules. All imported room records remain non-bookable. Tariffs retain `pricingUnitState=UNCONFIRMED` and `transactionEligible=false`.

PR205 public assets are merged and independently visible at `https://damoon-hotel.ir/rooms`. The page renders all eight source-backed room categories, matching source identifier counts (3 single, 9 double, 8 twin, 6 triple suite, 2 quad suite, 1 quint suite, 1 royal, 1 VIP) and all eight exact printed IRR amounts. Category pages label conceptual imagery accurately, ask guests to confirm unknown capacity/amenities/availability with reception, and keep booking request-only. Printed tariffs are informational only; tax inclusion, pricing unit conditions and transaction eligibility remain unconfirmed. This public content publication is distinct from the import tables' `NOT_PUBLISHED` state and from bookability.

The migration and import did not rewrite existing demo rooms, reservations, media or VTour associations. No room-level VTour mapping was inferred. PostgreSQL credential rotation remains deferred by owner until delivery is complete; never print credentials. A Prisma advisory-lock result bug found on the first import attempt was corrected in `scripts/hotel/damoon-production-import.mjs`; that transaction failed before writes, and the subsequent corrected import created all 39 records. Focused regression coverage verifies Prisma receives a supported scalar from the lock query.

The guarded Production importer also creates deterministic internal `HotelDraftAccommodation` records for the reviewed physical codes. It copies only each source identifier, source category label and stated floor; capacity, beds, amenities and other booking-critical fields stay unset. The import refuses a same-code owner-authored or edited draft rather than overwriting it, and leaves unrelated drafts untouched. These drafts remain separate from assignable `HotelRoom` inventory and do not enable booking or public publication. Count them separately from the 31 source import rows and from the active/bookable room count.
## Published category frontend integration (PR220)

The Damoon manager workspace now edits revision-scoped localized category titles, descriptions, display order, visibility and approved category media through the existing CMS API. The public homepage, room list and detail pages consume the published projection while retaining source-backed static facts and fallback. The projection uses the accepted damoon-hotel property and the legacy damoon alias. It does not infer operational inventory or booking eligibility from editorial content. Frontend fallback remains active until the backend migration and publication/media endpoints are accepted in the controlled release.

## Hotel dashboard continuation — 2026-12-01

PR245's read-only STAFF property-selector API is merged on main at `ffcf4aac0579c1f6ee557a2283b024543c2f5520`. It serves `GET /api/organizations/{organizationId}/hotels/dashboard-properties` and revalidates the active STAFF membership, exact session organization, active HOTEL vertical, HOTEL_BOOKING capability and active properties. The response is private/no-store and explicitly labels OPERATIONS versus TRAINING; selection grants no scope. PR244's localized refresh/retry metrics UI merged at `d9cfb37ae6a5f337cc8efecc2cfbc0a87504fa18`, from `6c85e1fb91a8109061e95aada5bfdcdcf5aa2bda`; TypeScript, focused regressions, guest ownership, Hotel Phase 1 PostgreSQL and request-to-reception passed (46519822058, 46519821875, 46519821858, 46519821832, 46519821883). Vercel remains blocked as the known suspended-preview exception.

The separate STAFF overview candidate is `fbef6714dbc53e5e6d2e78c9b880d1da11ab7b9f` before this documentation update. It uses session-derived organization context, requires an explicit property selection, consumes only the existing read-only metrics API and renders no manager write controls. STAFF is not routed into manager operations; that route remains role-restricted. No cross-property aggregation or Operations/Training mixing is introduced.

Latest sanitized Production probe supplied by Agent 5 on 2026-12-01: `/api/health` returned 200 JSON with `revision:null`; an unknown `/api/...` route returned a Next 404; three `/api/hotel/v1/...` routes returned nginx/1.31.7 HTML 503. This localizes the observed failure to that request path at or before the external nginx/upstream boundary, without establishing cause or implicating the feature gate. Runflare CLI status returned 401 due to expired cached authentication; CUA initialization failed, so provider logs and authenticated deployment identity were unavailable. Exact Docker/runtime SHA remains UNVERIFIED.

## Hotel dashboard and source-review continuation — 2026-12-01

PR246's separate localized, read-only STAFF overview merged at `55cafa3ccd62e68ff737e089ab91d831945c0d29` from exact head `1aa5dcc4659510ae168cf038094c600a679d98b0`. All five applicable hosted engineering gates passed (TypeScript `46531341210`, focused regressions `46531340901`, guest ownership `46531340899`, Hotel Phase 1 PostgreSQL `46531341011`, request-to-reception `46531341013`); Vercel remains the suspended-preview exception. STAFF remains limited to server-authorized property metrics and does not receive manager write controls.

PR247's read-only manager source-review API merged at `c670d64a7a48f41d2bd7bf895241176fe0ee6989` from accepted head `cfc7bd97dd22367c0b19c0aa5048a495403f491b`. TypeScript, focused regressions, Hotel guest ownership, Hotel Phase 1 PostgreSQL and request-to-reception all passed (46534730873, 46534730809, 46534730963, 46534730824, 46534730798); Vercel remains the suspended-preview exception. The `GET /api/organizations/{organizationId}/hotels/{propertyId}/draft-accommodations/source-review` route is authenticated, manager/property scoped, read-only and private/no-store. It joins source physical records to drafts only by exact code, preserves unknowns, returns unmatched drafts separately, keeps printed IRR amounts informational with transaction state separate, and omits freeform notes, digests, photo references and contact/evidence fields.

## Approved Damoon loading experience library — 2026-12-01

The owner-supplied `Hotel-Damoon-Loading-Library-Final.zip` checksum was verified (152/152 files). PR248 exact head `0ca959692a41de665fb7449b53509d4a3937a518` merged at `e7ade6ef21c2d061c98682d49149a7e7dc2711fb`; TypeScript, public assets, focused regressions, guest ownership and request-to-reception passed (46534361212, 46534361226, 46534361419, 46534361364, 46534361302); Vercel remains suspended. H03 — Quiet Alignment — is selected for A-light, A-dark, D-light and D-dark; the other 15 models remain available in the allowlisted resolver for a future authorized configuration. Generated public assets contain 128 approved loader/still SVGs and four theme-token JSONs; unselected SVGs are not requested at initial load. Reduced-motion mode uses the matching still asset, localized FA/EN/AR wait labels are included, and the shell does not impose an artificial delay. Local focused integration/browser acceptance passed 17/17. Four comparable local pre-hydration captures are available under `docs/hotel/damoon/loading-experience/owner-comparison/`. No persistent manager settings UI is included because no Hotel/property-scoped storage contract exists. Final visual acceptance remains with the owner; Agent 5 retains merge and Production authority.

## Manager source-review UI — 2026-12-01

PR249 merged at `f58386292ea78cd20bfa83cf5ac0690059f4afe8` from accepted head `bdb37f4e4bc02ed6a4eb43c35fd5c997adb46c82`. It extends the existing manager draft-accommodation panel: source review loads only after expansion, verifies exact organization/property scope, localizes FA/EN/AR, distinguishes source observations from operational status, and exposes no source-review mutation. Focused UI render plus draft API regressions passed 14/14; scoped ESLint and full TypeScript passed. Exact-head hosted TypeScript, focused regressions, guest ownership, Hotel Phase 1 PostgreSQL and request-to-reception passed (46540210627, 46540210619, 46540210618, 46540210596, 46540210623); Vercel remains the suspended-preview exception. This work does not promote rooms, publish tariffs or enable booking.

Agent 5's post-PR248 check found both `damoon-hotel.ir` hosts still serving pre-PR248 release-manifest/theme hashes; A-light H03 loader and still URLs returned 404. Loading-library static propagation is not verified, and the result does not identify a Docker/runtime revision. The CMS public API still returns nginx HTML 503; no cause or feature-gate attribution is established. Exact Docker/runtime SHA remains UNVERIFIED.

## Shared Hotel dashboard property selector — 2026-12-01

PR251 merged at `5f6cae8a0fa9d98943d8955be6a86a0c7e08d4bc` from exact head `bbfb2ec561b267fbf575aa97bd270d9878cb0241`. It extends `GET /api/organizations/{id}/hotels/dashboard-properties` as a shared read-only organization/property selector for ADMIN, MANAGER, STAFF and SUPER_ADMIN. Tenant users require active matching membership; SUPER_ADMIN must request one explicit organization. Managers/admins/platform admins require an active HOTEL_BOOKING or HOTEL_WEBSITE capability; STAFF remains HOTEL_BOOKING-only. The response carries organization/property display names, timezone, effective role, enabled capabilities, Operations/Training and classification provenance. Only active properties are returned. The current TRAINING classification uses the existing Damoon demo marker; other properties are labeled OPERATIONS with `ACTIVE_PROPERTY_DEFAULT`, not inferred from display names. This DTO grants no writes and does not change existing route authorization. Focused selector tests pass 5/5, scoped ESLint and diff validation pass. All five applicable exact-head checks passed: TypeScript `46547241478`, focused regressions `46547241666`, guest ownership `46547241442`, Hotel Phase 1 PostgreSQL `46547241398`, request-to-reception `46547241506`; Vercel remains suspended. PR250 canonical status merge `afe1dc31c7799ab783e4e713d7aa6f7711b96f5b` preceded PR251.

## Targeted CMS ingress comparison — 2026-12-01

At 2026-12-01 01:13 UTC, unauthenticated GETs on `damoon-hotel.ir` to the health route returned 200 JSON; the Hotel dashboard-property selector, organization website API and a property dashboard API returned 401 JSON from application authorization; `/api/hotel/v1/properties/damoon-hotel` returned 503 `text/html` with `Server: nginx/1.31.7`. The public Hotel route source returns application JSON for gate and service failures. This establishes that the observed failure is specific to the `/api/hotel/v1` ingress/upstream path relative to the tested organization APIs. It does not identify which proxy layer is responsible or the cause. The RunFlare CLI’s cached authentication was expired during this check, so no remote service logs or active Docker SHA were verified. Do not attribute the failure to the publication feature gate; no Production content writes or configuration changes were made.
