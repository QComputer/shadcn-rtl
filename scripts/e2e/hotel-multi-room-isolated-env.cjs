/* eslint-disable @typescript-eslint/no-require-imports -- Next process preload */
const path = require("node:path");
const { createRequire } = require("node:module");
const net = require("node:net");
const url = new URL(process.env.DATABASE_URL || "https://invalid.invalid");
const dedicated = /^\/booking_pr2_fresh_[a-f0-9]{10}$/.test(url.pathname);
const ciFixture = process.env.HOTEL_BROWSER_CI_FIXTURE === "1" &&
  url.pathname === "/retail_hero_test" && url.username === "hero_test" &&
  url.password === "local_admin_fixture_only";
if (!["postgres:", "postgresql:"].includes(url.protocol) || url.hostname !== "127.0.0.1" ||
    url.port !== "55439" || (!dedicated && !ciFixture) || url.search || url.hash ||
    process.env.DIRECT_URL !== process.env.DATABASE_URL || process.env.DATABASE_RUNTIME_ADAPTER !== "postgresql" ||
    process.env.VERCEL || process.env.VERCEL_ENV === "production") throw Error("Unsafe Hotel browser database");
const projectRequire = createRequire(path.join(process.cwd(), "package.json"));
const nextRequire = createRequire(projectRequire.resolve("next/package.json"));
nextRequire("@next/env").loadEnvConfig(path.join(__dirname, ".empty-env"), true, { warn() {}, info() {}, error() {} }, true);
const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  const first = Array.isArray(args[0]) ? args[0][0] : args[0];
  const options = typeof first === "object" && first !== null ? first :
    typeof first === "string" && !/^\d+$/.test(first) ? { host: first, port: args[1] } : { port: first, host: args[1] };
  if (!options.path && !["127.0.0.1", "::1", "localhost"].includes(options.host || options.hostname || "localhost")) {
    queueMicrotask(() => this.destroy(Error("External network blocked in Hotel browser acceptance")));
    return this;
  }
  return connect.apply(this, args);
};
