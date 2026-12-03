import assert from "node:assert/strict";
import test from "node:test";
import {
  createWooCommerceSnappPayAdapter,
  SnappPayTransportError,
} from "@/lib/payments/snappay-woocommerce-adapter.server";

type FixtureResponse = Response | (() => Response);
type FixtureCall = {
  method: string;
  url: URL;
  headers: Headers;
  body: string;
  redirect: RequestRedirect;
};

function scriptedHttp(...responses: FixtureResponse[]) {
  const calls: FixtureCall[] = [];
  const transport = async (request: Request): Promise<Response> => {
    const callIndex = calls.length;
    const call = {
      method: request.method,
      url: new URL(request.url),
      headers: request.headers,
      body: "",
      redirect: request.redirect,
    };
    calls.push(call);
    call.body = await request.text();
    const response = responses[callIndex];
    if (!response) throw new Error("Unscripted fixture request");
    return typeof response === "function" ? response() : response;
  };
  return { calls, transport };
}

function fixtureJson(body: unknown, status = 200) {
  return Response.json(body, { status });
}

const fixtureCredentials = {
  clientId: "fixture-client",
  clientSecret: "fixture:#secret",
  username: "fixture+merchant@example.test",
  password: "fixture&=password",
};
const fixtureAccessToken = "fixture-access-token";
const fixturePaymentToken = "fixture-payment-token+/=";
const fixtureAuth = () => fixtureJson({ access_token: fixtureAccessToken, expires_in: 3600 });
const fixtureAccepted = (response: Record<string, unknown> = {}) => fixtureJson({ successful: true, response });
const fixtureOptions = {
  origin: "https://api.provider.test",
  redirectOrigins: ["https://pay.provider.test"],
  callbackUrl: "https://merchant.test/api/callback",
  credentials: fixtureCredentials,
};
const fixturePurchase = {
  amount: { amountToman: BigInt(1_110_000), currency: "TOMAN" as const },
  transactionId: "fixture-attempt-01",
  callbackReference: "r1a2b3c4d5e6f7g8h9i0j1k2l3m4n5o6",
  cartId: 1001,
  items: [{ id: 101, name: "Fixture shoe", category: "Shoes", count: 2, unitIrr: BigInt(5_550_000) }],
};
const approvedRedirect = "https://pay.provider.test/installments";
const tokenResponse = (paymentPageUrl = approvedRedirect) => fixtureAccepted({
  paymentToken: fixturePaymentToken,
  paymentPageUrl,
});

test("a transport that never answers is aborted at the deadline without a second settlement", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let entered!: (request: Request) => void;
  const pendingRequest = new Promise<Request>(resolve => { entered = resolve; });
  let settlements = 0;
  const adapter = createWooCommerceSnappPayAdapter({
    ...fixtureOptions,
    async transport(request) {
      if (new URL(request.url).pathname.endsWith("/oauth/token")) return fixtureAuth();
      settlements += 1;
      entered(request);
      return new Promise<Response>(() => {});
    },
  });
  const failure = assert.rejects(adapter.settle(fixturePaymentToken), { code: "TIMEOUT" });
  const request = await pendingRequest;
  t.mock.timers.tick(5_000);
  await failure;
  assert.equal(request.signal.aborted, true);
  assert.equal(settlements, 1);
});

test("uses one OAuth request and an amount-only IRR eligibility query", async () => {
  const http = scriptedHttp(fixtureAuth(), fixtureAccepted({ eligible: true }), fixtureAccepted({ eligible: false }));
  const adapter = createWooCommerceSnappPayAdapter({ ...fixtureOptions, transport: http.transport });
  await Promise.all([adapter.authenticate(), adapter.authenticate()]);
  assert.equal(await adapter.eligibility(BigInt(1_110_000)), true);
  assert.equal(await adapter.eligibility(BigInt(1_110_000)), false);

  assert.deepEqual(http.calls.map(({ method, url }) => [method, url.href]), [
    ["POST", "https://api.provider.test/api/online/v1/oauth/token"],
    ["GET", "https://api.provider.test/api/online/offer/v1/eligible?amount=11100000"],
    ["GET", "https://api.provider.test/api/online/offer/v1/eligible?amount=11100000"],
  ]);
  assert.equal(
    http.calls[0]?.headers.get("authorization"),
    "Basic " + Buffer.from("fixture-client:fixture:#secret").toString("base64"),
  );
  assert.match(http.calls[0]?.headers.get("content-type") ?? "", /^application\/x-www-form-urlencoded/);
  assert.deepEqual(Object.fromEntries(new URLSearchParams(http.calls[0]?.body)), {
    grant_type: "password",
    scope: "online-merchant",
    username: fixtureCredentials.username,
    password: fixtureCredentials.password,
  });
  assert(http.calls.every(call => call.redirect !== "follow"));
  assert(http.calls.slice(1).every(call => call.headers.get("authorization") === "Bearer " + fixtureAccessToken));
});

test("creates a WooCommerce-observed installment token from exact frozen merchandise", async () => {
  const http = scriptedHttp(fixtureAuth(), tokenResponse());
  const adapter = createWooCommerceSnappPayAdapter({ ...fixtureOptions, transport: http.transport });
  assert.deepEqual(await adapter.createToken(fixturePurchase), {
    paymentToken: fixturePaymentToken,
    paymentPageUrl: approvedRedirect,
  });
  const create = http.calls.at(-1)!;
  assert.equal(create.url.href, "https://api.provider.test/api/online/payment/v1/token");
  assert.equal(create.method, "POST");
  assert.match(create.headers.get("content-type") ?? "", /^application\/json/);
  assert.deepEqual(JSON.parse(create.body), {
    amount: 11_100_000,
    paymentMethodTypeDto: "INSTALLMENT",
    returnURL: "https://merchant.test/api/callback?attempt=" + fixturePurchase.callbackReference,
    transactionId: fixturePurchase.transactionId,
    cartList: [{
      cartId: 1001,
      totalAmount: 11_100_000,
      cartItems: [{ id: 101, name: "Fixture shoe", category: "Shoes", count: 2, amount: 5_550_000 }],
      taxAmount: 0,
      shippingAmount: 0,
      isShipmentIncluded: false,
      isTaxIncluded: false,
    }],
    discountAmount: 0,
  });
});

test("rejects amounts in conflict with the frozen cart before making requests", async () => {
  const http = scriptedHttp();
  const adapter = createWooCommerceSnappPayAdapter({ ...fixtureOptions, transport: http.transport });
  await assert.rejects(async () => adapter.createToken({
    ...fixturePurchase,
    amount: { amountToman: BigInt(1_110_001), currency: "TOMAN" },
  }));
  assert.equal(http.calls.length, 0);
});

test("redirects require HTTPS and an exact configured origin", async () => {
  for (const unsafeUrl of [
    "https://pay.provider.test.unapproved.test/installments",
    "http://pay.provider.test/installments",
    "https://user:pass@pay.provider.test/installments",
  ]) {
    const http = scriptedHttp(fixtureAuth(), tokenResponse(unsafeUrl));
    const adapter = createWooCommerceSnappPayAdapter({ ...fixtureOptions, transport: http.transport });
    await assert.rejects(() => adapter.createToken(fixturePurchase), SnappPayTransportError);
    assert.equal(http.calls.length, 2);
  }
});

test("verified and settled responses are distinct from status and unrecognized states", async () => {
  const http = scriptedHttp(
    fixtureAuth(),
    fixtureAccepted(),
    fixtureJson({ successful: false, errorData: { message: "provider text is opaque" } }),
    fixtureAccepted({ status: "VERIFY" }),
    fixtureAccepted({ status: "SETTLE" }),
    fixtureAccepted({ status: "UNRECOGNIZED" }),
  );
  const adapter = createWooCommerceSnappPayAdapter({ ...fixtureOptions, transport: http.transport });
  assert.equal(await adapter.verify(fixturePaymentToken), true);
  assert.equal(await adapter.settle(fixturePaymentToken), false);
  assert.equal(await adapter.status(fixturePaymentToken), "VERIFY");
  assert.equal(await adapter.status(fixturePaymentToken), "SETTLE");
  assert.equal(await adapter.status(fixturePaymentToken), "UNKNOWN");
  assert.deepEqual(http.calls.slice(1).map(call => [call.method, call.url.pathname]), [
    ["POST", "/api/online/payment/v1/verify"],
    ["POST", "/api/online/payment/v1/settle"],
    ["GET", "/api/online/payment/v1/status"],
    ["GET", "/api/online/payment/v1/status"],
    ["GET", "/api/online/payment/v1/status"],
  ]);
  for (const call of http.calls.slice(1, 3)) {
    assert.deepEqual(JSON.parse(call.body), { paymentToken: fixturePaymentToken });
  }
  for (const call of http.calls.slice(3)) {
    assert.deepEqual(Object.fromEntries(call.url.searchParams), { paymentToken: fixturePaymentToken });
  }
});

test("a financial 401 ends the mutation and redacts the provider payload", async () => {
  const sensitiveMessage = "synthetic-provider-secret";
  const http = scriptedHttp(fixtureAuth(), fixtureJson({ errorData: { message: sensitiveMessage } }, 401));
  const adapter = createWooCommerceSnappPayAdapter({ ...fixtureOptions, transport: http.transport });
  await assert.rejects(() => adapter.settle(fixturePaymentToken), error => {
    assert(error instanceof SnappPayTransportError);
    assert(!error.message.includes(sensitiveMessage));
    assert(!error.message.includes(fixturePaymentToken));
    return true;
  });
  assert.deepEqual(http.calls.map(call => call.url.pathname), [
    "/api/online/v1/oauth/token",
    "/api/online/payment/v1/settle",
  ]);
});

test("rejects a provider origin outside the offline fixture namespace", () => {
  const http = scriptedHttp();
  assert.throws(() => createWooCommerceSnappPayAdapter({
    ...fixtureOptions,
    origin: "https://api.snapppay.ir",
    transport: http.transport,
  }));
  assert.equal(http.calls.length, 0);
});

test("auth cache belongs to one configuration and expires deterministically", async () => {
  const alternateToken = "fixture-other-merchant-access-token";
  const renewedToken = "fixture-renewed-access-token";
  const http = scriptedHttp(
    fixtureAuth(),
    fixtureJson({ access_token: alternateToken, expires_in: 3600 }),
    fixtureAccepted({ eligible: true }),
    fixtureJson({ access_token: renewedToken, expires_in: 3600 }),
    fixtureAccepted({ eligible: true }),
  );
  let now = 0;
  const adapter = createWooCommerceSnappPayAdapter({ ...fixtureOptions, transport: http.transport, now: () => now });
  const alternate = createWooCommerceSnappPayAdapter({
    ...fixtureOptions,
    credentials: { ...fixtureCredentials, clientId: "fixture-other-merchant" },
    transport: http.transport,
    now: () => now,
  });
  await adapter.authenticate();
  await alternate.authenticate();
  assert.equal(await alternate.eligibility(BigInt(1_110_000)), true);
  now = 3_601_000;
  assert.equal(await adapter.eligibility(BigInt(1_110_000)), true);
  assert.deepEqual(http.calls.map(call => call.headers.get("authorization")), [
    "Basic " + Buffer.from("fixture-client:fixture:#secret").toString("base64"),
    "Basic " + Buffer.from("fixture-other-merchant:fixture:#secret").toString("base64"),
    "Bearer " + alternateToken,
    "Basic " + Buffer.from("fixture-client:fixture:#secret").toString("base64"),
    "Bearer " + renewedToken,
  ]);
});

test("rejects malformed or oversized provider replies without replaying token creation", async () => {
  for (const unexpectedReply of [
    () => new Response("<html>fixture upstream error</html>"),
    () => fixtureAccepted({ paymentToken: fixturePaymentToken, paymentPageUrl: approvedRedirect, extra: "x".repeat(65_536) }),
    () => { throw new Error("fixture-only failure containing " + fixturePaymentToken); },
  ]) {
    const http = scriptedHttp(fixtureAuth(), unexpectedReply);
    const adapter = createWooCommerceSnappPayAdapter({ ...fixtureOptions, transport: http.transport });
    await assert.rejects(() => adapter.createToken(fixturePurchase), error => {
      assert(error instanceof SnappPayTransportError);
      assert(!error.message.includes(fixturePaymentToken));
      return true;
    });
    assert.equal(http.calls.length, 2);
    assert.equal(http.calls.at(-1)?.url.pathname, "/api/online/payment/v1/token");
  }
});
