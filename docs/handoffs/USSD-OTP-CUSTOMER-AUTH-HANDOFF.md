# USSD-OTP Customer Login/Registration — AI Handoff

> Purpose: hand off the USSD-OTP customer registration/login feature (and the open
> akashoes.ir page-login bug) to the next AI for debugging. Read this before touching
> `lib/customer-auth/`, the USSD login page, or `/ussd-verify`.
>
> Scope: passwordless customer login/registration via a USSD-displayed 4-digit OTP.
> NOT the iNoti secure-USSD *account binding* / payment flow (see
> `docs/AI_HANDOFF_CURRENT_STATE.md` "iNoti secure USSD account binding — 2026-12-22"
> and `docs/architecture/payment-inoti.md`) — different feature.
>
> Last reviewed against HEAD `1d4dca71` (Damoon release; all USSD-OTP fixes are
ancestors). Confirm current `git log`/deployment before acting.

---

## 1. Product intent (owner)

- One central Bazarbaaz customer account; usable on multiple connected business domains.
- A customer may follow **zero or many** businesses (orgs). Non-customers (staff) belong
  to one org — out of scope here, do not change.
- USSD is the **default** login/registration: customer dials the platform USSD, gets a
  4-digit code, enters it on **any** connected business domain (e.g. `akashoes.ir`).
- **No org-specific OTP issuance**: the code is platform-wide. The target org is derived
  from the **domain** where the code is entered.
- On sign-in the system identifies the intermediary org (from the domain) and checks/creates
  the customer's club membership (auto-follow if not a member). Existing memberships in
  other orgs remain intact.
- Phone must be ultimately verified via USSD-OTP in the dashboard.

---

## 2. Current status

**What works (verified):**
- USSD dial (iNoti workflow command `3`) issues a platform-level 4-digit OTP via
  `requestUssdOtp`; the access link is created with `organizationId: NULL` (platform-level).
- `/api/auth/customer/ussd-enrollment/{publicId}` (HTTP) issues OTP — **but it returns
  "این سرویس اکنون فعال نیست" when `CUSTOMER_PROGRESSIVE_ENROLLMENT_ENABLED=1`** (that route
  is gated by progressive; the *dial/workflow* path is not). Use the dial for live OTP, or
  the enrollment route only when progressive is off.
- **`/api/auth/customer/ussd-verify` (POST) WORKS**: verified on `akashoes.ir` with a real
  OTP → `{"ok":true,"userId":...,"phoneSessionId":...}` (HTTP 200). This exercises the same
  `consume`/phoneless lookup the page uses.
- Auto-follow (create membership for target org if not a member) and auto-link (link verified
  phone to an existing CUSTOMER account) are implemented in `completeAccount`.

**Status — resolved 2027-01-01:** the `/login/phone` page error was fixed by commit `c23dcb4b` (`resolveCustomerPhoneCredentialMode` keeps phoneless USSD OTP on the `consume`/hash path even when progressive enrollment is enabled). The broader phone-identity/customer-capability direction is recorded in `docs/AI_HANDOFF_CURRENT_STATE.md`. (Original analysis:) The difference was the `authorize` path:
  - `lib/auth.ts` `authorize` requires `credentials.organization` to be a string and calls
    `resolveCustomerAuthContext(request, orgSlug)` then
    `request.headers.get("origin") !== context.origin` → returns `null`.
  - Likely causes: (a) `context` null (proxy tenant resolution `resolveTenantPwaRequestContext`
    or domain/flags check fails for akashoes.ir in `authorize` but not in `/ussd-verify`'s
    direct `OrganizationDomain` query), or (b) **origin mismatch** (proxy rewrites host/www/port
    so `request.origin !== context.origin`). The `/ussd-verify` route does NOT require
    `origin === context.origin` the same way, so it passes while authorize fails.
  - **Debug**: add temporary logging in `authorize` (lib/auth.ts) of `credentials.organization`,
    resolved `context?.slug/origin`, `request.headers.get("origin")`, and which branch returns
    null; reproduce and read Runflare logs. Compare to the working `/ussd-verify`.

**Not yet done / not covered:** no direct unit test for `requestUssdOtp` writing the phone into
`CustomerAccessLink`, for the phoneless lookup, auto-follow, or auto-link (see §9). The
`app/api/cron/customer-auth-sms-outbox/` directory is **untracked/leftover** (SMS, out of scope).

---

## 3. Architecture (flow)

1. **USSD dial** → iNoti workflow (command `3`) → `InotiUssdWorkflow.handleMembershipEnrollment`
   (`lib/integrations/inoti-ussd/workflow.ts`) → `customerPhoneAuthService.requestUssdOtp`
   (platform-level OTP). (Also: `/api/auth/customer/ussd-enrollment/{publicId}` HTTP route →
   `processCustomerUssdEnrollmentRequest` → `requestUssdOtp`, gated by progressive.)
2. `requestUssdOtp` (`lib/customer-auth/core.server.ts`) creates a `CustomerAccessLink` with
   `organizationId: NULL` (platform-level), `otpCodeHash`, `otpExpiresAt` (300s for USSD),
   and returns the plaintext OTP (for USSD display only). 60s per-phone cooldown.
3. Customer enters OTP on a business domain (`/login/phone` → next-auth `signIn` →
   `authorize` → `consume` phoneless), OR via `POST /api/auth/customer/ussd-verify`
   (phoneless, org from host/slug).
4. `consume` (phoneless): looks up the access link **by OTP hash only** (no org/origin filter),
   verifies hash/timing-safe, then `completeAccount(tx, link, now, "LEGACY", targetOrgId)`:
   - link phone → if a CUSTOMER-role User with that phone exists, **link** the identity to it
     (else create user); create `CustomerPhoneIdentity`.
   - auto-follow: if no ACTIVE membership for `targetOrgId`, create one; if non-ACTIVE, throw
     (fail-closed). If `orgId` null → no membership (platform-level).
   - create `CustomerPhoneSession` with `organizationId = orgId ?? null`.
5. `signIn` callback validates the session (`validateCustomerPhoneSession`, nullable org) and
   sets the session. Session org = target org.

---

## 4. Data model (relevant)

- `CustomerAccessLink` — `organizationId` is **nullable** (USSD links are null/platform);
  `phone`, `origin`, `otpCodeHash`, `otpExpiresAt`, `otpAttempts`, `consumedAt`,
  `otpConsumedAt`, `issuanceKey`. (Migration `20261225100000_customer_access_link_optional_org`.)
- `CustomerPhoneIdentity` — phone ↔ user (the "verified phone" link).
- `CustomerClubMembership` — **many per customer** (`@@unique([organizationId, customerId])`,
  so a customer can have 0..N orgs). This is the "follow" relationship.
- `CustomerPhoneSession` — `organizationId` **nullable**.
- Non-customer staff → `OrganizationMember` (one org; out of scope, do not change).

Note: access links from BEFORE the org-null change have `organizationId` = platform org
(`cmt666ew70000jmx4vptr5u3b`); newer ones are NULL. Verify must be org-agnostic to handle both.

---

## 5. Key files

| File | Role |
|---|---|
| `lib/customer-auth/core.server.ts` | `requestUssdOtp`, `consume` (phoneless lookup by hash), `completeAccount` (auto-link/auto-follow/session org), `validateCustomerPhoneSession` (nullable org), TTL/cooldown/destination. |
| `lib/customer-auth/ussd.server.ts` | `parseCustomerUssdEnrollmentRequest`, `processCustomerUssdEnrollmentRequest` (enrollment route; gated by progressive), `available()` (uses `customerPhoneAuthAvailableWithoutSms`). |
| `app/api/auth/customer/ussd-verify/route.ts` | Direct verify endpoint (phoneless; org from host/slug; no phone passed). |
| `app/api/auth/customer/ussd-enrollment/[publicId]/route.ts` | HTTP enrollment route (gated by progressive; returns "not active" when progressive on). |
| `components/auth/ussd-otp-login.tsx` | The `/login/phone` UI (USSD dial `tel:` button + 4-digit OTP input + verify). No phone input. |
| `app/[locale]/login/phone/page.tsx` | Server page; resolves org from **request host**; progressive check commented out; renders `UssdOtpLogin`. |
| `lib/auth.ts` | `customer-phone` provider `authorize` (requires org string, origin check) + `signIn` callback (nullable org). |
| `lib/customer-auth/context.server.ts` | `resolveCustomerAuthContext` (proxy tenant + domain), `resolveCustomerAuthDestination`. |
| `lib/integrations/inoti-ussd/workflow.ts` | USSD dial command `3` → `handleMembershipEnrollment` → `requestUssdOtp` (platform-level). |
| `prisma/schema.prisma` + `prisma/migrations/20261225100000_*` | nullable `CustomerAccessLink.organizationId`, `CustomerPhoneSession.organizationId`. |

---

## 6. Commits (USSD-OTP specific, newest→oldest; all ancestors of HEAD `1d4dca71`)

`bcf14af3` customer-only auto-link · `b7e89d0b` verify route org/host + phoneless consume ·
`dac28876` link verified phone to existing account · `222eba8b` remove client countdown ·
`3c9b72bc` phoneless lookup by hash only · `c7ae04bd` nullable org session validation ·
`179c3996` organizationId scope fix · `68a0faf4` platform-level OTP/target-org session ·
`d9fda236` bypass progressive on page · `2ce93c4e` resolve org from host on page ·
`42461ab7` non-blocking destination in consume · `14335ad0` relax org/origin for phoneless ·
`cf2aac2b` force USSD page · `13bef708` resolve target org for auto-follow ·
`235c7b15` auto-follow on verify · `a7474faf` rate limit + cooldown · `a83ff7d3` TTL 5 min ·
`c9273441` remove idempotency (dup-dial) · `b89ffa81` let-scope · `80a86242` link origin for cross-domain ·
`e8e5c8d7`/`ed3cdb51` non-blocking destination · `fce9bdaa` remove dead fallback ·
`31278e6e` org-optional auth · `aec736c0` origin fallback · `49169038` command 3 OTP ·
`de1caf09` USSD login page · `18b91ea7`/`44b166f8` phoneless consume/verify ·
`5e454a5c`/`e5157cea`/`8461a95d`/`c0eaaeb6` enrollment route wiring/errors ·
`be023539` initial USSD-OTP passwordless auth.
Also: `e0c0f7cf`/`71a15b48` retail/public login links → `/login/phone`.

(Original parent lineage includes `d5a51ed8` "Allow USSD account binding without order integration"
and `1e2264e9` "iNoti secure USSD customer verification" — those are the *secure account binding*
feature, NOT this USSD-OTP login; do not conflate.)

---

## 7. Environment / flags

- `CUSTOMER_PHONE_AUTH_ENABLED=1` and `NEXTAUTH_SECRET` ≥ 32 chars (required for USSD OTP).
  (`customerPhoneAuthAvailableWithoutSms`.) If these are off, the enrollment route returns
  "not active"; the dial workflow also needs them (it calls `requestUssdOtp` which checks enabled()).
- `CUSTOMER_PROGRESSIVE_ENROLLMENT_ENABLED` — when **1**, the *enrollment HTTP route* returns
  "not active" (gated). The dial/workflow OTP path does not gate on it. (Progressive enrollment
  is a separate, optional feature; the /login/phone page bypasses it.)
- `INOTI_USSD_HASH_PEPPER` (iNoti evidence hashing, separate feature).
- Rate limiting on `/ussd-verify` is **in-memory per instance** (not distributed) — upgrade to
  Redis/DB for multi-instance before broad rollout.
- SMS path (`requestForPurpose`, sms-outbox/worker) is untouched/out of scope for this feature.
- **USSD-only for this phase:** SMS is not yet available; all phone verification/OTP in this initiative uses the USSD dial path only.

---

## 8. Known gotchas / pitfalls

- **Access link org null vs platform-org**: links created after the org-null change have
  `organizationId: NULL`; older links have the platform org. Verify must be org-agnostic.
- **Do not pass `phone` to `consume` in the USSD verify path** — passing it forces the org-filtered
  link lookup and will not find the NULL-org link (returns 401). Keep it phoneless.
- **`completeAccount` auto-link** only links `role: "CUSTOMER" && isTeamMember: false` accounts
  by phone; throws on ambiguity (>1 match) and for `ACCOUNT_SIGN_IN` without identity.
- **Non-active membership fails closed** (throws) — a customer who left an org cannot re-login
  to it via this flow (by design).
- **TTL**: USSD OTP 300s; SMS path 120s (unchanged). 60s per-phone resend cooldown (USSD).
- **Rate limit** on `/ussd-verify` is in-memory (per instance) — not multi-instance safe.
- **Idempotency**: removed for the workflow USSD path (re-dial issues a new OTP after cooldown).
  The enrollment-route path still builds an idempotency key (may error on same-session re-dial).
- The `/ussd-verify` route does **not** require `origin === context.origin` the way `authorize` does
  — that origin/tenant check in `authorize` is the prime suspect for the page-only failure.

---

## 9. Test coverage & gaps

- `tests/unit/customer-ussd-enrollment.test.ts` — 5 tests: parse normalizes `mobile`/session/
  call; rejects duplicates/malformed/non-exact paths/payment fields; `process...` passes
  `phone` (dialing number) to `requestOtp` with hashed idempotency; fails closed on disabled
  sender/destination/route and invalid UUID/tenant mismatch. **Passes.**
- **Gaps (no direct tests):** `requestUssdOtp` writing phone→`CustomerAccessLink`; phoneless
  lookup-by-hash; auto-follow; auto-link (CUSTOMER-only); nullable-org session validation;
  the `authorize` path. Add focused tests for these if debugging or hardening.
- Full-repo `quality:local` has pre-existing unrelated failures (not this feature).

---

## 10. How to test

- Issue OTP: dial the USSD code (e.g. `*6655*87788778*3#`) — this is the real path (the
  enrollment HTTP route is gated by progressive). The workflow logs/shows the code.
  (Or the enrollment route when progressive is off.)
- Direct API check (bypasses page): 
  `curl -s -X POST https://akashoes.ir/api/auth/customer/ussd-verify -H "Content-Type: application/json" -H "Origin: https://akashoes.ir" --data-binary '{"otp":"<fresh>"}'`
  → expect `{"ok":true,...}`. (Verified working with OTP 7097 on akashoes.ir.)
- Page: `https://akashoes.ir/fa/login/phone` (no `?organization=` needed — resolves from host);
  dial, enter code. (Was erroring on bcf14af3; 71a15b48 adds page host-resolution/progressive bypass.)
- To isolate page vs API: if `/ussd-verify` ok:true but the page errors → it's the `authorize`
  path (context null / origin mismatch), not `consume`.

Useful read-only SQL (see prior thread): `OrganizationDomain` for the host domain;
`CustomerAccessLink` recent rows (check `organizationId` NULL + `otpExpiresAt` + `consumedAt`);
`Organization` slug/owner.

---

## 11. Uncommitted leftovers

- `app/api/cron/customer-auth-sms-outbox/` — untracked (SMS outbox cron; SMS out of scope).
  Commit or ignore; do not deploy accidentally.

---

## 12. Next steps for the next AI (debug akashois page error)

1. Add temporary logging in `lib/auth.ts` `authorize`: log `credentials.organization`,
   resolved `context?.slug/origin`, `request.headers.get("origin")`, and which branch returns
   null. Reproduce on akashoes.ir; read Runflare logs. (Likely origin mismatch or
   `resolveTenantPwaRequestContext`/domain failure in authorize.)
2. Confirm the deployed build includes `b7e89d0b` (verify route org/host + phoneless consume),
   `3c9b72bc` (phoneless lookup by hash), `c7ae04bd` (nullable org session validation),
   and `2ce93c4e`/`d9fda236` (page host resolution + progressive bypass). `/ussd-verify` works
   on bcf14af3, so the API is fine; suspect the authorize/page build or org passing.
3. Re-test `/login/phone` on akashoes.ir with a fresh OTP after the latest deploy (71a15b48+).
4. If authorize still fails: check proxy/tenant resolution for akashoes.ir in
   `resolveTenantPwaRequestContext` and the `origin`/host/www/port normalization.
5. Consider adding the missing unit tests (§9) and upgrading rate limiting to a shared store
   before broad rollout.
