import { readFileSync } from "node:fs";

const FULL_COMMIT_SHA = /^[0-9a-f]{40}$/i;

export function normalizeDeploymentRevision(revision: string | null | undefined): string | null {
  if (!revision || revision === "unknown" || !FULL_COMMIT_SHA.test(revision)) return null;
  return revision.toLowerCase();
}

function readBakedImageRevision(): string | null {
  try {
    return readFileSync("/app/.build-revision", "utf8").trim();
  } catch {
    return null;
  }
}

export function getDeploymentRevision(): string | null {
  // Docker health reports the immutable value embedded in the image. The
  // environment fallbacks support local development and Vercel's Git SHA.
  // Docker's baked file takes precedence over mutable runtime environment.
  const runtimeEnvironment = process.env;
  const revision = readBakedImageRevision() ||
    runtimeEnvironment["APP_BUILD_REVISION"] ||
    runtimeEnvironment["VERCEL_GIT_COMMIT_SHA"];
  return normalizeDeploymentRevision(revision);
}
