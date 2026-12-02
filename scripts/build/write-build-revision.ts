import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { resolveBuildRevision } from "./deployment-revision";

function readOption(name: string): string {
  const index = process.argv.indexOf(name);
  const value = index >= 0 ? process.argv[index + 1] : undefined;
  if (!value || value.startsWith("--")) throw new Error(`Missing value for ${name}.`);
  return value;
}

const context = resolve(readOption("--context"));
const output = resolve(readOption("--output"));
const revision = resolveBuildRevision({ gitContext: context });
if (!revision) {
  console.warn("Build source revision is unknown; image will report revision=null.");
}
writeFileSync(output, `${revision || "unknown"}\n`, { encoding: "utf8", mode: 0o644 });
