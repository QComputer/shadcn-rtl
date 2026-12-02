import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { normalizeBuildRevision, resolveBuildRevision } from "@/scripts/build/deployment-revision";
import { normalizeDeploymentRevision } from "@/lib/deployment-revision.server";

const sourceSha = "ABCDEF0123456789ABCDEF0123456789ABCDEF01";

test("build revision preserves the full exact Git checkout SHA", () => {
  assert.equal(resolveBuildRevision({ env: {}, readGitHead: () => sourceSha }), "abcdef0123456789abcdef0123456789abcdef01");
});

test("trusted Docker build revision is used when source-only context has no Git metadata", () => {
  const context = mkdtempSync(join(tmpdir(), "runflare-source-only-"));
  try {
    assert.equal(resolveBuildRevision({ env: {}, gitContext: context }), "");
    assert.equal(resolveBuildRevision({
      env: { APP_BUILD_REVISION: sourceSha },
      gitContext: context,
    }), "abcdef0123456789abcdef0123456789abcdef01");
  } finally {
    rmSync(context, { recursive: true, force: true });
  }
});

test("documented GitHub Actions SHA is used only in Actions when Git metadata is absent", () => {
  const env = { GITHUB_ACTIONS: "true", GITHUB_SHA: sourceSha };
  assert.equal(resolveBuildRevision({ env, readGitHead: () => null }), "abcdef0123456789abcdef0123456789abcdef01");
  assert.equal(resolveBuildRevision({ env: { ...env, GITHUB_ACTIONS: "false" }, readGitHead: () => null }), "");
});

test("revision disagreement and malformed trusted metadata fail closed", () => {
  const env = { GITHUB_ACTIONS: "true", GITHUB_SHA: "1".repeat(40) };
  assert.throws(() => resolveBuildRevision({ env, readGitHead: () => sourceSha }), /does not match/);
  assert.throws(() => resolveBuildRevision({
    env: { APP_BUILD_REVISION: "short-sha" },
    readGitHead: () => null,
  }), /40-character/);
  assert.throws(() => resolveBuildRevision({
    env: { APP_BUILD_REVISION: "1".repeat(40) },
    readGitHead: () => sourceSha,
  }), /does not match/);
  assert.equal(resolveBuildRevision({ env: {}, readGitHead: () => null }), "");
  assert.equal(normalizeBuildRevision("unknown"), null);
  assert.equal(normalizeBuildRevision("1".repeat(39)), null);
  assert.equal(normalizeBuildRevision("1".repeat(40)), "1".repeat(12));
  assert.equal(normalizeDeploymentRevision("unknown"), null);
  assert.equal(normalizeDeploymentRevision("A".repeat(40)), "a".repeat(40));
});
