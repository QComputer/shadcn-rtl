import http from "node:http";
import https from "node:https";
import { readFileSync } from "node:fs";

const listenPort = Number(process.env.TENANT_PWA_HTTPS_PROXY_PORT || "443");
const upstreamPort = Number(process.env.TENANT_PWA_HTTPS_UPSTREAM_PORT || "3000");
const keyPath = process.env.TENANT_PWA_HTTPS_KEY;
const certPath = process.env.TENANT_PWA_HTTPS_CERT;
if (!Number.isInteger(listenPort) || listenPort < 1 || listenPort > 65535 ||
  !Number.isInteger(upstreamPort) || upstreamPort < 1 || upstreamPort > 65535 || !keyPath || !certPath) {
  throw new Error("Tenant PWA HTTPS proxy requires valid ports and task-local TLS key/certificate paths");
}

// This fixture proxy must never serve arbitrary tenants or non-loopback clients.
const allowedHosts = new Set(["alpha", "beta", "gamma", "delta", "epsilon", "inactive", "unverified", "incomplete", "unknown", "broken"].map(name => `tenant-${name}.pwa-ci.localhost`));

const server = https.createServer({ key: readFileSync(keyPath), cert: readFileSync(certPath) }, (request, response) => {
  const host = String(request.headers.host || "").toLowerCase();
  const sni = String(request.socket.servername || "").toLowerCase();
  if (!allowedHosts.has(host) || sni !== host) {
    response.writeHead(421, { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" });
    response.end("Unknown synthetic tenant host");
    return;
  }

  const headers = Object.fromEntries(Object.entries(request.headers).filter(([name]) => {
    const lower = name.toLowerCase();
    return lower !== "forwarded" && lower !== "x-real-ip" && !lower.startsWith("x-forwarded-") && !lower.startsWith("x-bazar-") && !lower.startsWith("x-bazarbaaz-") && !lower.startsWith("x-internal-");
  }));
  const upstream = http.request({
    hostname: "127.0.0.1",
    port: upstreamPort,
    method: request.method,
    path: request.url,
    headers: { ...headers, host, "x-forwarded-host": host, "x-forwarded-proto": "https" },
  }, (upstreamResponse) => {
    response.writeHead(upstreamResponse.statusCode || 502, upstreamResponse.headers);
    upstreamResponse.pipe(response);
  });
  upstream.on("error", () => {
    if (!response.headersSent) response.writeHead(502, { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" });
    response.end("Synthetic tenant upstream unavailable");
  });
  request.pipe(upstream);
});

server.listen(listenPort, "127.0.0.1", () => {
  process.stdout.write(`Synthetic tenant TLS proxy listening on ${listenPort}\n`);
});
