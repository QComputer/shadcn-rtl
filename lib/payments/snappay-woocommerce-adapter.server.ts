import "server-only";

import { wholeTomanToIrr, type FinalizedProviderAmount } from "./provider-lifecycle";

const oauthPath = "/api/online/v1/oauth/token";
const paymentPath = "/api/online/payment/v1";
const jsonLimit = 64 * 1024;
const requestTimeoutMs = 5_000;
const providerToken = /^[\x21-\x7e]{1,2048}$/;
const bearerToken = /^[A-Za-z0-9._~+/-]{1,2048}={0,2}$/;
const callbackReference = /^[A-Za-z0-9_-]{32,128}$/;

type Credentials = Readonly<{ clientId: string; clientSecret: string; username: string; password: string }>;
type FixtureConfig = {
  origin: string;
  redirectOrigins: readonly string[];
  callbackUrl: string;
  credentials: Credentials;
  transport: (request: Request) => Promise<Response>;
  now?: () => number;
};
type CartItem = Readonly<{ id: number; name: string; category: string; count: number; unitIrr: bigint }>;
export type WooCommerceTokenInput = Readonly<{
  amount: FinalizedProviderAmount;
  transactionId: string;
  callbackReference: string;
  cartId: number;
  items: readonly CartItem[];
  mobile?: string;
}>;
export type WooCommercePaymentStatus = "PENDING" | "VERIFY" | "SETTLE" | "REVERT" | "UNKNOWN";

export class SnappPayTransportError extends Error {
  constructor(public readonly code: "HTTP" | "TIMEOUT" | "TRANSPORT" | "INVALID_RESPONSE") {
    super("SnappPay fixture request could not be confirmed.");
    this.name = "SnappPayTransportError";
  }
}

function fixtureUrl(value: string) {
  let url: URL;
  try { url = new URL(value); }
  catch { throw new RangeError("Invalid fixture URL."); }
  if (url.protocol !== "https:" || !url.hostname.endsWith(".test") || url.username || url.password || url.hash) {
    throw new RangeError("SnappPay fixtures require an HTTPS .test URL.");
  }
  return url;
}

function fixtureOrigin(value: string) {
  const url = fixtureUrl(value);
  if (url.pathname !== "/" || url.search) throw new RangeError("A fixture origin cannot include a path or query.");
  return url.origin;
}

function record(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new SnappPayTransportError("INVALID_RESPONSE");
  }
  return value as Record<string, unknown>;
}

export async function readFixtureBody(body: ReadableStream<Uint8Array> | null, limit: number) {
  const reader = body?.getReader();
  if (!reader) throw new SnappPayTransportError("INVALID_RESPONSE");
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        void reader.cancel().catch(() => undefined);
        throw new SnappPayTransportError("INVALID_RESPONSE");
      }
      chunks.push(value);
    }
    return Buffer.concat(chunks);
  } finally {
    reader.releaseLock();
  }
}

async function parseResponse(response: Response) {
  if (!response.ok || response.redirected) {
    void response.body?.cancel().catch(() => undefined);
    throw new SnappPayTransportError("HTTP");
  }
  try {
    const body = await readFixtureBody(response.body, jsonLimit);
    return record(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(body)));
  } catch {
    throw new SnappPayTransportError("INVALID_RESPONSE");
  }
}

function businessSuccess(response: Record<string, unknown>) {
  if (typeof response.successful !== "boolean") throw new SnappPayTransportError("INVALID_RESPONSE");
  return response.successful;
}

function positiveInteger(value: number) {
  return Number.isSafeInteger(value) && value > 0;
}

function numericIrr(amount: bigint) {
  const value = Number(amount);
  if (!positiveInteger(value)) throw new RangeError("IRR must fit in an exact positive JSON integer.");
  return value;
}

/** WooCommerce 1.4.2 evidence only. No default transport, network origin, or runtime registration. */
export function createWooCommerceSnappPayAdapter(config: FixtureConfig) {
  const origin = fixtureOrigin(config.origin);
  const redirectOrigins = new Set(config.redirectOrigins.map(fixtureOrigin));
  const callback = fixtureUrl(config.callbackUrl);
  const credentials = { ...config.credentials };
  if (callback.search || redirectOrigins.size === 0 || !credentials.clientId || credentials.clientId.includes(":") ||
      !credentials.clientSecret || !credentials.username || !credentials.password) {
    throw new RangeError("Incomplete SnappPay fixture configuration.");
  }
  const transport = config.transport;
  const now = config.now ?? Date.now;
  let cached: { token: string; reusableUntil: number } | undefined;
  let refreshing: Promise<string> | undefined;

  async function send(url: URL, init: RequestInit, token?: string) {
    const controller = new AbortController();
    const headers = new Headers(init.headers);
    if (token) headers.set("Authorization", "Bearer " + token);
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const deadline = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new SnappPayTransportError("TIMEOUT"));
          controller.abort();
        }, requestTimeoutMs);
      });
      const exchange = async () => {
        const response = await transport(new Request(url, { ...init, headers, signal: controller.signal, redirect: "error", cache: "no-store" }));
        if (response.status === 401 && token && cached?.token === token) cached = undefined;
        return parseResponse(response);
      };
      return await Promise.race([exchange(), deadline]);
    } catch (error) {
      if (error instanceof SnappPayTransportError) throw error;
      throw new SnappPayTransportError("TRANSPORT");
    } finally {
      clearTimeout(timer);
    }
  }

  async function obtainToken() {
    const basic = Buffer.from(credentials.clientId + ":" + credentials.clientSecret, "utf8").toString("base64");
    const result = await send(new URL(oauthPath, origin), {
      method: "POST",
      headers: { Authorization: "Basic " + basic, "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "password",
        scope: "online-merchant",
        username: credentials.username,
        password: credentials.password,
      }),
    });
    const { access_token: token, expires_in: ttl } = result;
    if (typeof token !== "string" || !bearerToken.test(token) || typeof ttl !== "number" || !positiveInteger(ttl)) {
      throw new SnappPayTransportError("INVALID_RESPONSE");
    }
    // The audited plugin uses seconds. Limit reuse to one hour in this fixture.
    const expiryMs = Math.min(ttl, 3_600) * 1_000;
    cached = { token, reusableUntil: now() + expiryMs - Math.min(30_000, expiryMs / 2) };
    return token;
  }

  function accessToken(): Promise<string> {
    if (cached && now() < cached.reusableUntil) return Promise.resolve(cached.token);
    refreshing ??= obtainToken().finally(() => { refreshing = undefined; });
    return refreshing;
  }

  async function resource(path: string, method: "GET" | "POST", payload: Record<string, unknown>) {
    const url = new URL(path, origin);
    if (method === "GET") {
      for (const [key, value] of Object.entries(payload)) url.searchParams.set(key, String(value));
    }
    const init: RequestInit = { method, headers: { "Content-Type": "application/json" } };
    if (method === "POST") init.body = JSON.stringify(payload);
    return send(url, init, await accessToken());
  }

  function tokenPayload(paymentToken: string) {
    if (!providerToken.test(paymentToken)) throw new RangeError("Invalid fixture payment token.");
    return { paymentToken };
  }

  return {
    async authenticate(): Promise<void> { await accessToken(); },
    async eligibility(amountToman: bigint): Promise<boolean> {
      const result = await resource("/api/online/offer/v1/eligible", "GET", { amount: numericIrr(wholeTomanToIrr(amountToman)) });
      if (!businessSuccess(result)) throw new SnappPayTransportError("INVALID_RESPONSE");
      const { eligible } = record(result.response);
      if (typeof eligible !== "boolean") throw new SnappPayTransportError("INVALID_RESPONSE");
      return eligible;
    },
    async createToken(input: WooCommerceTokenInput) {
      if (input.amount.currency !== "TOMAN" || !input.transactionId || !callbackReference.test(input.callbackReference) ||
          !positiveInteger(input.cartId) || input.items.length === 0 ||
          (input.mobile !== undefined && !/^\+989\d{9}$/.test(input.mobile))) {
        throw new RangeError("Invalid fixture token request.");
      }
      const amountIrr = wholeTomanToIrr(input.amount.amountToman);
      let total = BigInt(0);
      const cartItems = input.items.map(item => {
        if (!positiveInteger(item.id) || !positiveInteger(item.count) || !item.name.trim() || !item.category.trim()) {
          throw new RangeError("Invalid fixture cart item.");
        }
        total += item.unitIrr * BigInt(item.count);
        return { id: item.id, name: item.name, category: item.category, count: item.count, amount: numericIrr(item.unitIrr) };
      });
      if (total !== amountIrr) throw new RangeError("Fixture cart does not match the finalized amount.");
      const returnUrl = new URL(callback);
      returnUrl.searchParams.set("attempt", input.callbackReference);
      const amount = numericIrr(amountIrr);
      const result = await resource(paymentPath + "/token", "POST", {
        amount,
        paymentMethodTypeDto: "INSTALLMENT",
        returnURL: returnUrl.href,
        transactionId: input.transactionId,
        ...(input.mobile === undefined ? {} : { mobile: input.mobile }),
        cartList: [{
          cartId: input.cartId, totalAmount: amount, cartItems,
          taxAmount: 0, shippingAmount: 0, isShipmentIncluded: false, isTaxIncluded: false,
        }],
        discountAmount: 0,
      });
      if (!businessSuccess(result)) throw new SnappPayTransportError("INVALID_RESPONSE");
      const { paymentToken, paymentPageUrl } = record(result.response);
      if (typeof paymentToken !== "string" || !providerToken.test(paymentToken) || typeof paymentPageUrl !== "string") {
        throw new SnappPayTransportError("INVALID_RESPONSE");
      }
      let redirect: URL;
      try { redirect = fixtureUrl(paymentPageUrl); }
      catch { throw new SnappPayTransportError("INVALID_RESPONSE"); }
      if (!redirectOrigins.has(redirect.origin)) throw new SnappPayTransportError("INVALID_RESPONSE");
      return { paymentToken, paymentPageUrl: redirect.href };
    },
    async verify(paymentToken: string): Promise<boolean> {
      return businessSuccess(await resource(paymentPath + "/verify", "POST", tokenPayload(paymentToken)));
    },
    async settle(paymentToken: string): Promise<boolean> {
      return businessSuccess(await resource(paymentPath + "/settle", "POST", tokenPayload(paymentToken)));
    },
    async status(paymentToken: string): Promise<WooCommercePaymentStatus> {
      const result = await resource(paymentPath + "/status", "GET", tokenPayload(paymentToken));
      if (!businessSuccess(result)) return "UNKNOWN";
      const { status } = record(result.response);
      switch (status) {
        case "PENDING":
        case "VERIFY":
        case "SETTLE":
        case "REVERT":
          return status;
        default:
          return "UNKNOWN";
      }
    },
  };
}

export type WooCommerceSnappPayAdapter = ReturnType<typeof createWooCommerceSnappPayAdapter>;
