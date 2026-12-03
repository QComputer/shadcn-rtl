import "server-only";

import { createHash, randomBytes } from "node:crypto";
import { decideCallbackReplay, fingerprintProviderCallback, type FinalizedProviderAmount } from "./provider-lifecycle";
import { readFixtureBody, type WooCommerceSnappPayAdapter, type WooCommerceTokenInput } from "./snappay-woocommerce-adapter.server";

type Scope = Readonly<{ organizationId: string; providerIntegrationId: string }>;
type Phase =
  | "CREATED" | "CREATING" | "AWAITING_CALLBACK" | "VERIFYING" | "SETTLING"
  | "RECONCILIATION_REQUIRED" | "SETTLEMENT_REPORTED" | "INELIGIBLE";

export type WooCommerceFixtureAttempt = Readonly<Scope & {
  id: string;
  phase: Phase;
  amount: FinalizedProviderAmount;
  cart: Pick<WooCommerceTokenInput, "cartId" | "items" | "mobile">;
  transactionId: string;
  paymentToken?: string;
  callbackDigest?: string;
}>;

type Transition = {
  from: Phase;
  to: Phase;
  callbackReferenceDigest?: string;
  callbackDigest?: string;
  paymentToken?: string;
};

/** The fixture store models atomic, tenant-scoped claims and private token persistence. */
export type WooCommerceFixtureAttemptStore = {
  read(scope: Scope, id: string): Promise<WooCommerceFixtureAttempt | null>;
  findByCallback(scope: Scope, referenceDigest: string): Promise<WooCommerceFixtureAttempt | null>;
  transition(scope: Scope, id: string, change: Transition): Promise<boolean>;
};

const referenceHash = (value: string) => createHash("sha256").update(value, "utf8").digest("hex");

export function createWooCommerceSnappPayFixtureFlow(
  scope: Scope,
  adapter: WooCommerceSnappPayAdapter,
  store: WooCommerceFixtureAttemptStore,
) {
  const tenant = { ...scope };
  if (!tenant.organizationId || !tenant.providerIntegrationId) throw new RangeError("Missing fixture payment scope.");
  const owns = (attempt: WooCommerceFixtureAttempt | null): attempt is WooCommerceFixtureAttempt =>
    attempt !== null && attempt.organizationId === tenant.organizationId &&
    attempt.providerIntegrationId === tenant.providerIntegrationId;

  return {
    async initiate(id: string) {
      const attempt = await store.read(tenant, id);
      if (!owns(attempt) || attempt.id !== id || attempt.phase !== "CREATED") return { kind: "UNAVAILABLE" } as const;
      const callbackReference = randomBytes(32).toString("base64url");
      if (!await store.transition(tenant, id, {
        from: "CREATED", to: "CREATING", callbackReferenceDigest: referenceHash(callbackReference),
      })) return { kind: "UNAVAILABLE" } as const;

      let issued: Awaited<ReturnType<WooCommerceSnappPayAdapter["createToken"]>> | undefined;
      try {
        if (await adapter.eligibility(attempt.amount.amountToman)) {
          issued = await adapter.createToken({
            cartId: attempt.cart.cartId, items: attempt.cart.items, mobile: attempt.cart.mobile,
            amount: attempt.amount, transactionId: attempt.transactionId, callbackReference,
          });
        }
      } catch {
        await store.transition(tenant, id, { from: "CREATING", to: "RECONCILIATION_REQUIRED" });
        return { kind: "RECONCILIATION_REQUIRED" } as const;
      }
      if (!issued) {
        await store.transition(tenant, id, { from: "CREATING", to: "INELIGIBLE" });
        return { kind: "UNAVAILABLE" } as const;
      }

      // Never return the redirect unless the exact private provider token was persisted.
      const saved = await store.transition(tenant, id, {
        from: "CREATING", to: "AWAITING_CALLBACK", paymentToken: issued.paymentToken,
      });
      return saved ? { kind: "REDIRECT", url: issued.paymentPageUrl } as const : { kind: "RECONCILIATION_REQUIRED" } as const;
    },

    async handleCallback(request: Request) {
      const references = new URL(request.url).searchParams.getAll("attempt");
      const contentType = request.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase();
      if (request.method !== "POST" || contentType !== "application/x-www-form-urlencoded" ||
          references.length !== 1 || !/^[A-Za-z0-9_-]{43}$/.test(references[0]!)) {
        return { kind: "IGNORED" } as const;
      }
      let body: Buffer;
      try { body = await readFixtureBody(request.body, 2_048); }
      catch { return { kind: "IGNORED" } as const; }
      const states = new URLSearchParams(body.toString("utf8")).getAll("state");
      // A browser return can initiate verification. It cannot prove a payment or cancel one.
      if (states.length !== 1 || states[0] !== "OK") return { kind: "IGNORED" } as const;

      const attempt = await store.findByCallback(tenant, referenceHash(references[0]!));
      if (!owns(attempt)) return { kind: "IGNORED" } as const;
      const digest = fingerprintProviderCallback(body);
      const replay = decideCallbackReplay(attempt.callbackDigest ?? null, digest);
      if (replay === "REJECT_CONFLICT") return { kind: "IGNORED" } as const;
      if (replay === "IGNORE_EXACT_REPLAY") return { kind: "REPLAY" } as const;
      if (attempt.phase !== "AWAITING_CALLBACK" || !attempt.paymentToken ||
          !await store.transition(tenant, attempt.id, {
            from: "AWAITING_CALLBACK", to: "VERIFYING", callbackDigest: digest,
          })) return { kind: "IGNORED" } as const;

      const verified = await adapter.verify(attempt.paymentToken).catch(() => false);
      if (!verified) {
        await store.transition(tenant, attempt.id, { from: "VERIFYING", to: "RECONCILIATION_REQUIRED" });
        return { kind: "RECONCILIATION_REQUIRED" } as const;
      }
      if (!await store.transition(tenant, attempt.id, { from: "VERIFYING", to: "SETTLING" })) {
        return { kind: "RECONCILIATION_REQUIRED" } as const;
      }
      const settled = await adapter.settle(attempt.paymentToken).catch(() => false);
      const saved = await store.transition(tenant, attempt.id, {
        from: "SETTLING", to: settled ? "SETTLEMENT_REPORTED" : "RECONCILIATION_REQUIRED",
      });
      return settled && saved ? { kind: "SETTLEMENT_REPORTED" } as const : { kind: "RECONCILIATION_REQUIRED" } as const;
    },

    async reconcile(id: string) {
      const attempt = await store.read(tenant, id);
      if (!owns(attempt) || attempt.id !== id || !attempt.paymentToken) {
        return { kind: "RECONCILIATION_REQUIRED", observedStatus: "UNKNOWN" } as const;
      }
      // The observed status envelope does not establish order/amount binding. Never
      // advance financial state or repeat a mutation on recovered status alone.
      const observedStatus = await adapter.status(attempt.paymentToken).catch(() => "UNKNOWN" as const);
      return { kind: "RECONCILIATION_REQUIRED", observedStatus } as const;
    },
  };
}
