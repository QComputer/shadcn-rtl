import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import test from "node:test";

const helper = fileURLToPath(new URL("../../docker/runflare-database-url.mjs", import.meta.url));

test("Runflare PostgreSQL URL encodes credentials and database components", () => {
  const result = spawnSync(process.execPath, [helper], {
    env: {
      ...process.env,
      PGHOST: "maindb-uvy-service",
      PGPORT: "5432",
      PGDATABASE: "maindbfsi_db",
      PGUSER: "postgres user",
      PGPASSWORD: "secret:/?@%#",
    },
    encoding: "utf8",
  });

  assert.equal(result.status, 0, result.stderr);
  const url = new URL(result.stdout);
  assert.equal(url.protocol, "postgresql:");
  assert.equal(url.hostname, "maindb-uvy-service");
  assert.equal(url.port, "5432");
  assert.equal(url.pathname, "/maindbfsi_db");
  assert.equal(decodeURIComponent(url.username), "postgres user");
  assert.equal(decodeURIComponent(url.password), "secret:/?@%#");
  assert.equal(url.searchParams.get("schema"), "public");
});

test("Runflare PostgreSQL URL fails closed when credentials are missing", () => {
  const result = spawnSync(process.execPath, [helper], {
    env: { PATH: process.env.PATH },
    encoding: "utf8",
  });

  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /PGHOST is required/);
  assert.equal(result.stdout, "");
});
