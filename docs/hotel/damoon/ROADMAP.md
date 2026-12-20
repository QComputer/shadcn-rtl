## Current phase — 2026-12-20

PR #351 merged at `d35bd0c235732e3f668f2c47daaea74dd3970c29`. Hotel Booking PRs 1–3 and the scoped multi-room activation correction are merged. The remaining amenity correction requires release and live verification. See [current Hotel status](STATUS-AND-DECISIONS.md) and [canonical status](../../AI_HANDOFF_CURRENT_STATE.md) for evidence and gates.

Retail/Shop follows the Hotel rollout. Keep Housekeeping deferred and preserve the historical Hotel decisions below as dated checkpoints.

## Damoon public media — PR #346 closed (2026-12-19)

PR #346 merged at `7cfda26338a26d6f6a9821b471ee8578f35bfdf1`. Production browser checks confirmed gallery order and image loading, the first four homepage slides, responsive hero selection and gallery metadata in the viewer. Deployed asset hashes match the approved manifest. Health and deep database connectivity passed. The exact runtime SHA is unavailable. Dashboard verification requires an authorized session; external tour playback remains unverified. No production mutation or deployment was performed.

## Owner priority — Damoon Operational PMS V1 (2026-12-05)

Damoon PMS V1 passed operational acceptance on Runflare. [PR315](https://github.com/QComputer/shadcn-rtl/pull/315) restored staff sign-in with explicit Hotel Damoon reception scope, and [PR316](https://github.com/QComputer/shadcn-rtl/pull/316) enabled Manager settlement for operational Training reservations. The live synthetic reservation was settled and checked out. See [canonical evidence](../../AI_HANDOFF_CURRENT_STATE.md). Manager decisions on occupancy, tariffs, policies and media remain open. Preserve the 31 source-backed drafts and keep unresolved rooms non-bookable and public booking inactive.

<!-- BB-HOTEL-FIRST-20261130:START -->
> **Current focus — 2026-12-02 (Hotel First).** Accommodation Management remains code-complete; its Production migrations and manager review remain pending as recorded in [canonical status](../../AI_HANDOFF_CURRENT_STATE.md). Guest Dashboard V1 runtime acceptance merged as PR281 at `87d0c36ba29ae3a138b12d6633101a75f098423f`; isolated PostgreSQL/browser acceptance and applicable hosted engineering checks passed, with only the known suspended Vercel Preview exception. Coordinate the next bounded milestone for integrated accommodation discovery, explainable recommendations and the guest-first reservation journey with Agent 9. Reuse the existing availability, quote, hold, reservation and recommendation engines. No Housekeeping work is authorized.
<!-- BB-HOTEL-FIRST-20261130:END -->

## Unified Accommodation Management — code milestone closed (2026-12-01)

PR268/269 deliver separate property-scoped Unit Types, Units, Rates and Inventory workspaces. The Units workspace lists source drafts and finalized physical units with orthogonal kind/review/activity/operational/archive filters and bounded cursor pages; finalized source drafts project into their unit row rather than appear twice. Managers can review only eligible source-backed values. Supported bed values are validated before mapping. Capacity, beds and amenities are set on the unit type and inherited by each physical unit; use separate unit types when operational characteristics differ. Finalization preserves source provenance and creates an `OUT_OF_SERVICE` unit. A separate versioned manager review is required to enter `IN_SERVICE`; reservation protections and activation gates remain authoritative.

PR255 migration `20261201120000_hotel_draft_source_field_review` and PR268 migration `20261201150000_hotel_accommodation_management_contract` remain pending Production. Provider metadata reconciles the internal application host with database service `87429` and its external endpoint; sanitized connection metadata matches the configured database and user. The external PostgreSQL endpoint declined TLS; the available URI names `postgres`, whose privileges are unverified, and no dedicated read-only credential was supplied. No SQL was run. Obtain a provider-supported TLS certificate-verified endpoint and dedicated read-only role/URI, then run the existing read-only ledger/schema preflight and apply PR255 followed by PR268 through the approved recovery procedure. Reuse accepted backup/restore/lineage and compatibility evidence. Verify postflight and exact application revision, then complete authorized manager B003 review acceptance. No rates, inventory, publication, booking or payment activation.

## Next owner-directed product focus
The owner directed Hotel Guest Experience and the Guest/Customer Dashboard after Accommodation Management closure. Guest Dashboard V1 is integrated and merged; PR281 adds authoritative stay lifecycle phases, channel-independent permanent ownership projection and REQUEST_ONLY ownership coverage. Local service and browser acceptance passed, as did applicable hosted engineering checks. Next, coordinate and bound integrated accommodation discovery, explainable recommendations and the guest-first reservation journey, reusing existing customer identity, availability, quote, hold, reservation, recommendation, payment, notification and PWA infrastructure. Do not begin Housekeeping unless the owner explicitly authorizes it.

## Hotel Management Dashboard — approved next frontend phase (2026-11-30)

Reuse the existing Bazarbaaz dashboard; do not build a parallel admin app. Resolve each surface from active membership and selected organization, organization vertical, active capability set, effective role/permissions and server-authorized property scope. Never hardcode Damoon user, organization or property identifiers. Preserve all common organization settings and enabled hybrid SHOP/APPOINTMENT features. Hide irrelevant controls only when the capability is truly inactive; navigation does not grant backend authorization.

Information architecture should compose existing authorized surfaces: overview/readiness; reception/reservations; accommodations/rooms/inventory; tariffs/payments/reports; guests; website/CMS/media/VTour; organization administration; personal account; and a clearly isolated demo/training environment. Reuse APIs/components and avoid duplicating business logic or inventing features to fill menus.

### Dashboard scope and overview API contract

Keep the existing `/api/dashboard` envelope for general dashboard data; add a server-derived Hotel scope context rather than trusting client-provided organization/property IDs. The contract should express `scope.state` (`ACTIVE_ORGANIZATION` or `NO_ACTIVE_ORGANIZATION`), `organizationVertical`, additive `activeCapabilities`, `effectiveRole`, `accessibleProperties`, `selectedProperty`, and explicit `isDemoScope`. For SUPER_ADMIN, distinguish global administration from a tenant/property view and require explicit selection before showing tenant metrics. Do not choose an arbitrary first membership when a user has multiple memberships; the selected organization must be an authorized active membership.

Represent each dashboard metric as a discriminated available/unavailable value, e.g. `{key, state: AVAILABLE, value}` or `{key, state: UNAVAILABLE, reason}`. Exact zero is a valid available value; absent/unconfigured data must remain unavailable. Derive summaries only after the selected property has been authorized on the server. Reuse `listHotelOperationsOrganizations`, `HotelManagementService.authorizeOperations`, current occupancy/readiness and CMS contracts; do not treat navigation policy as API authorization. Preserve additive hybrid capabilities and common organization settings independent from Hotel business-surface filtering. Required tests include ambiguous/no selected membership, role/property scoping, SUPER_ADMIN global-versus-tenant scope, demo exclusion, hybrid capability composition, existing organization settings access and unavailable-versus-zero metrics.

The setup overview should show verified source-record coverage, incomplete fields, inventory readiness, tariff readiness, CMS publication readiness, media coverage and actionable work. The operational overview can show arrivals/departures, occupied/available rooms, reception/reservation/payment exceptions, calendar and reports only when the selected property data is authorized and available. Represent an unavailable or unconfigured metric as unavailable, not zero. Never combine demo metrics, inventory or finances with real operations.

### Property-scoped dashboard metrics API

Initial route: `GET /api/organizations/{id}/hotels/{propertyId}/dashboard`. The authenticated session and live membership/capability/property rows are authoritative; path identifiers select a scope but never grant it. Tenant roles are confined to the active session organization and their active membership. `SUPER_ADMIN` must select exactly one active Hotel organization and property; no default first organization/property or cross-property totals. Return the effective database role, active enabled capability keys, Hotel vertical, selected organization/property labels, property IANA time zone, property-local Gregorian `businessDate`, and explicit `OPERATIONS` versus `TRAINING` context. The existing recognized demo marker supplies the current training classification; generic property-environment modeling remains future work if additional training environments are introduced.

Metric definitions and units are fixed: `arrivals` is the count of `CONFIRMED` reservations whose property-local `checkIn` date equals business date (`RESERVATIONS`); `departures` is the count of `CHECKED_IN` reservations whose exclusive `checkOut` date equals business date (`RESERVATIONS`); `inHouse` sums stored `adults + children` only for `CHECKED_IN` reservations where `checkIn <= businessDate < checkOut` (`GUESTS`), and is unavailable if any included occupant count is null; `outOfService` sums date-specific `HotelInventory.outOfService` across active room types for business date (`ROOMS`) and is unavailable if there are no active types or any active type lacks that date's inventory row. `AVAILABLE` includes value, unit, source and business-date `asOf`; value 0 is a real zero. `UNAVAILABLE` carries a reason and unit; it is never coerced to zero. The first endpoint does not claim audited in-person headcounts, generalized training classification or non-PMS metrics.

Reception priorities from B003 are arrivals, departures, in-house, then out-of-service. Requested reports include occupancy, daily/monthly revenue, average rate, booking channel, collections, cancellations and shift performance; show each unavailable until a scoped source exists. Reception intake preferences include in-person, phone, messaging and corporate channels; website is only a candidate, and fixed-rate/post-create-edit preferences do not bypass operational authorization. SMS/tracking consent and sender, identity method, room-recommendation rules and online payment remain unresolved or gated; never auto-book or activate payment from questionnaire preferences. The current backend slice prepares manager-reviewed exact-source adult and explicit-child draft candidates without deriving beds or maximum occupancy; no candidate becomes operationally verified until separately confirmed and accepted under existing PMS gates.

Reorganize the current PMS/CMS into focused workflows without changing backend ownership: request coordination, confirmed reservations and payments remain distinct; reuse reception, lifecycle, occupancy, groups, waitlist, guest profiles, stay actions and the revision-scoped CMS editor. No Housekeeping. The ChatGPT supervisor owns complete questionnaire transcription, technical/physical row reconciliation, tariff extraction and structured source preparation; Agent 5 maps a delivered validated package into the existing forms without asking managers to repeat supplied facts or promoting unknown values.

## Current owner priority — Website, VTour and guest experience (2026-11-29)

This phase is the owner-directed diversion before Housekeeping. Prioritize the public Website, VTour, branding and multilingual guest UX; do not begin Housekeeping. PR209 established the blocking generated public-asset gate. PR211 and PR212 provide distinct room detail and homepage category experiences with exact source tariff information. Coordinate the public CMS projection with Agent 5 against its revision-scoped category media contract, keeping approved editorial content separate from physical inventory and booking eligibility. Use the existing site, design system, request-only booking flow and four verified tours; do not introduce another frontend or booking architecture. The official logo package is owner-approved; see [Branding and Design System](BRANDING-AND-DESIGN-SYSTEM.md). Current photography and unlinked VTour assets remain pending; keep conceptual media disclosures until approved assets arrive.

Delivery status (2026-11-30): PR218, PR220, restoration PR223, A/D refinement PR224, responsive category media PR225, property media PR227, Round03 PR234 and homepage gallery PR230 are merged. PR230 exact head `6e42e4b5e38872354719db468b9d357785981cbd` passed all five applicable hosted checks and merged at `2c19b75ea0629e89593c8b16b8c980ad85eefcc5`; integrated physical mobile taps passed. PR236 property navigation merged at `752255246fa86c2f6d20e75363c05fc75c38b668`. The RunFlare build for PR230 succeeded, but its “Reverting Commit” text does not prove a Git revert or runtime activation. Public CMS API reads returned HTML 503, unlike route-handler JSON errors. Exact response layer and Docker revision remain unverified. Keep CMS static fallback, approved source facts, request-only booking and conceptual-media disclosures. PR221 older head is superseded for integration; management still selects A or D.

## RunFlare build follow-ups (owner-supplied evidence, 2026-11-30)

The provider build for `2c19b75ea0629e89593c8b16b8c980ad85eefcc5` passed TypeScript, Prisma generation, Next production build and Docker push; static generation completed 364/364. The image was 1871.35 MB. The dependency scan reported 34 High, 33 Medium and 7 Low vulnerabilities. The build also logged a Turbopack filesystem tracing warning at `lib/hotel/offline-payments/receipt-storage.server.ts:77`. Track these follow-ups without delaying active dashboard delivery:

1. Triage dependency findings by production/development dependency, vulnerable execution path, exploitability and safe upgrade options; fix genuinely exploitable High findings first. Do not blanket-upgrade or suppress scanner output.
2. Investigate the receipt-storage tracing warning while retaining root containment, symlink defenses, tenant scoping and receipt authorization.
3. Inspect image layers and build/deploy inputs to reduce size and time using existing infrastructure; do not add services solely for optimization.
4. Separately verify active runtime identity and live assets. The report's leading “Reverting Commit” label is not evidence of a source revert or completed runtime activation.

PR230 is now merged at `2c19b75ea0629e89593c8b16b8c980ad85eefcc5` from exact head `6e42e4b5e38872354719db468b9d357785981cbd`; its five applicable hosted checks passed, and Agent 4's integrated physical mobile carousel tap checks apply. PR236 is merged at `752255246fa86c2f6d20e75363c05fc75c38b668`. The owner supplied a successful RunFlare build log for PR230's merge: TypeScript, Prisma generation, Next production build, static generation (364/364) and image push passed; scan reported 34 High, 33 Medium and 7 Low, image size 1871.35 MB, plus a Turbopack tracing warning at `receipt-storage.server.ts:77`. The provider's “Reverting Commit” label is ambiguous, not proof of Git revert or live runtime activation. Track dependency exploitability/upgrade triage, the filesystem tracing warning under existing path/symlink/tenant/receipt safeguards, and image/build efficiency. No blind upgrades or warning suppression.

Questionnaire B002 historical mapping remains preserved; B003 is now the validated latest extraction checkpoint. Its coverage and safe-mapping status are summarized in the canonical handoff and questionnaire registry. Keep original values private, preserve the 31 source drafts and nine legacy drafts, and do not write/promote based solely on source transcription. See the status section above for B003 integrity, crosswalk and activation boundaries.

Published CMS media follow-up (2026-11-30): approved property `HERO_DESKTOP`/`HERO_MOBILE` media now updates the homepage hero responsively, and approved property gallery media replaces the conceptual gallery in that publication. Approved category `HERO_MOBILE` associations supply a phone-sized `<picture>` source when the same publication also supplies a desktop/gallery image. Localized alt text follows the selected responsive image; alt text is not promoted into invented captions. Missing editorial media retains the source-backed static image and conceptual disclosure. Focused browser acceptance exercises property and category media from synthetic published payloads at mobile and desktop widths; the checked-in public bundle and release manifest are regenerated with the source.

Homepage published-gallery follow-up (2026-11-30): use the same approved property `GALLERY` items in the existing lobby carousel and homepage gallery teaser. The carousel preserves ordering and localized alt text; the static conceptual slides remain the fallback when a published gallery is absent. Acceptance uses a synthetic publication and does not create captions or room-tour associations. PR230 is merged; the owner-supplied successful build is not by itself runtime activation proof. Keep production asset/runtime verification pending.

Owner brand decision (2026-11-29): the supplied `Hotel-Damoon-AD-Hermes (1).zip` logo and corresponding A/D Hermes light/dark variants are officially approved and used verbatim. Brand A (Heritage) and Brand D (Premium Minimal) are approved for parallel implementation; final selection is pending Hotel management review. The implementation is PR [#216](https://github.com/QComputer/shadcn-rtl/pull/216), stacked on PR #214. Details and implementation status are in [Branding and Design System](BRANDING-AND-DESIGN-SYSTEM.md).

Navigation refinements in PR213/PR214 preserve the selected dates and party through desktop/mobile navigation, brand-home and accommodation breadcrumbs, using the existing stay-selection helper. This does not change booking, payment or inventory behavior.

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

> **پیشنهاد اجرایی 1C-A (در انتظار CI):** جست‌وجوی نام مهمان/همراه/کد رزرو/اتاق در داده‌های بارگذاری‌شده، پرونده مهمانان همان رزرو به‌صورت خواندنی، تاریخچه محدود رخدادها و عدم مراجعه رزرو دستی پرداخت‌نشده پس از روز ورود. این بسته تکمیل کل 1C نیست. موارد باقیمانده: پذیرش و خروج زودهنگام، انتخابگر کامل شمسی، جست‌وجوی سراسری، پرونده مستقل مهمان، رزرو گروهی و لیست انتظار. توقف مالک پیش از Housekeeping برقرار است.

> **به‌روزرسانی 1B:** PR173 ادغام‌شده؛ تغییر تاریخ رزرو دستی پرداخت‌نشده با پیش‌نمایش مبلغ و کنترل نسخه، انتقال اتاق مقیم هم‌نوع و حفظ نرخ شب‌های مشترک در این بسته پیشنهاد اجرایی/کد آماده CI است. تسویه تغییر رزرو پرداخت‌دار در مرحله مالی؛ عدم مراجعه، پذیرش/خروج زودهنگام و تکمیل انتخاب‌گر جلالی هنوز باز. مرحله بعد تکمیل PMS Professional/1C، سپس توقف الزامی قبل از Housekeeping و دریافت فاز انحرافی مالک.

# نقشه راه جاری محصول هتلداری بازارباز — ۲۰۲۶-۱۱-۲۶

این بخش مسیر جاری را تعیین می‌کند؛ بخش‌های قدیمی سند تاریخچه هستند. دامون نمونه اول محصول چندمستاجری هتلداری است. اولویت مالک: سرعت توسعه، بسته‌های منسجم، تست مرتبط، مستندات به‌روز در همان PR، و عدم توقف بابت ایرادهای غیرمسدودکننده. فازها ترتیب پیشنهادی مصوب شروع توسعه‌اند؛ وجود زیرساخت قبلی ابتدا از سورس بررسی شود.

| فاز | خروجی اصلی | وضعیت / اقدام بعد |
|---|---|---|
| 0 — PMS نمایشی | رزرو آنلاین و حضوری نمایشی، ۳۱ اتاق، نرخ، تخصیص و تقویم | هسته نمایشی آماده و مشاهده‌شده؛ ثبت ورود/خروج زنده هنوز اثبات نشده |
| 1A — PMS Professional | تقویم ۱/۷/۳۱ روزه، تازه‌سازی پس از عملیات، تاریخ محلی، خطا و انتخاب اتاق صحیح، تفکیک پرداخت دستی نمایشی | تغییرات این PR؛ وضعیت CI/Merge/Live از PR و Git بررسی شود |
| 1B — PMS Professional | تغییر تاریخ، تمدید/کوتاه‌کردن، انتقال اتاق مهمان مقیم، قیمت و ظرفیت تراکنشی، پذیرش/خروج و عدم مراجعه | بسته بعدی؛ از قراردادهای موجود رزرو/شب/موجودی استفاده شود |
| 1C — PMS Professional | رزرو گروهی، پرونده مهمان و همراهان، جست‌وجوی تکمیلی، لیست انتظار، تاریخچه | پس از 1B |
| توقف مالک / فاز انحرافی | توقف قطعی پس از PMS Professional و قبل از Housekeeping؛ شرح فاز با مالک | هنوز تعریف نشده؛ بدون اجازه شروع Housekeeping ممنوع |
| 2 — Housekeeping | وضعیت نظافت، وظایف، بازرسی، تعمیرات و آماده‌سازی اتاق | فقط پس از پایان فاز انحرافی و اجازه صریح مالک |
| 3 — Finance | Guest Folio، صندوق، خدمات، پرداخت و تسویه، صورت‌حساب | بازاستفاده از قرارداد مالی بازارباز؛ پول واقعی نیازمند مجوز عملیاتی |
| 4 — Smart Booking | پیشنهاد اتاق بر مبنای گروه/سن، ترکیب اتاق، نرخ فصلی/پویا، جایگزین، فروش مکمل | بعد از ظرفیت و مالی؛ داده واقعی با تأیید مالک |
| 5 — Website & VTour | تکمیل هویت بصری، FA/EN/AR، عکس و اطلاعات واقعی، ANDARAMA، نقشه و SEO | مسیر رسانه/محتوا می‌تواند موازی پیش برود |
| 6 — Guest PWA | PWA مستقل برند، رزرو/پیش‌پذیرش/درخواست خدمت، سوابق | مستقل برای هر سازمان/دامنه |
| 7 — CRM & Loyalty | پروفایل و سوابق، امتیاز، پیشنهادها، کمپین و بازخورد | بازاستفاده از باشگاه مشترک بازارباز |
| 8 — BI | Occupancy، ADR، RevPAR، درآمد، عملکرد و پیش‌بینی | داده واقعی و تعریف شاخص‌ها |
| 9 — AI | دستیار مهمان و مدیر، پیشنهاد اتاق، تحلیل و رزرو گفت‌وگومحور | بعد از قراردادهای عملیاتی پایدار؛ نظارت انسانی |
| 10 — Commercial | راه‌اندازی هتل جدید، برند/دامنه، نقش‌ها، OTA/Channel Manager، زنجیره هتل‌ها | بدون hardcode دامون، اتصال کانال فقط با API و مجوز معتبر |

**اقدام بعد از این PR:** 1B؛ بدون بازسازی کاتالوگ، تکرار Migration یا تست‌های موفق قبلی. تغییر تاریخ/اتاق باید اتمیک، scoped به سازمان و ملک، با کنترل نگه‌داشت/تعمیرات/شب‌ها و نرخ باشد. تقویم ۳۱ روزه در 1A بازه متحرک ۳۱ روزه است، نه تقویم ماه شمسی کامل. انتخاب‌گر کامل جلالی و انتقال اتاق مقیم در بسته بعدی باقی می‌مانند.

<!-- DAMOON_CURRENT_REFERENCE_2026_11_23 -->
> **مرجع وضعیت اجرایی دامون — ۲۰۲۶-۱۱-۲۳:** این سند شامل شواهد تاریخی و تصمیم‌های معتبر زمان نگارش خود است. برای آخرین وضعیت Git/Runflare، وضعیت PR145، اختلاف واقعیت‌های اتاق، آخرین نقشه راه و گیت‌های انتشار به [مرجع جاری](./CURRENT-STATE-2026-11-23.md) و [نقشه راه اجرایی](./EXECUTION-ROADMAP-2026-11-23.md) رجوع کنید. تصمیم‌های مالک و گیت‌های امنیتی قدیمی با این ارجاع حذف یا لغو نشده‌اند.

# نقشهٔ راه سایت اختصاصی دامون

تاریخ مبنا: ۲۰۲۶-۱۰-۲۷؛ آخرین پیشرفت ۲۰۲۶-۱۰-۲۹. D0 انجام شده، D1 و ساختار صفحات D2 منتشر شده‌اند؛ v44 با محتوای صفحات داخلی فعال و پذیرش عمومی ۱۰۵/۱۰۵ پاس شده است. نسخهٔ سه‌زبانهٔ v45 نیز فعال شده و پذیرش عمومی زبان‌ها با ۱۲۷/۱۲۷ موفق است. اتصال واقعی VTour و عملیات رزرو هنوز کامل نشده است.

## P0 جاری — بازیابی خرابی متن فارسی/عربی

`HOTEL-DAMOON-P0` به‌عنوان ایراد مستقل فرانت‌اند ثبت شده است. متن فارسی صفحهٔ زنده در بخش‌های منو، هیرو، دکمه‌ها و توضیحات خراب نمایش می‌شود؛ عنوان هتل خواناست. بررسی اولیه صفحهٔ زنده را با UTF-8 و فونت بارگذاری‌شده تأیید می‌کند. متن‌های آسیب‌دیده از `sites/damoon/app.js` و فایل عمومی بازگردانده شده‌اند؛ منبع خرابی در متن ثبت‌شده بوده و تولیدکننده فقط آن را کپی می‌کرده است. آزمون مانع تولید دارایی خراب اضافه شده و آزمون‌های دارایی، پذیرش چندزبانه و چیدمان رومیزی/موبایل در Chromium محلی انجام شده‌اند؛ انتشار و بررسی Runflare باقی است. جزئیات، چک‌لیست و معیار انتشار در [پروندهٔ HOTEL-DAMOON-P0](./HOTEL-DAMOON-P0-MOJIBAKE-RECOVERY.md) آمده است. این مورد به رزرو، پرداخت یا فعال‌سازی عملیاتی هتل دست نمی‌زند.

## D0 — مبنای تمیز و قابل بازیابی

- [x] ثبت خواسته‌ها، منابع، وضعیت کد و تفکیک شواهد تاریخی از وضعیت عمومی.
- [x] بازبینی HEAD و وضعیت Git؛ تغییرات قبلی حفظ و ورک‌تری موجود برای یکپارچه‌سازی انتخاب شد.
- [x] مبنای `c03176f` و شاخهٔ `codex/damoon-coded-front` تعیین شد.
- [x] حدود ۳٫۱ گیگابایت فضای آزاد دیده شد؛ فرانت جدید نصب وابستگی لازم ندارد. پاک‌سازی کلی ورک‌تری‌ها انجام‌شده فرض نشد.
- [x] ارائهٔ اختصاصی استاتیک در سرویس فعلی انتخاب شد؛ سقف سرویس پلن مانع سرویس جداست. محتوای این فرانت از فایل‌های اختصاصی است و به انتشار CMS وابسته نیست؛ اتصال دادهٔ واقعی در مراحل بعد انجام می‌شود.
- [x] سرویس، اتصال دامنه و پاسخ HTTPS قبلی ثبت شد؛ مسیر بازگشت، نسخهٔ فعال قبلی سرویس خواهد بود.
- [x] دارایی‌ها فهرست شد؛ تصاویر مفهومی از تصاویر واقعی/مرجع و اسکن خام VTour جدا شدند. آماده‌بودن دارایی نهایی ادعا نشده است.

خروجی: مبنای قابل بازیابی، محدودهٔ فایل‌ها و مقصد انتشار مشخص. این مرحله نباید به بازنویسی تاریخچه یا حذف کارهای قدیمی تبدیل شود.

## D1 — لندینگ اختصاصی؛ اولین خروجی روی damoon-hotel.ir

پیشرفت اجرای ۲۰۲۶-۱۰-۲۸: ساخت لندینگ و اسکلت ۱۴ مسیر انجام شده؛ ۶۸ بررسی مرورگر محلی و بررسی متمرکز اصلاح موبایل پاس شده است. PR #37 ادغام و v42 فعال شد. بررسی عمومی ۷۸ مورد پاس و پنج اختلاف metadata هش داشت؛ عیب ریدایرکت مسیر قدیمی نیز جدا پیدا شد. PR #38 با تست محدود ۴/۴ و TypeScript موفق ادغام شده و v43 فعال شد؛ پذیرش متمرکز رفع ریدایرکت و manifest با ۳۴/۳۴ بررسی موفق ثبت شده است. پذیرش رزرو واقعی و رسانهٔ نهایی هنوز انجام نشده است.

- هدر، لوگو، منوی کوتاه و نسخهٔ موبایل؛ فارسی و RTL.
- هیرو مطابق مرجع: نمای هتل، معرفی کوتاه، اقدام رزرو/تماس.
- معرفی اتاق‌ها و سوئیت‌ها، معرفی هتل و گالری با دارایی‌های معتبر.
- معرفی رستوران آماده و کافی‌شاپ «در حال تکمیل».
- ورودی تور مجازی؛ اگر مقصد هنوز دریافت/تأیید نشده، کنترل نمایشی به لینک خراب تبدیل نشود.
- موقعیت، تماس و فوتر مختصر؛ لینک‌های منو تا آماده‌شدن صفحه می‌توانند به بخش واقعی همان لندینگ برسند.
- تم روشن و تاریک طبق تصمیم‌های ثبت‌شده؛ رنگ، تایپوگرافی و فاصله‌ها با مرجع بازبینی شوند.
- تقویم و مهمان فقط در صورت داشتن مسیر مفید واقعی فعال شوند. قبل از اتصال رزرو، تماس/درخواست رزرو معتبر اقدام اصلی باشد؛ موجودی و قیمت مصنوعی نشان داده نشود.

پذیرش: مرورگر واقعی در موبایل و دسکتاپ، بدون overflow یا خطای runtime؛ منو/تم/لینک‌ها کار کنند، تصویر و فونت بارگذاری شوند، روت دامنه و HTTPS درست باشند. بررسی کد، typecheck و build متناسب با محل اجرا پاس شوند. SHA و شناسهٔ انتشار و مسیر بازگشت ثبت شوند. تا آماده‌شدن محتوای عمومی و تصمیم indexing، noindex حفظ شود.

## D2 — صفحات محتوایی و سرویس‌ها

پیشرفت D2 در ۲۰۲۶-۱۰-۲۸: محتوای فارسی صفحات داخلی و چهار صفحهٔ جزئیات اقامت تکمیل شد؛ اطلاعات تماس در فوتر قابل استفاده است. پذیرش مرورگر محلی ۴۳/۴۳ با exitCode=0 پاس شد. PR #39 ادغام و RunFlare v44 با مبنای `11c55c08` فعال شد؛ پذیرش عمومی تازه با ۱۰۵/۱۰۵، exitCode=0 و cleanup=PASSED موفق بود. نتیجهٔ ناموفق هنگام rollout جدا حفظ شده است. مسیرهای جدول زیر در فرانت فعلی پیاده شده‌اند؛ اتصال به موجودی، رسانهٔ واقعی و رزرو قطعی هنوز انجام نشده است.

| صفحه | مسیر پیشنهادی | اتصال/دادهٔ لازم |
| --- | --- | --- |
| اتاق‌ها | `/rooms` | انواع واقعی و تصاویر |
| جزئیات اتاق | `/rooms/{slug}` | ظرفیت، تخت، امکانات اختصاصی، گالری و سیاست |
| رستوران | `/restaurant` | معرفی، تصاویر، ساعت و مسیر منوی واقعی در صورت وجود |
| کافی‌شاپ | `/cafe` | وضعیت در حال تکمیل؛ سپس محتوای افتتاح |
| امکانات | `/facilities` | فهرست تفکیک‌شدهٔ عمومی و مختص واحد |
| گالری | `/gallery` | تصاویر وضعیت فعلی و متن جایگزین |
| درباره | `/about` | روایت تأییدشده؛ بدون تاریخچهٔ حدسی |
| تماس و دسترسی | `/contact` | تماس، مختصات، مسیر و اطلاعات تأییدشده |
| قوانین و حریم خصوصی | `/policies` | سیاست واقعی اقامت و داده |

پذیرش: تمام مقصدهای هدر/فوتر/کارت‌ها واقعی، breadcrumb و metadata درست، بازشدن مستقیم و reload مسیرها موفق، بدون لینک بن‌بست.

## D3 — اتصال واقعی VTour

- کشف پروژه/خروجی موجود VTour و نشانی معتبر تورهای دامون؛ ساخت دوبارهٔ سرویس فرض نشود.
- تعیین پلیر/iframe/link و مجوز دامنه، CSP، تمام‌صفحه، موبایل و بارگذاری تنبل.
- اتصال لابی، ورودی و انواع اتاق به تور متناظر در حد محتوای موجود.
- مسیر پیشنهادی `/virtual-tour`، به‌علاوهٔ ورودی از هیرو/گالری/اتاق‌ها.

پذیرش: تور واقعی روی دامنهٔ نهایی باز شود، کنترل‌ها و خروج/بازگشت در موبایل کار کنند، خطای شبکه حالت قابل فهم داشته باشد. وجود قرارداد VTOUR در کد، پذیرش این مرحله نیست. اگر نشانی آماده باشد، ورودی مفید آن می‌تواند در D1 تحویل شود.

## D4 — رزرو مستقیم و عملیات هتل

- تطبیق تعداد فیزیکی واحدها، ظرفیت/کودک/تخت اضافه، نرخ، موجودی و لغو با پاسخ مالک.
- بررسی سازگاری runtime/دیتابیس و capability موجود، سپس اتصال جست‌وجو، قیمت‌گذاری، رزرو و پرداخت در برش‌های مستقل.
- تکمیل تأیید رزرو، پیگیری، لغو و پیام‌های موردنیاز.

پذیرش: تست واقعی جریان ورودی تا ذخیره و بازخوانی، جداسازی سازمان، جلوگیری از رزرو بیش‌ازظرفیت و بازپخش پرداخت؛ شواهد local/staging/Production جدا ثبت شوند. هیچ عملیات واقعی از پاس‌شدن تست UI استنباط نشود.

## D5 — تکمیل انتشار

پیشرفت محلی ۲۰۲۶-۱۰-۲۸: رابط فارسی/انگلیسی/عربی و انتخاب زبان با حفظ صفحه و query آماده شد. ۱۱۳/۱۱۳ بررسی مرورگر در ۱۴ مسیر و سه زبان پاس شد؛ چیدمان انگلیسی در عرض تبلت اصلاح شد. PR #40 با main `96ee12ecaf49feab94d16039a826ba7b67fad0a4` ادغام و v45 image612360 فعال شده است؛ پذیرش عمومی ۱۲۷/۱۲۷ با exitCode=0 موفق است؛ cleanup در harness زبان‌ها NOT_REQUIRED ثبت شده است. noindex تا تکمیل محتوای واقعی حفظ می‌شود.

- ترجمهٔ انگلیسی سپس عربی، metadata، canonical، sitemap و دادهٔ ساختاریافتهٔ منطبق با محتوای واقعی.
- دسترس‌پذیری، سرعت تصاویر/تور، مرورگر موبایل، تماس و درخواست رزرو.
- تثبیت محتوای نهایی و indexing، پایش خطا و ثبت راهنمای تحویل مدیر هتل.

## روش اجرا و گزارش

### مرجع‌های بصری و تم‌ها

- دسکتاپ: `references/desktop-approved-reference.png`؛ نمای ساختمان در هیروی سراسری، متن سمت چپ، نوار انتخاب اقامت و بخش‌های لابی/اتاق/گالری.
- موبایل: `references/mobile-approved-reference.png`؛ تصویر ساختمان بالای متن وسط‌چین، انتخاب اقامت، لابی افقی و کارت‌های اتاق.
- پالت رنگ از حالت روشن/تاریک مستقل است. مرجع پالت‌های قابل توسعه `sites/damoon/themes.js` است؛ افزودن توکن‌های تم جدید نباید نیازمند بازنویسی صفحه باشد.
- داده و تصاویر داخل طرح مرجع به‌تنهایی سند خدمات، نرخ، ظرفیت یا عکس واقعی هتل نیستند.

کارهای طولانی و ساده مانند فهرست‌برداری، بررسی لینک و آماده‌سازی صفحات مستقل به ساب‌ایجنت ارزان سپرده شوند. تصمیم معماری، بازبینی نهایی، ادغام و انتشار با ایجنت اصلی است. هر مرحله با تغییرات، تست اجراشده، محدودیت و مقصد انتشار گزارش شود. شروع فنی بعدی از D0 و سپس D1 است، نه مرج کلی شاخه‌های قدیمی یا فعال‌کردن رزرو.

## بازگشایی پذیرش بصری D1

پس از رد ظاهر v45 توسط صاحب پروژه، لندینگ طبق دو مرجع بازسازی شد. پذیرش عملکرد محلی نهایی ۱۸۱/۱۸۱ موفق است؛ نتیجهٔ بصری و حدود آن در `DESIGN-REFERENCE-REBUILD-2026-10-28.md` ثبت شد. PR #41 ادغام و RunFlare v46 با main `4f0eb5d` فعال شد؛ پذیرش عمومی ۲۰۱/۲۰۱ با exitCode=0 و cleanup=PASSED موفق است. گزارش `DELIVERY-2026-10-29.md` و تصاویر عمومی ثبت شدند. پذیرش عملکرد قبلی، پذیرش ظاهر فرض نمی‌شود.


### DAMOON-REAL-DATA-01 — staging reconciliation candidate

The management-provided 31-unit and eight-tariff source supersedes the historical assumed classification. The local guarded importer stages exact source records, proposes unmatched physical codes and hypothetical draft supersession, and reconciles only explicitly verified, dependency-free matching physical records. No categories, prices, publication or sale are activated. Remaining: independent review of physical identity and external VTour dependencies, CI and production release authorization before any real operation.

### DAMOON-REAL-DATA-02 — controlled production import and public transcription

Owner authorization now permits a separate production import path. The continuation adds tenant/property-scoped source records for all physical identifiers and exact IRR amounts, kept distinct from assignable HotelRoom and sellable rate-plan records. Unknown attributes remain null in source snapshots; bookability and tariff transaction eligibility remain disabled. The public room listing now presents all eight reviewed physical categories and exact source counts in Persian, English and Arabic; the Persian page shows printed IRR amounts with a pending-terms disclaimer. Source-backed cards are insulated from stale CMS category overrides. Record import, verification, publication and bookability counts separately after deployment; source code or CI is not live evidence.

## Dashboard continuation — setup readiness UI (2026-12-01)

PR254 is merged at `329a918f9df0fdbd231f3d96fc1049434ad4e528`; its authorized workspace, property-switch and Hotel-only navigation acceptance remains recorded in `STATUS-AND-DECISIONS.md`. PR260 is merged at `8c9369bda6a2fad8b9ec3cd4ccf9960c91207b35`; its fail-closed, versioned B003 source actions and migration-required compatibility states are accepted, while real Production migration/runtime acceptance remains with Agent 5. Agent 4's next frontend candidate, `codex/hotel-dashboard-readiness-ui` at `4e45e41360f92278bdb0567f4a4c65f11bd28d71` plus a focused source-review runtime-contract correction, consumes the merged PR257 readiness endpoint in the existing authorized manager Overview. It separates setup counts from daily operational metrics, preserves actual zero values, calls inventory complete only for the explicit `CONFIGURED` state, and reuses existing authorized draft, room/inventory and Hotel Website destinations. No total readiness score, media coverage, booking eligibility or payment activation is inferred. Readiness contract tests pass 3/3 and source-review compatibility tests pass 6/6; scoped ESLint, full TypeScript, Playwright-spec syntax and diff checks pass. Hosted checks and PR creation are pending. Agent 5 retains backend, merge, migration and Production ownership.

<!-- BB-AGENT10-AGENT13-TRANSITION-20261203:BEGIN -->

## Current continuation — 2026-12-03
DAMOON OPERATIONAL LAUNCH V1: finish PR309 scope and reconcile Agent 9 local work; verify deployed runtime identity and authorized Training/CMS acceptance; complete existing B003 manager-review and real inventory/rate readiness; continue GX3 discovery/recommendation/multi-unit reservation journey, then GX4 pre-arrival, GX5 in-stay, GX6 post-stay/loyalty/PWA. Use existing authorization, availability, quote, hold, reservation and payment contracts. Preserve REQUEST_ONLY, exact quote/consent, Training isolation and manager approvals. No parallel stack or Housekeeping. Agent 13 succeeds Agent 10 only after owner-confirmed handoff. [Transition](../../handoffs/AGENT10-AGENT13-TRANSITION-2026-12-03.md).

<!-- BB-AGENT10-AGENT13-TRANSITION-20261203:END -->

## Booking upgrade — PR 1 candidate

Room-type selection, unified media and a multi-room planning summary are implemented against the existing availability service. Multi-room submission remains unavailable until PR 2 adds the durable request, review and allocation contract. PR 3 covers downloadable PDFs and A4 printing. The existing public booking activation gate remains in force.
