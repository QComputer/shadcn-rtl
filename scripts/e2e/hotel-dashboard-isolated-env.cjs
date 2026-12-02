/* eslint-disable @typescript-eslint/no-require-imports -- isolated Next process preload */
"use strict";
const net = require("node:net");
const path = require("node:path");
const { createRequire } = require("node:module");

const expectedPort = process.env.LOCAL_PRISMA_EXPECTED_PORT || "";
const database = "retail_hero_test";
for (const key of ["DATABASE_URL", "DIRECT_URL"]) {
  let url;
  try { url = new URL(process.env[key] || ""); }
  catch { throw new Error(`${key} is required for isolated Hotel dashboard acceptance.`); }
  if (!/^postgres(ql)?:$/.test(url.protocol) || url.hostname !== "127.0.0.1" || !/^\d{1,5}$/.test(url.port)
    || url.port !== expectedPort || url.pathname !== `/${database}` || url.username !== "hero_test"
    || url.password !== "local_admin_fixture_only" || url.search || url.hash) {
    throw new Error(`${key} must target the task-owned loopback Hotel dashboard fixture.`);
  }
}
if (process.env.NODE_ENV !== "development" || process.env.VERCEL_ENV === "production" || process.env.VERCEL
  || expectedPort === "" || process.env.RETAIL_HERO_EXPECTED_DATABASE !== database
  || process.env.DATABASE_RUNTIME_ADAPTER !== "postgresql" || process.env.DATABASE_URL !== process.env.DIRECT_URL) {
  throw new Error("Hotel dashboard isolated database guard is missing or unsafe.");
}

const originalConnect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  const first = Array.isArray(args[0]) ? args[0][0] : args[0];
  if (typeof first === "string" && !/^\d+$/.test(first) && typeof args[1] !== "number") return originalConnect.apply(this, args);
  const options = typeof first === "object" && first !== null
    ? first
    : typeof first === "string" && !/^\d+$/.test(first)
      ? { host: first, port: args[1] }
      : { port: first, host: args[1] };
  if (options.path) return originalConnect.apply(this, args);
  const host = options.host || options.hostname || "localhost";
  if (!["127.0.0.1", "::1", "localhost"].includes(host) && !String(host).endsWith(".localhost")) {
    queueMicrotask(() => this.destroy(Object.assign(new Error("HOTEL_DASHBOARD_EXTERNAL_NETWORK_BLOCKED"), { code: "HOTEL_DASHBOARD_EXTERNAL_NETWORK_BLOCKED" })));
    return this;
  }
  return originalConnect.apply(this, args);
};

process.env.NODE_ENV = "development";
const requireFromProject = createRequire(path.join(process.cwd(), "scripts", "e2e", "hotel-dashboard-isolated-env.cjs"));
const requireFromNext = createRequire(requireFromProject.resolve("next/package.json"));
const { loadEnvConfig } = requireFromNext("@next/env");
loadEnvConfig(path.join(__dirname, ".empty-env"), true, { warn() {}, info() {}, error() {} }, true);
