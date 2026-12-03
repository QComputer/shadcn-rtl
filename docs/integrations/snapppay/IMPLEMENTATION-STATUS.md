# SnappPay implementation status

This status accompanies the SnappPay protocol handoff registered separately by PR #200. The merchant Self API specification and Stage environment acceptance remain required before live integration work can be enabled. Current contract evidence and the separation between official guidance and plugin-only observations are recorded in [PROVIDER-CONTRACT-READINESS.md](./PROVIDER-CONTRACT-READINESS.md).

## Delivered in this change

- Additive `SNAPPPAY` integration-provider and `SNAPPPAY_INSTALLMENT` payment-method enum values. Existing integrations, methods, orders, and payment records are not rewritten.
- Migration `20261128140000_snapppay_installments` follows PR #197's final pending migration `20261128130000_hotel_damoon_data_import`; PR #199's current diff contains no Prisma schema or migration changes.
- Tenant-owned `OrganizationIntegration` records are used for provider identity. The integration catalog scopes SnappPay to `SHOP`; credential references stay in the existing credential-profile field and secrets are not stored in settings or source control.
- Additive lifecycle migration `20261128150000_snapppay_payment_lifecycle` adds a tenant-scoped merchant installment pricing policy and immutable order/payment-request quote snapshot with line-level original and adjusted merchandise amounts. It initializes Aka Shoes at 11% only when no policy row exists; all other tenants default to zero by absence, and any existing Aka Shoes manager value is preserved. No Production migration or seed was run.
- Installment merchandise pricing is a reusable, tenant-owned merchant policy. It uses exact Decimal arithmetic; Aka Shoes' owner-selected initial policy value is 11%, while newly absent policies default to 0%. No percentage is defined by or sent as a SnappPay provider parameter. Delivery fees are not uplifted, and ordinary CASH and BANK_TRANSFER prices stay on their existing path.
- Authorized tenant managers can edit the percentage, including zero. Checkout quotes include the policy version, percentage, ordinary merchandise subtotal and adjusted installment merchandise subtotal in the review token and display the installment price before final confirmation. A changed policy invalidates a stale review.
- Fractional or non-positive whole-Toman installment totals fail closed because the provider amount contract has not yet been validated.
- SnappPay health checks remain blocked and no live provider request is implemented. Tenant provider enablement defaults off and refuses enabling while Self API validation and Stage acceptance are outstanding. Merchant pricing remains subject to the merchant's applicable agreements and contractual compliance; provider approval of exactly 11% is not a standalone gate.
- Checkout includes policy version, applied percentage, original merchandise subtotal, adjusted merchandise subtotal and final payable total in the review token. It persists an immutable quote snapshot with the order and passes the exact finalized payable amount to the existing payment record; the provider lifecycle will reuse it when `PaymentRequest` is created. CASH and BANK_TRANSFER remain unchanged.
- This lifecycle follow-up adds provider-neutral exact-amount verification decisions, callback fingerprint classification, ambiguous-outcome reconciliation routing, safe audit shaping, and explicit cancellation/refund capability blocks. The append-only event ledger provides tenant/integration-scoped hash deduplication and stores no raw callback content. Provider-specific endpoint behavior remains pending.

## Activation gates

1. Obtain and validate the official merchant Self API contract, including authorization, request signing, callbacks, verification, settlement, cancellation, amount units, and idempotency behavior.
2. Confirm the merchant pricing policy complies with its applicable merchant agreement and contractual obligations; the exact 11% price adjustment does not require a separate SnappPay approval gate.
3. Complete Stage acceptance using synthetic orders and provider-issued test credentials.
4. Review and implement the callback, verification, reconciliation, credential-vault resolution, and operational runbooks against the validated contract.
5. Obtain separate owner authorization before changing any rollout setting, credential, Production database, or live integration state.

## Independent acceptance update — 2026-11-29

- The complete historical migration chain through PR #197, PR #201, and `20261128150000_snapppay_payment_lifecycle` applied to disposable PostgreSQL 16. The run preserved an existing PaymentRequest and bank-transfer setting, initialized only the active non-platform `SHOP` tenant with the exact `aka-shoes` slug, preserved a manager-edited policy during repeated initialization, and confirmed no quote/event backfill.
- Database acceptance confirmed immutable quote/event updates are rejected, line arithmetic follows the captured percentage, header totals match line sums, the PaymentRequest binding is tenant-scoped and exact, a linked amount/currency cannot change, and provider-event identity is unique per tenant and integration.
- The existing Retail R2 checkout/fulfillment integration suite passed on disposable PostgreSQL 16 with the repository's explicit PostgreSQL runtime adapter. It also exercises concurrent merchant pricing updates (both serialize successfully with monotonically increasing versions), 11% quote math and stale-token rejection, concurrent provider-event replay, cross-tenant event isolation, transactional rollback, and unique provider-attempt idempotency. The first run using the default Neon runtime correctly refused the local socket; the acceptance run selected PostgreSQL explicitly and used no hosted database.
- TypeScript, Prisma schema validation, and focused ESLint passed after the local acceptance changes. Hosted CI evidence from the previously accepted PR #202 head does not cover these follow-up edits; the updated PR head must receive its own hosted checks.
- Searchwise is outside the active roadmap by owner direction effective 2026-11-29. No Searchwise implementation or branch was started. Preserve PR #200 unchanged; resume Searchwise research or work only after explicit owner authorization.

## Current follow-up boundary

- PR #200 tag search/docs and PR #201 pricing/tenant integration foundation remain separate and unchanged by this lifecycle follow-up.
- The lifecycle PR is based on PR #201. Agent 1 confirmed there is no PR199 migration overlap and no ordering conflict with `20261128150000_snapppay_payment_lifecycle`.
- Durable local callback replay protection is implemented through the digest-only event ledger. Provider transaction identity persistence and authoritative state changes remain pending official Self API details.
- Next action: refresh the updated PR #202 head's required hosted checks and complete financial, security, lifecycle, and checkout acceptance. Searchwise remains suspended pending explicit owner authorization.

No SnappPay purchase is exposed or activated by this change. Bank transfer, cash, guest checkout, customer identity, and existing payment records retain their current behavior.


## Aka Shoes delivery candidate (2026-12-03)

This candidate combines PRs #201, #202 and #204 on reviewed main
1defeb6fd6dd1d582a9fe69172942d5a662a2704. It keeps existing checkout reads independent of
the additive installment tables, preserves an existing manager markup when ordinary settings
are saved, displays Stage and Production credential storage status separately, and adds a
database guard for binding a quote to its exact order and payment request.
The additional migration is 20261203120000_installment_payment_order_binding. The three
historical migration files retain their accepted source.

- The vault scopes credentials to the tenant and integration. Key names follow
  **snapppay.stage.<field>** and **snapppay.production.<field>**, with **client-id**,
  **client-secret**, **username** and **password** as field names. The readiness display
  reports storage status. Configure a separate PAYMENT_CREDENTIAL_VAULT_ACTIVE_KEY_VERSION
  and PAYMENT_CREDENTIAL_VAULT_KEY_V{n} key ring for each environment.
- Production callback URI prepared for routing review:
  <https://www.akashoes.ir/api/retail/v1/payments/snappay/callback>. The reserved POST path
  returns HTTP 503 pending the Self API contract. Confirm the HTTP method, body,
  authentication, acknowledgment and registered URI with SnappPay. Stage requires a
  separate verified HTTPS host, provider base URL and credentials.
- Register the public source address of outbound HTTPS connections from the active Aka Shoes
  app runtime. Verify the Runflare service identity and its static SNAT assignment across
  replicas, restarts and rollouts, then match the SnappPay allowlist. Both storefront hosts
  respond to HTTPS. The exact Runflare egress assignment remains unverified.
- The provider-linked WooCommerce and third-party Laravel sources corroborate broad
  authentication, eligibility, token, verification, settlement, status and cancellation
  operations. The exact Self API wire contract, customer return authentication, authoritative
  financial states, retry rules and allowed post-settlement adjustments remain unresolved.
  Customer installment checkout stays disabled.
- Agent 10 owns integration into main, Production migration and release. Verify the exact
  Production ledger and backup/restore point before applying the additive migrations.
  Provision the credential key ring out of band. Keep checkout disabled during schema and
  ordinary payment smoke tests. A future rollback must first disable new initiation and
  preserve financial evidence and status reconciliation for any accepted in-flight payment.

<!-- BB-AGENT12-SNAPPPAY-CLOSEOUT-20261203:BEGIN -->
## 2026-12-03 — PR310 fixture engineering checkpoint

PR310 combines #201/#202/#204 and adds order-bound snapshot SQL enforcement plus schema-safe ordinary payment reads. Reviewed foundation SHA `90fd0be25589097c310b442b8cbb85fdcfa72e90`; fixture source SHA `d417142429611b319218a06cc504a76b03ece2f3`. Still open/draft/unmerged. New fixture modules `lib/payments/snappay-woocommerce-adapter.server.ts` and `lib/payments/snappay-woocommerce-flow.server.ts`, with 14 deterministic mocked HTTP tests reported passing. Hosted focused regressions, TS, Retail unit/PG/browser, vault PG and migration gap succeeded on this source SHA. Full check status and limitations are in the [Agent 12 checkpoint](../../handoffs/AGENT12-SNAPPPAY-HANDOFF-2026-12-03.md); do not inherit results to later commits. The adapter is HTTPS `.test`-only, injects transport, and uses an abstract fixture attempt store; it is not wired to live checkout, production token persistence or callback. Settlement reported is not paid. No automatic financial replay; status-only inquiry after ambiguity. Merchandise-only exact amounts; no unverified refund/cancel/update implementation. Callback route remains 503 and readiness false. All full gateway release milestones remain pending. Temporary standby awaiting assigned Self API/Stage and egress/registration inputs; no change to Production. Agent 10 controls release. Searchwise LAST priority/deferred. See checkpoint for resume gates and cost policy.
<!-- BB-AGENT12-SNAPPPAY-CLOSEOUT-20261203:END -->
