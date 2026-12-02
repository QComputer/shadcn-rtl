import { execFileSync } from "node:child_process";

const FULL_COMMIT_SHA = /^[a-f0-9]{40}$/i;

export function normalizeBuildRevision(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const sha = value.trim();
  return FULL_COMMIT_SHA.test(sha) ? sha.toLowerCase().slice(0, 12) : null;
}

function normalizeFullCommitSha(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const sha = value.trim();
  return FULL_COMMIT_SHA.test(sha) ? sha.toLowerCase() : null;
}

function readGitHead(cwd?: string): string | null {
  try {
    return execFileSync("git", ["rev-parse", "HEAD"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      ...(cwd ? { cwd } : {}),
    }).trim();
  } catch {
    return null;
  }
}

/**
 * Resolve provenance from this exact build checkout. GitHub's documented
 * GITHUB_SHA is a fallback only inside an Actions runner. Unknown builds stay
 * unknown; this never substitutes a branch tip or a manually copied SHA.
 */
export function resolveBuildRevision(input?: {
  env?: Record<string, string | undefined>;
  readGitHead?: () => string | null;
  gitContext?: string;
}): string {
  const env = input?.env ?? process.env;
  const rawGitRevision = input?.readGitHead ? input.readGitHead() : readGitHead(input?.gitContext);
  const gitRevision = rawGitRevision === null ? null : normalizeFullCommitSha(rawGitRevision);
  if (rawGitRevision !== null && !gitRevision) {
    throw new Error("Git checkout returned an invalid build source revision.");
  }

  const buildArgument = env.APP_BUILD_REVISION;
  const trustedBuildRevision = buildArgument === undefined || buildArgument.trim() === ""
    ? null
    : normalizeFullCommitSha(buildArgument);
  if (buildArgument !== undefined && buildArgument.trim() !== "" && !trustedBuildRevision) {
    throw new Error("APP_BUILD_REVISION must be a full 40-character Git commit SHA.");
  }

  const actionsRevisionRaw = env.GITHUB_ACTIONS === "true" ? env.GITHUB_SHA : undefined;
  const actionsRevision = actionsRevisionRaw === undefined || actionsRevisionRaw.trim() === ""
    ? null
    : normalizeFullCommitSha(actionsRevisionRaw);
  if (actionsRevisionRaw !== undefined && actionsRevisionRaw.trim() !== "" && !actionsRevision) {
    throw new Error("GitHub Actions GITHUB_SHA must be a full 40-character Git commit SHA.");
  }

  const trustedRevisions = [trustedBuildRevision, actionsRevision].filter((value): value is string => value !== null);
  if (trustedRevisions.some((revision) => revision !== trustedRevisions[0])) {
    throw new Error("Trusted build revision sources disagree.");
  }
  const trustedRevision = trustedRevisions[0] ?? null;
  if (gitRevision && trustedRevision && gitRevision !== trustedRevision) {
    throw new Error("Provided build revision does not match checked-out source.");
  }

  return gitRevision ?? trustedRevision ?? "";
}
