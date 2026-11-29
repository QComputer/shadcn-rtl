#!/usr/bin/env node
import assert from "node:assert/strict";

const required = ["PGHOST", "PGPORT", "PGDATABASE", "PGUSER", "PGPASSWORD"];
for (const key of required) {
  assert.ok(process.env[key], `${key} is required to construct the PostgreSQL connection URL`);
}

const host = new URL(`postgresql://${process.env.PGHOST}:${process.env.PGPORT}`).host;
const encode = (value) => encodeURIComponent(value).replace(/[!'()*]/g, (char) =>
  `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
);
process.stdout.write(
  `postgresql://${encode(process.env.PGUSER)}:${encode(process.env.PGPASSWORD)}@${host}/${encode(process.env.PGDATABASE)}?schema=public`,
);
