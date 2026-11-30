# AI Handoff — Validation and release playbook (2026-11-30)

At session startup read AGENTS.md and docs/AI_HANDOFF_CURRENT_STATE.md before validating. Refresh only the exact source, PR head, workflow, deployment or runtime needed for the active acceptance. Agent 5 is Main Agent and sole Production release controller; Agents 1, 2 and 3 are retired. Agent 4 owns Hotel frontend and guest experience and provides scoped evidence. Agent 5 owns final acceptance and canonical status reconciliation.

## Evidence levels

Report these independently: implementation present; tests passed (with exact SHA, relevant suite/check and run); PR merged (merge SHA); deployment observed; runtime/source identity verified; operational acceptance completed; feature activated. A successful build/CI does not prove merge or deployment. A 200 health endpoint with a null revision does not identify running source. A default-off feature or successful migration does not itself activate a public, booking or financial flow.

For each meaningful PR, deployment, migration, milestone completion, rollback, owner decision or blocker change, give Agent 5 concise scoped evidence: exact SHAs, delivered scope, applicable check IDs/results, migration or runtime result, gate state, remaining blocker and next action. Keep private logs, credentials, PII, backups and raw operational evidence outside public Git. Agent 5 updates docs/AI_HANDOFF_CURRENT_STATE.md on main; Agent 4 and delegates update scoped implementation documentation in functional PRs.

The owner prioritizes engineering quality/completeness, delivery speed, autonomous problem-solving, security, reliability and maintainability. Do not restrict necessary reasoning, exploration, implementation or validation to reduce token use. Deterministic tools, Kilo Auto Free and Luna delegation are optional execution choices; use them when beneficial, never as mandatory gates. The ChatGPT supervisor owns complete questionnaire transcription, physical/technical crosswalk, tariff extraction and structured source-data preparation; Codex must not duplicate raw-image work. Preserve existing provenance and wait for the latest validated supervisor package before operational reconciliation.

## Documentation-only changes

Use exact current main and preserve unrelated/untracked work. Validate named-file diff and staged diff, whitespace, Markdown links, JSON syntax when changed, version-history updates for playbooks, and any relevant public-manifest hashes. Do not run an application build or broad CI solely for status synchronization. An owner-required public status update may use a small documentation PR when there is no practical functional batch.

## Functional and data changes

Use the current locked scripts and risk-relevant scope; do not run all historical workflows by default. Never mistake a skipped job for acceptance. Refresh current workflow definitions and exact-head runs; preserve valid prior evidence when inputs are unchanged. Use focused unit/contract checks, TypeScript, relevant lint, and Prisma validate/generate when schema changes. Database paths require isolated PostgreSQL migration/replay and relevant tenant isolation, transaction, idempotency, payment amount and inventory checks. UI changes require actual browser production-mode coverage for FA/AR RTL, EN LTR, responsive behavior, themes and error states where relevant.

For public Damoon source changes, regenerate with the current documented build command, compare generated source/public assets and manifest, verify vendor line endings and parity, and preserve approved unrelated assets. CMS publication is revision-scoped and requires approved content/media. Booking, transactional tariffs, reception inventory and payments remain separate gates; never create financial side effects in synthetic checks.

## Production release and recovery

Before Production work verify the actual target, authorized backup/restore evidence, exact ordered migration set and schema prerequisites. Compare live schema to pending migrations; do not reset data or rewrite checksums. Record completed migration ledger state independently of Git. Verify exact deployment revision from provider evidence, then check required public routes/assets and allowed workflows. Keep server-side feature flags and publication controls unchanged unless explicitly authorized and all verified facts/policies are present. Do not infer a successful restore from archive listing alone.

Vercel Preview remains suspended and is an exception, not PASS. Do not create paid infrastructure or extra staging resources for acceptance. Preserve meaningful failures, rerun only evidence-based affected checks, and keep security rotation pending until owner-directed delivery completion; never put secrets in logs or docs.

See the [canonical status](AI_HANDOFF_CURRENT_STATE.md), [active Main Agent handoff](handoffs/BAZARBAAZ-MAIN-AGENT-HANDOFF-2026-11-29.md), and [Codex engineering playbook](handoffs/CODEX-PLAYBOOK-V2.md).
