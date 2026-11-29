<!-- BB-HOTEL-FIRST-20261129:START -->
> **Active continuation — 2026-11-29 (owner Hotel First).** Read [Main Agent takeover](BAZARBAAZ-MAIN-AGENT-HANDOFF-2026-11-29.md), [delivery roadmap](../roadmaps/BAZARBAAZ-DELIVERY-ROADMAP.md), [Production topology](../BAZARBAAZ-PRODUCTION-TOPOLOGY-2026-11-29.md) and [Hotel execution](../hotel/damoon/HOTEL-FIRST-EXECUTION-2026-11-29.md). Agent 3 is sole Production release controller in primary checkout; Agent 4 finishes PR208 then Hotel frontend in separate existing payments checkout. Retail maintenance; no new Retail, no Housekeeping. Current source and latest owner decisions override older status/single-checkout/Neon/next-phase instructions below. Preserve valid contracts, latest evidence, and [all manager questionnaires/answers](../hotel/damoon/MANAGER-QUESTIONNAIRE-INTEGRATED.md); do not retain obsolete narrative older than 30 days in active handoffs. Do not erase required decisions, provenance or Git history. Refresh Git/CI/live evidence; never treat this notice as activation authority.
<!-- BB-HOTEL-FIRST-20261129:END -->

# BazarBaaz Codex Engineering Playbook v2.2

Owner directive: minimize total token consumption per accepted deliverable while preserving correctness, Production safety and practical delivery speed. Follow the resource order in AGENTS.md. The Main Agent owns technical decisions, independent final review and release. Follow the owner's current task instructions where they are more specific than this playbook.

## Delivery

- Owner policy: use one primary agent and the shared checkout/environment; execute work sequentially. Do not create additional worktrees, install duplicate dependency trees, or delegate to parallel agents unless the owner explicitly changes this policy. Preserve other work and inspect Git state before switching branches.

- Diagnose configuration, deployed revision, existing capability and current behavior before editing. When the defect is an existing disabled setting and the owner confirms that enabling it resolves the issue, do not rebuild the feature or create a code PR for that incident.
- Prefer the smallest safe change, reuse the existing checkout, locked dependencies and disposable infrastructure, and avoid repeated dependency installation, full-suite repetition and already accepted investigations.
- Use risk-based checks: run the focused unit, database, browser, security or migration checks affected by the change; retain exact-head evidence when its inputs still apply. Expand validation for data, authorization, compatibility or deployment risk, not by default.
- An external release blocker does not pause independent repository engineering. Continue unaffected implementation and disposable acceptance, and record the precise blocked operation and minimum owner action.
- Report implementation, commit/CI, deployment, feature activation and operational acceptance as separate states. CI or a successful build never proves deployment or live behavior; owner confirmation of live behavior is operational evidence and does not imply source changes.

- Inspect the actual checkout, branch, staged and unstaged changes, and relevant current evidence before editing. Preserve unrelated work and use the shared checkout unless explicitly instructed otherwise.
- Implement cohesive functional work autonomously within authorized scope. Fix related code, tests and fixtures when evidence warrants it. Make routine engineering decisions without asking for approval.
- Keep updates concise. Stop only for a genuine blocker, unavailable authority or credentials, a consequential architecture decision, or an explicitly required review boundary.
- Never treat a plan or assessment as delivery when implementation is authorized. Update the applicable existing status and roadmap in the same functional change when relevant.

## Validation and recovery

- Select checks for the change and its risks. Use locked dependencies, existing CI and isolated fixtures. Carry accepted results only when their exact inputs and conditions remain valid; do not repeat unrelated acceptance without a reason.
- For concurrent worktrees, isolate candidate snapshots, test ports, databases and logs; do not stop or modify another task’s processes or resources. Prewarm development routes before one-time browser flows, and retain evidence of interrupted runs.
- Record exact source tree, suite counts, failures, skipped cases and evidence hashes. Distinguish local, CI, deployment, public runtime and real provider evidence.
- Diagnose failures from logs and source. Apply narrow fixes and evidence-based retries; preserve failed evidence. Use bounded asynchronous processes, durable logs, monotonic timing and cleanup only of resources proven task-owned.
- Protect tenant isolation, authorization, production data, secrets and the integrity of existing tests. Keep flags off until separately authorized. Never weaken checks to obtain a pass.

## Git and release

- Preserve inherited work; stage explicit task-owned paths, verify the diff and exact tree, and serialize Git operations. Avoid destructive cleanup, resets, force pushes and unrelated changes without authorization.
- Commit, push, open PR and monitor applicable CI when authorized. Do not amend accepted commits or replace a PR unless asked. Keep known non-blocking issues visible; do not repeatedly reopen accepted work.
- Before pushing a release candidate, verify whether its branch can trigger automatic Production deployment. If that cannot be established with authorized evidence, keep the candidate local and continue all other validation.
- For migration-bearing releases, determine actual Git-triggered build/start/migration behavior and backward compatibility before merge. Missing production configuration evidence is a release blocker when the owner makes it a merge condition. Production database access, migration, configuration changes, deployment, feature activation and real provider calls require their own authorization.
- After an authorized merge, verify merge commit and deployment revision and record real health evidence when available. Never infer deployment or migration success from CI alone.

## Standing boundaries

- Preserve Restaurant/Cafe behavior and tenant isolation across Hotel and Retail. Respect the owner gate before Housekeeping.
- Keep AUTH-QA-001 and HOTEL-QA-001 open until their root causes are established and fixes accepted.
- Treat Vercel Preview as the owner-designated suspended exception until policy changes; do not label it passing.
