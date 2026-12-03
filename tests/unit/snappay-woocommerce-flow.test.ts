import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { createWooCommerceSnappPayAdapter } from "@/lib/payments/snappay-woocommerce-adapter.server";
import {
  createWooCommerceSnappPayFixtureFlow,
  type WooCommerceFixtureAttempt,
  type WooCommerceFixtureAttemptStore,
} from "@/lib/payments/snappay-woocommerce-flow.server";

const scope = { organizationId: "tenant-a", providerIntegrationId: "integration-a" };
const merchant = "https://merchant.test/api/callback";
const token = "stored-fixture-token";
const cart = { cartId: 7, items: [{ id: 21, name: "Synthetic shoe", category: "Shoes", count: 2, unitIrr: BigInt(550) }] };
const settlement = new URL("/customer", "https://pay.provider.test").href;

function fixture(options: { loseSettle?: boolean; rejectVerify?: boolean; loseCreate?: boolean; failTokenWrite?: boolean } = {}) {
  let attempt: WooCommerceFixtureAttempt = {
    ...scope, id: "attempt-a", transactionId: "synthetic-transaction",
    cart, amount: { currency: "TOMAN", amountToman: BigInt(110) }, phase: "CREATED",
  };
  let referenceDigest: string | undefined;
  let callbackUrl: string | undefined;
  const calls: string[] = [];
  const matches = (candidate: typeof scope) =>
    candidate.organizationId === scope.organizationId && candidate.providerIntegrationId === scope.providerIntegrationId;
  const store: WooCommerceFixtureAttemptStore = {
    async read(candidate, id) { return matches(candidate) && id === attempt.id ? attempt : null; },
    async findByCallback(candidate, digest) {
      return matches(candidate) && referenceDigest === digest ? attempt : null;
    },
    async transition(candidate, id, change) {
      if (!matches(candidate) || id !== attempt.id || attempt.phase !== change.from) return false;
      if (options.failTokenWrite && change.paymentToken) return false;
      referenceDigest = change.callbackReferenceDigest ?? referenceDigest;
      attempt = {
        ...attempt, phase: change.to, paymentToken: change.paymentToken ?? attempt.paymentToken,
        callbackDigest: change.callbackDigest ?? attempt.callbackDigest,
      };
      return true;
    },
  };
  const adapter = createWooCommerceSnappPayAdapter({
    origin: "https://api.provider.test", redirectOrigins: ["https://pay.provider.test"], callbackUrl: merchant,
    credentials: { clientId: "test-id", clientSecret: "test-secret", username: "test-name", password: "test-password" },
    async transport(request) {
      const url = new URL(request.url);
      const endpoint = url.pathname.split("/").at(-1)!;
      calls.push(request.method + " " + endpoint);
      if (url.pathname.endsWith("/oauth/token")) return Response.json({ access_token: "fixture-auth", expires_in: 300 });
      if (endpoint === "eligible") return Response.json({ successful: true, response: { eligible: true } });
      if (endpoint === "token") {
        const payload = await request.json() as { returnURL: string };
        callbackUrl = payload.returnURL;
        if (options.loseCreate) throw new Error("synthetic response lost");
        return Response.json({ successful: true, response: { paymentToken: token, paymentPageUrl: settlement } });
      }
      if (endpoint === "status") {
        assert.equal(url.searchParams.get("paymentToken"), token);
        return Response.json({ successful: true, response: { status: "SETTLE" } });
      }
      assert.deepEqual(await request.json(), { paymentToken: token });
      if (endpoint === "verify") return Response.json({ successful: !options.rejectVerify });
      assert.equal(endpoint, "settle");
      if (options.loseSettle) throw new Error("synthetic response lost");
      return Response.json({ successful: true });
    },
  });
  const flow = createWooCommerceSnappPayFixtureFlow(scope, adapter, store);
  return {
    flow, calls, store, adapter, phase: () => attempt.phase,
    callback(body = "state=OK", mutate?: (url: URL) => void, contentType = "application/x-www-form-urlencoded") {
      assert.ok(callbackUrl);
      const url = new URL(callbackUrl);
      mutate?.(url);
      return new Request(url, { method: "POST", headers: { "content-type": contentType }, body });
    },
    storedDigest: () => referenceDigest,
    paymentToken: () => attempt.paymentToken,
  };
}

test("only one concurrent initiation creates a provider token, and the redirect follows durable storage", async () => {
  const box = fixture();
  const results = await Promise.all([box.flow.initiate("attempt-a"), box.flow.initiate("attempt-a")]);
  assert.deepEqual(results, [{ kind: "REDIRECT", url: settlement }, { kind: "UNAVAILABLE" }]);
  assert.deepEqual(box.calls, ["POST token", "GET eligible", "POST token"]);
  assert.equal(box.phase(), "AWAITING_CALLBACK");
  assert.equal(box.paymentToken(), token);
  const reference = new URL(box.callback().url).searchParams.get("attempt")!;
  assert.equal(box.storedDigest(), createHash("sha256").update(reference).digest("hex"));
  assert.notEqual(box.storedDigest(), reference);

  const failedWrite = fixture({ failTokenWrite: true });
  assert.deepEqual(await failedWrite.flow.initiate("attempt-a"), { kind: "RECONCILIATION_REQUIRED" });
  assert.deepEqual(await failedWrite.flow.initiate("attempt-a"), { kind: "UNAVAILABLE" });
  assert.equal(failedWrite.paymentToken(), undefined);
  assert.equal(failedWrite.calls.length, 3);
});

test("only the correct scoped callback can claim verification, and racing returns settle once", async () => {
  const box = fixture();
  await box.flow.initiate("attempt-a");
  const foreign = createWooCommerceSnappPayFixtureFlow({ ...scope, organizationId: "tenant-b" }, box.adapter, box.store);
  assert.deepEqual(await foreign.handleCallback(box.callback()), { kind: "IGNORED" });
  assert.deepEqual(await box.flow.handleCallback(box.callback("state=FAILED")), { kind: "IGNORED" });
  assert.deepEqual(await box.flow.handleCallback(box.callback("state=OK&state=FAILED")), { kind: "IGNORED" });
  assert.deepEqual(await box.flow.handleCallback(box.callback("state=OK", url => url.searchParams.append("attempt", "duplicate"))), { kind: "IGNORED" });
  assert.deepEqual(await box.flow.handleCallback(box.callback("state=OK", undefined, "application/json")), { kind: "IGNORED" });
  assert.deepEqual(await box.flow.handleCallback(box.callback("state=OK&payload=" + "a".repeat(2_050))), { kind: "IGNORED" });
  assert.equal(box.calls.length, 3);

  const returned = await Promise.all([box.flow.handleCallback(box.callback()), box.flow.handleCallback(box.callback())]);
  assert.equal(returned.filter(result => result.kind === "SETTLEMENT_REPORTED").length, 1);
  assert.deepEqual(await box.flow.handleCallback(box.callback()), { kind: "REPLAY" });
  assert.deepEqual(await box.flow.handleCallback(box.callback("state=OK&amount=0")), { kind: "IGNORED" });
  assert.deepEqual(box.calls.slice(3), ["POST verify", "POST settle"]);
  assert.equal(box.phase(), "SETTLEMENT_REPORTED");
});

test("unconfirmed verification or settlement only permits status inquiry and never declares payment", async () => {
  for (const options of [{ loseSettle: true }, { rejectVerify: true }]) {
    const box = fixture(options);
    await box.flow.initiate("attempt-a");
    assert.deepEqual(await box.flow.handleCallback(box.callback()), { kind: "RECONCILIATION_REQUIRED" });
    assert.equal(box.phase(), "RECONCILIATION_REQUIRED");
    assert.deepEqual(await box.flow.handleCallback(box.callback()), { kind: "REPLAY" });
    assert.deepEqual(await box.flow.reconcile("attempt-a"), { kind: "RECONCILIATION_REQUIRED", observedStatus: "SETTLE" });
    assert.equal(box.phase(), "RECONCILIATION_REQUIRED");
    assert.deepEqual(box.calls.slice(3), options.loseSettle ? ["POST verify", "POST settle", "GET status"] : ["POST verify", "GET status"]);
  }
});

test("a lost token creation response leaves the original attempt reserved without a retry", async () => {
  const box = fixture({ loseCreate: true });
  assert.deepEqual(await box.flow.initiate("attempt-a"), { kind: "RECONCILIATION_REQUIRED" });
  assert.deepEqual(await box.flow.initiate("attempt-a"), { kind: "UNAVAILABLE" });
  assert.deepEqual(await box.flow.reconcile("attempt-a"), { kind: "RECONCILIATION_REQUIRED", observedStatus: "UNKNOWN" });
  assert.equal(box.phase(), "RECONCILIATION_REQUIRED");
  assert.equal(box.calls.length, 3);
});
