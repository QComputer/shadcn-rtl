<!-- BB-HOTEL-FIRST-20261130:START -->
> **Active continuation — 2026-11-30 (Hotel First).** Read [canonical current state](../AI_HANDOFF_CURRENT_STATE.md) first, then AGENTS.md, delivery roadmap, Production topology and Hotel status. Agent 5 is Main Agent and sole Production release controller. Agent 4 finishes essential public frontend work, then owns the adaptive Hotel dashboard. PR230 needs Round03 and physical tap acceptance; five applicable checks passed, base is stale, Vercel suspended. Public assets match PR227; all eight FA routes were verified. Supervisor reports manager-page rendering; CMS API HTML 503 remains unresolved, and Docker revision is unverified. Questionnaire extraction belongs to the ChatGPT supervisor. Retail maintenance-only; no Housekeeping. Canonical status contains live details; this playbook defines process.
<!-- BB-HOTEL-FIRST-20261130:END -->

# BazarBaaz Codex Engineering Playbook v2.4

Owner directive (2026-11-30): prioritize engineering quality and completeness, delivery speed, autonomous problem-solving, security, reliability and maintainability. Do not restrict necessary reasoning, repository exploration, implementation, testing or verification to reduce token use. Deterministic tools, Kilo Auto Free and Luna delegation are optional methods; use them when they materially improve execution. The current model is authorized for autonomous engineering; apply additional reasoning or independent review when complexity and risk warrant it. The Main Agent owns technical decisions, final review and release. Follow newer owner instructions where they are more specific than this playbook.

### Version history

- **v2.4 (2026-11-30):** replaces strict token minimization and mandatory delegation with the owner's quality-first execution policy; records supervisor ownership of questionnaire extraction and the public-frontend-to-dashboard transition.
- **v2.3 (2026-11-30):** canonical status synchronization and Agent 5/Agent 4 responsibilities.

## Delivery

- Agent 5 is accountable for delivery and final review in the primary checkout. Choose deterministic tooling, Kilo Auto Free, bounded Luna delegation or direct implementation according to which best serves quality and speed; none is a mandatory token-saving gate. Keep file ownership explicit, prevent overlapping edits, serialize Git operations, preserve Agent 4's frontend lane, and avoid unnecessary worktrees or duplicate dependency trees.

- Diagnose configuration, deployed revision, existing capability and current behavior before editing. When the defect is an existing disabled setting and the owner confirms that enabling it resolves the issue, do not rebuild the feature or create a code PR for that incident.
- Prefer the smallest safe change, reuse the existing checkout, locked dependencies and disposable infrastructure, and avoid repeated dependency installation, full-suite repetition and already accepted investigations.
- Use risk-based checks: run the focused unit, database, browser, security or migration checks affected by the change; retain exact-head evidence when its inputs still apply. Expand validation for data, authorization, compatibility or deployment risk, not by default.
- An external release blocker does not pause independent repository engineering. Continue unaffected implementation and disposable acceptance, and record the precise blocked operation and minimum owner action.
- Report implementation, commit/CI, deployment, feature activation and operational acceptance as separate states. CI or a successful build never proves deployment or live behavior; owner confirmation of live behavior is operational evidence and does not imply source changes.
- For customer Hotel dashboards, reuse `HotelStayRequest.userId` and `HotelReservationOwnership` for persistent account ownership. Keep anonymous `HotelGuestBookingRequest` access on its private tracking credential until an explicit account-bound create/claim flow exists; never link by phone, email or reference. Read already-owned stays independently of the guest-claim feature gate, and classify dates against each property's timezone.

- Inspect the actual checkout, branch, staged and unstaged changes, and relevant current evidence before editing. Preserve unrelated work and use the shared checkout unless explicitly instructed otherwise.
- Implement cohesive functional work autonomously within authorized scope. Fix related code, tests and fixtures when evidence warrants it. Make routine engineering decisions without asking for approval.
- Keep updates concise. Stop only for a genuine blocker, unavailable authority or credentials, a consequential architecture decision, or an explicitly required review boundary.
- Never treat a plan or assessment as delivery when implementation is authorized. Update the applicable existing status and roadmap in the same functional change when relevant.
## Definition of Done — progress synchronization

- For each meaningful PR, merge, deployment, migration, milestone completion, rollback, owner decision or blocker change, provide Agent 5 concise evidence: exact source/head/merge or release SHA, scope, applicable CI/run IDs, runtime or migration result, activation state, remaining gap and next action. Agent 4 and delegates report scoped evidence; Agent 5 owns final reconciliation.
- Update docs/AI_HANDOFF_CURRENT_STATE.md on main as the canonical public status. Batch it with functional work when practical; when the owner explicitly requires synchronization and no functional batch is available, use a small docs-only PR. Keep credentials, PII, private backups, raw logs and sensitive operational evidence outside public Git.
- Distinguish implementation, testing, merge, deployment, runtime verification, operational acceptance and feature activation. Green CI does not prove deployment; health without a non-null exact revision does not identify the running source; default-off is not active.
- Use lightweight documentation validation where repository rules permit: staged diff, whitespace, links, Markdown/JSON syntax and relevant manifest/hash checks. Do not run an application build solely for status documentation.
- Completion evidence includes the canonical status update or an explicit reason it cannot be published. Preserve historical decisions, accepted evidence, provenance and questionnaire answers.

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

## Version history

- **v2.3 (2026-11-30):** sets Agent 5 as sole Production release controller and Agent 4 as Hotel frontend/guest experience owner; adds canonical status synchronization and lifecycle evidence to Definition of Done.
- **v2.2 (2026-11-29):** prior Hotel-first and risk-based delivery rules; superseded active role/status text is corrected in v2.3.
