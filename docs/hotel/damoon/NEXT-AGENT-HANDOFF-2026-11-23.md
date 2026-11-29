> **الحاقیهٔ handoff، ۲۰۲۶-۱۱-۲۴:** PR162 با head `965aa89b71d90cdf966adc5b37eacff9ff8385ee` و merge `b14fda7844af236e62159ca6301e1a318a2192db` قابلیت ویرایش نرخ پایهٔ طرح نرخ را به رابط مدیریت افزود. PR163 با head `4698c8f7c4ea6d61e1a7f5a3467b45453b13af1d` و merge/main `fac5e370b1c6a8dea1048965cc57967f4c548bda` امکانات property-scoped را در رابط اضافه کرد. CI اجرایی PR163 (TypeScript، focused regressions، Hotel Operations PostgreSQL/browser، migration-gap upgrade، request-to-reception) موفق بود؛ Vercel blocked فقط استثنای تعلیق Preview بود. Runflare پس از merge مشاهده/تأیید نشد؛ merge را با deployment اشتباه نگیرید. سه تغییر موروثی `public/damoon-front/vendor/leaflet/{leaflet.css,leaflet.js}` و `sites/damoon/theme-tokens.css` حفظ و stage نشده‌اند. Production DB خواندن، مهاجرت، دادهٔ عملیاتی، رزرو عمومی و پرداخت تغییری نکرده‌اند. Infra حقیقت مرجع: Runflare `product`/`37622`، application `87432`، database `maindb`/`87429`؛ فقط `DB_REMOTE_URI` برای اتصال remote مجاز است و پیش از هر اتصال باید هویت هدف و مجوز read-only مستقل تأیید شود.

> **ادامهٔ کار Reservation Center، ۲۰۲۶-۱۱-۲۴:** شاخهٔ `codex/hotel-reservation-center-20261124`، آخرین commit کد/آزمون `0607a8798a4667eecac781b1d11946f4469432a2` از main پایهٔ `98896a24126d0c482d4fae434bf5c36f7c20143b`. Local typecheck، focused ESLint (بدون هشدار) و ۵ unit tests موفق؛ hosted disposable PostgreSQL و Reservation Center browser scenarios پاس شده‌اند. همان browser workflow پس از عبور از center با assertion selector قدیمی در صفحهٔ legacy Hotel Operations شکست خورد؛ selector اکنون actual nested `dir` wrapper را می‌خواند و rerun نهایی لازم است. PR165 باز است؛ merge/deploy هنوز انجام نشده. Route dashboard برای ADMIN/MANAGER/STAFF/SUPER_ADMIN با tenant membership و capability گیت شده؛ GET فهرست پذیرش با `view=center` از public booking gates مستقل است، اما mutationها gate و سرویس موجود را حفظ می‌کنند. occupancy API فقط read model محدود می‌دهد و دسترسی property را دوباره می‌سنجد. اگر migration/table maintenance در خواندن board شکست بخورد، UI خطای صریح می‌دهد و اتاق خالی فرض نمی‌کند. هیچ Production DB read/write/migration، inventory/payment یا Runflare کار انجام نشد. سه فایل موروثی Leaflet و theme token همچنان dirty و دست‌نخورده‌اند. گام بعدی: update همین PR165، rerun checkها و سپس ادغام در صورت موفقیت؛ بدون تغییر PR140.

<!-- BAZARBAAZ_CURRENT_PRODUCTION_TOPOLOGY_20261123: START -->
> **CURRENT PRODUCTION INFRASTRUCTURE — OWNER CONFIRMED, 2026-11-23:** Runflare project `product` (ID `37622`); application service `87432`; **Production PostgreSQL-PostGIS 17.3 `maindb` service `87429` (active, console observed)**. The application's actual database target/binding is still **UNVERIFIED**. **Neon is NOT Production; Render is unrelated.** All authorized remote DB connection URIs must come only from `DB_REMOTE_URI`, fail closed if missing, never log the value; this does not authorize a connection. Static Damoon 3/17/6/3/2 fallback is verified, but dynamic CMS GET returned Nginx HTML HTTP 503 and Production CMS publication remains unaccepted. PR140, Production writes/migrations, booking/payment and unapproved feature changes remain ON HOLD. Current reference: `docs/BAZARBAAZ-PRODUCTION-TOPOLOGY-2026-11-23.md`. Historical Neon documents are not current operational authority.
<!-- BAZARBAAZ_CURRENT_PRODUCTION_TOPOLOGY_20261123: END -->

# Damoon | هَندآف اجرایی Agentها (نسخه فشرده و قابل کپی)

## Owner brand approval — 2026-11-29

The owner officially approved the logo and matching variants in `Hotel-Damoon-AD-Hermes (1).zip`. Use the supplied logo files verbatim; do not redesign, reconstruct, substitute, or request approval again. Brand A (Heritage) and Brand D (Premium Minimal), with their fixed Hermes palettes and light/dark modes, are both approved for parallel implementation. Hotel management will make the final A-versus-D selection later. The current source/public-runtime implementation and asset contract are documented in `docs/hotel/damoon/BRANDING-AND-DESIGN-SYSTEM.md`; focused browser tests cover both brands, modes, locales, persistence, and desktop/mobile. Current photography and unlinked VTour assets remain separate pending inputs. Continue the Website/VTour diversion; do not begin Housekeeping. Agent 3 retains merge and Production release authority.

## PR171 — catalog 31 واحدی دمو و reception lifecycle — ۲۰۲۶-۱۱-۲۵

PR `https://github.com/QComputer/shadcn-rtl/pull/171`، implementation commit `b80bc8266c73c4fe0277c145d826a4bf51e90fd1` از main پایهٔ `d279e5ee14eb896ddbe28a2205077aca6374a62d`. Hosted acceptance با disposable PostgreSQL 17 موفق است: request-to-reception run `45577457361`, hotel-phase1-operational-pg run `45577457237`, RunFlare TypeScript run `45577457164`, focused-regressions run `45577457415`. Run `45576768755` ابتدا فقط به timeout انتظار networkidle در reload تست شکست خورد؛ به domcontentloaded اصلاح و rerun موفق شد. Vercel Preview suspended-policy exception است. PR هنوز باز است؛ این handoff evidence commit اکنون افزوده می‌شود، پس exact-head CI برای PR head نهایی pending است. Merge/deployment/live acceptance این تغییر انجام نشده. Latest provider evidence: v145 active/successful در UI، بدون active-pod source SHA. Manager read-only demo page: دو رزرو قبلی قابل مشاهده، اما setup کاتالوگ انجام نشده، اتاق فیزیکی ندارد و occupancy/manual intake به علت maintenance/schema fail-closed هستند. Reception role مستقل بررسی نشده. هیچ Production DB mutation/migration، provisioning یا guest submission رخ نداده است. سه فایل dirty موروثی Leaflet/theme دست‌نخورده و unstaged مانده‌اند.

آخرین بررسی فقط خواندنی Runflare/Production در همان روز: Runflare `product`/`37622`, app `87432` نسخهٔ `v145` را «استقرار فعلی/موفق» نشان داد؛ SHA فعال از صفحهٔ provider استخراج نشد. مدیر با موفقیت داشبورد را دید و Reservation Center نمایشی دو رزرو قبلی را نشان داد، اما catalog/physical rooms هنوز provision نشده بود؛ manual intake غیرفعال و occupancy unavailable به‌دلیل maintenance/room schema بود. این شواهد نسخهٔ زندهٔ قبلی را توصیف می‌کند و پذیرش این شاخه نیست. نقش Reception مستقلاً وارد/آزموده نشد. هیچ Production write، رزرو، provisioning یا migration رخ نداد.

## live PMS check و ادامهٔ کار — ۲۰۲۶-۱۱-۲۵

در manager-authenticated browser، Reservation Center دمو و رزروهای مصنوعی دیده شدند و demo guest link به route محلی‌سازی‌شدهٔ `hotel-reservations/start?mode=DEMO_BOOKING` اشاره می‌کرد. در operational property: reservation list خالی، room types/rate plans/physical rooms خالی، manual intake غیرفعال و occupancy board به‌درستی unavailable به‌علت schema تعمیرات بود. Legacy guest portal هنوز خطای English و empty-list نشان داد، هرچند PR167 همین حالت را در source اصلاح کرده است؛ Runflare source/version از dashboard در دسترس این نوبت تأیید نشد. Health GET 200/ok با `revision=null` به‌تنهایی deployment proof نیست. Production database و migration دست‌نخورده‌اند.

این گزارش تاریخی با بررسی تکمیلی هم‌روز superseded شده است: Runflare deployment history سپس `v145` را active/successful نشان داد، هرچند active-pod source SHA عرضه نشد. Manager Reservation Center دمو شامل دو رزرو موجود بود؛ provisioning کاتالوگ 31 اتاقی هنوز انجام نشده، physical rooms صفر، manual intake disabled و occupancy fail-closed بود. Reception role و E2E روی Production آزموده نشدند.

Branch `codex/damoon-pms-live-readiness-guidance-20261125` این UX gap را رفع می‌کند: وقتی setup عملیاتی ناقص یا manual intake غیرفعال است، Reservation Center پیام سه‌زبانه می‌دهد و ورودی‌های ثبت دستی که کار نمی‌کنند را پنهان می‌کند. Unit 4/4، ESLint، full TypeScript، focused regressions، Hotel Phase 1 PostgreSQL/browser و request-to-reception پاس شدند. PR169 با head `34f15fe0db70d73d4a001a4ba7cc9067fcb6d099` در merge/main `fe6488f8c9ca0decf64de32c1f14b330e48e2153` ادغام شد؛ Vercel Preview استثنای تعلیق بود. Runflare version/source و live acceptance پس از merge هنوز نامعلوم‌اند. هیچ gate روشن یا data mutation نشده است.

## handoff پس از PR167 — ۲۰۲۶-۱۱-۲۵

PR167 با head `85d47064536825e1297ff684e76b05d65fa152c5` و merge/main `b7ef6c3888302768c3a1dd0a23c386108611dce` ادغام شده است. همهٔ checkهای اجرایی exact-head موفق بودند: RunFlare TypeScript، focused regressions، migration-gap upgrade، request-to-reception و Hotel Phase 1 PostgreSQL/browser. Vercel Preview exception شناخته‌شدهٔ suspended-preview است. Live GETها: health HTTP 200/status=ok ولی revision=null؛ demo-start path HTTP 200/static HTML، که اثبات اجرای flow یا منبع deployment نیست. Runflare version/source و browser acceptance تأیید نشده‌اند. هیچ Production DB access، migration، write یا manual deployment انجام نشد. سه فایل موروثی Leaflet CSS/JS و `sites/damoon/theme-tokens.css` در checkout قبلی همچنان خارج از مالکیت کار بوده‌اند و نباید پاک شوند.

> **وضعیت نهایی PR165، ۲۰۲۶-۱۱-۲۴:** ادغام در `2308cbaf00746f9e2a038741fdada820f04c5dd8`، head دقیق PR `92e9018f1958d01d3240bc3e6514b61e8c928469`. تمام checkهای اجرایی موفق؛ Vercel Preview استثنای شناخته‌شدهٔ تعلیق بود. Runflare و Production acceptance هنوز تأیید نشده‌اند؛ هیچ deployment دستی یا تغییر Production انجام نشد.

## اصول حاکم

Repo: `QComputer/shadcn-rtl`; latest main recorded `aa38b8c0a6a13de4b40cfe8b60ca7904be8349f7` (PR149, documentation-only; no new runtime behavior). **قبل از هر اقدام git status / origin/main refresh**. سرعت بالا اما بدون آمیختن success CI و Production. یک Checkout مشترک مطابق `AGENTS.md`؛ بدون Worktree جدید و بدون حذف کار Agent دیگر. Runflare انتشار خودکار main، پس هر Merge اثر Production دارد.

## Agent B — Release Owner و Frontend

1. PR145 ادغام‌شده و در Runflare v124 فعال است؛ هر دو hash CSS/JS با `main` برابرند. Deploy دیگری شروع نکن.
2. **M0 تکمیل شده است**؛ پذیرش خواندنی در FA/EN/AR و شش viewport انجام شد: کارت اتاق→درخواست، room/stay parameters، reload/locale، light/dark، noindex، request-only، چهار VTour، health، و Bazarbaaz/Akashoes/Fastfood13. هیچ Production POST انجام نشد. نتایج کامل در `evidence/RELEASE-REGISTER-2026-11-23.json` است.
3. M1 API/browser پذیرش ایزوله با PostgreSQL موقت در PR147/PR148 موفق است؛ صفحات public static fallback در Production نیز به‌صورت read-only پذیرفته شده‌اند. **Dynamic CMS API/read/edit/publish در Production پذیرفته نشده:** GET endpoint پاسخ HTML 503 از Nginx داد. به R09 privacy review و پذیرش عملیاتی مدیر/پذیرش ادامه بده. Production فقط GET/HEAD؛ هیچ درخواست مهمان واقعی نساز.
4. PR148 مالک baseline ۳/۱۷/۶/۳/۲ و CMS کاتالوگ قابل ویرایش/انتشار را پیاده و روی disposable PostgreSQL قبول کرده؛ merge `9379d82761bea87c20b86be1a96da9dcb9bd7428`. PR149 با main `aa38b8c0a6a13de4b40cfe8b60ca7904be8349f7` مستندات-only بود. آخرین شواهد provider: Runflare v128، deployment Completed و فعال با ۱/۱ Pod سالم؛ deployment log SHA انتخاب‌شدهٔ `aa38b8c0a6a13de4b40cfe8b60ca7904be8349f7` را نشان می‌دهد، اما **SHA سورس Pod فعال را اثبات نمی‌کند**. v127 و `Request Initialized` فقط در اسناد/تاریخچهٔ قدیمی‌ترند و وضعیت جاری نیستند. صفحات static fallback PR148 در FA/EN/AR و viewportهای headless 360/390 بدون overflow تأیید شدند؛ CMS endpoint در GET، HTML 503 از Nginx داد، بنابراین dynamic CMS read/edit/publish در Production تأیید نشده است. Deploy موازی نساز؛ فقط تحت گیت‌های release بعدی ادامه بده.
5. عکس‌های دسته همچنان به room-type/media association تأییدشده و provenance/حقوق مالک نیاز دارند؛ noindex و برچسب Concept را حفظ کن. PR145 six-viewport browser acceptance را تاریخی و جدا از PR148 live asset/CMS evidence نگه دار.
6. PRهای مستقل frontend با Required CI موفق و بدون Migration/فعال‌سازی رزرو، تحت standing approval مالک قابل ادغام هستند. در SHA drift یا اثر ناخواسته توقف تشخیصی و اصلاح در همان PR.

## Agent A — بک‌اند و Review

- PR140 فعلاً ON HOLD؛ merge/deploy نکن. بررسی و آماده‌سازی isolated برای ظرفیت تعمیرات، type-level quota، race و row lock و reconciliation برنامه مجاز است.
- از کد `HotelProperty`, `HotelRoomType`, `HotelRoom`, rates, inventory, receptions و CLI موجود استفاده کن؛ گردش جدید موازی داده/Booking نساز.
- M1 را فقط در role/tenant isolation/reception logic به‌صورت read-only review کمک کن؛ به فایل‌های مالکیت B دست نزن. برای آینده M3، preflight گیت داده را به C واگذار کن.

## Agent C — دیتابیس/Infra

- Production migrations ON HOLD. هیچ SQL write، role/grant change، backup operation یا credential inspection غیرمجاز اجرا نکن.
- با دستور Read-only و Role/TLS/endpoint معتبر (در صورت فراهم‌شدن)، فقط ledger/schema identity و ۵ migration absent و ۲۷ checksum قدیمی را به‌روز کن. راهکار Restore/Rehearsal ایزوله ارائه بده.
- پیگیری Runflare GitHub App delay با B هماهنگ باشد؛ Agent C فقط شواهد غیرمحرمانه و route/Network تشخیص دهد؛ محیط را بی‌مجوز تغییر نده.

## معیار گزارش هر Agent

`{feature, sourceSha, prHead, mergeSha, requiredChecks, deploymentVersion, deployedSourceProof, liveSmoke, prodDbWrites, unresolvedDependencies}`. وضعیت‌های متمایز را بر اساس `RUNFLARE-RELEASE-AND-EVIDENCE` اعلام کنید.

## دستور قطعی فاز

**M0** پذیرش تعاملی PR145 روی v124؛ **M1** درخواست تا پذیرش/پیگیری؛ **M2** تایید واقعیت‌های اتاق و عکس‌ها؛ **M3** آماده‌سازی ایزوله رزرو/DB؛ **M4** تحویل عمومی هماهنگی؛ **M5** رسانه/سئو؛ **M6** رزرو/پرداخت با مجوز مستقل. موارد M2/VTour تا زمان ورودی مالک نباید جلوی M1 را بگیرند.
