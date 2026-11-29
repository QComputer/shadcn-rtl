# Bazarbaaz Delivery Roadmap

Updated: 2026-11-20. Acceptance evidence belongs to the exact source SHA and environment that produced it.

## Retail/payments continuation (2026-11-29)

- Theme selector fix delivered as PR203 from `codex/retail-storefront-theme-fix`; desktop/mobile Persian RTL acceptance passed on the local production build, and exact-head RunFlare TypeScript plus focused regressions passed. Vercel deployment is suspended under the existing exception. See [delivery handoff](../handoffs/BB-RETAIL-PAYMENTS-DELIVERY-06.md).
- PR200 refreshed on `336e0c63f38fba4c77330a1e52dbd9451b1728a3`; exact-head RunFlare TypeScript (`46237240490`) and focused regressions (`46237240479`) passed. Its vendor ESLint issue was corrected by excluding the bundled Leaflet vendor directory. Vercel deployment remains suspended; Agent 1 owns merge/release sequencing.
- Combined Hotel/SnappPay candidate remains separately published at `dd1435f7e661a16b8b46141977f553042f3c0dff`; Agent 1 directed that PR197 remain independent for release. SnappPay remains disabled pending contract and Stage acceptance.
- Tenant credential vault is delivered on `codex/payment-credential-vault` and open as PR204 at head `4ab929b02db31b17d259247c19d22b55691ddcbd` (functional source `1b42fd8d6b55ab4233d35d7885ce52e057e6edfa`). All exact-head TypeScript, focused regressions, Retail browser/PostgreSQL, migration-gap rehearsal, and Hotel/request-to-reception/PostgreSQL gates passed; Vercel deployment remains blocked under the known suspended-preview exception. No merge/deployment is claimed. Do not configure live provider keys or activate providers through this change. Local authenticated credential CRUD remains unverified because the shared DB fixture has out-of-branch migration history.

| Order | Milestone | Acceptance gate | Status |
|---|---|---|---|
| 1 | Hotel Damoon Phase 1 owner acceptance | Owner live acceptance, audited Production `HOTEL_BOOKING` state, active tenant/property, and exact-SHA technical acceptance | **`HOTEL_PHASE1_CLOSED`** — see [final closure record](../hotel/HOTEL-PHASE1-FINAL-CLOSURE-2026-11-16.md) |
| 2 | PR87 safe Hotel capability activation path | Additive, idempotent, tenant-confirmed SUPER_ADMIN operation; preserves existing capabilities and records before/after audit | Merged as `24604ccc939a64a03b948c2a5b9af40586d817c8`; exact-head CI passed |
| 3 | Post-Hotel identity, membership, OTP and SMS G0 | Separate owner approval to begin G0; fresh audit against the then-current main; no Production mutation | **Eligible to request G0 approval; not approved or started** — see [post-Hotel roadmap](./BAZARBAAZ-POST-HOTEL-P1-IDENTITY-MEMBERSHIP-OTP-SMS-ROADMAP-2026-11-16.md) |
| 4 | **Guest-First, Identity-Optional Architecture** | Architectural principle `OWNER_APPROVED`; GF0–GF5 workstreams defined; implementation requires separate approval per milestone | **Documentation complete** — see [ADR](../architecture/ADR-GUEST-FIRST-IDENTITY-OPTIONAL.md), [Access Matrix](../identity/GUEST-FIRST-ACCESS-MATRIX.md), [Lifecycle](../identity/GUEST-TO-CUSTOMER-LIFECYCLE.md), [Implementation Plan](../../plans/guest-first-implementation-plan.md) |

Historical PR64 sequencing and its local-only acceptance snapshot are superseded by the merged PR81–PR87 Hotel work and the closure evidence above. They are retained in Git history, not treated as current acceptance.

## Guest-First Workstream (GF0–GF5)

Parallel to G0–G9, the following Guest-first milestones are defined in `plans/guest-first-implementation-plan.md`:

| Milestone | Name | Priority | Status |
|---|---|---|---|
| **GF0** | Guest Cart & Checkout Foundation (SHOP) | P0 | `PLANNED` |
| **GF1** | Secure Guest Appointment Tracking | P0 (P0-A) | `PLANNED` |
| **GF2** | Hotel Guest Enquiry Decoupling | P0 (P0-B) | `PLANNED` |
| **GF3** | Guest-to-CUSTOMER Conversion | P1 | `PLANNED` |
| **GF4** | CustomerClubMembership & Consent | P1 | `PLANNED` |
| **GF5** | Cross-Domain SSO & PWA Integration | P2 | `PLANNED` |

**P0 Security Findings:**
- **P0-A**: Public appointment phone lookup exposes PII → Fixed in GF1
- **P0-B**: Hotel guest enquiry coupled to operational flag → Fixed in GF2

`OWNER_APPROVED` applies to the architectural principle only. GF0–GF5 execution requires separate owner approval.

## Independent P0 frontend defect

`HOTEL-DAMOON-P0 — Persian/Arabic Text Corruption and Mojibake` is an active dedicated frontend recovery item. Live `damoon-hotel.ir` text is visibly corrupted in Persian while the document is UTF-8 and the configured font is loaded. Source recovery, generated-asset rejection checks, multilingual responsive browser acceptance, and Runflare verification are tracked in [the Damoon P0 recovery record](../hotel/damoon/HOTEL-DAMOON-P0-MOJIBAKE-RECOVERY.md). Keep it separate from Hotel reservation/payment operations and reconcile its final delivery state in the post-GF1 documentation refresh.

## Delivery constraints

- Keep guest accommodation requests distinct from confirmed reservations and payments.
- Use locked dependencies and ephemeral CI fixtures. Avoid redundant builds and repeated successful CI.
- Preserve unrelated worktrees/files. Stage only task-owned paths.
- No Production database, Runflare settings, live booking, payment, SMS or `main` changes without the applicable owner authorization.
- Keep the UI scoped to necessary workflow behavior; avoid broad redesign and duplicate booking logic.
- `HOTEL_BOOKING` activation does not approve public reservations, real payments, public content, or SMS. Each remains governed by its existing independent gate.
