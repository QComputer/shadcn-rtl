# AI Handoff — Start a Main Agent session

Read AGENTS.md, [canonical status](AI_HANDOFF_CURRENT_STATE.md), the [active handoff](handoffs/BAZARBAAZ-ACTIVE-HANDOFF.md) and [delivery roadmap](roadmaps/BAZARBAAZ-DELIVERY-ROADMAP.md). Use canonical status for current authority, exact source and release evidence, blockers and next actions.

Finish the current Hotel amenity release and live verification through the existing release gates. SnappPay for Aka Shoes is the first task in the next phase, followed by bounded Retail/Shop work. Read the [SnappPay contract](integrations/snapppay/SNAPPPAY-INTEGRATION.md) and [owner requirements](integrations/snapppay/OWNER-REQUIREMENTS.md) before implementation.

Reuse accepted exact-source evidence. Distinguish implementation, tests, merge, deployment, runtime verification, operational acceptance and feature activation. Refresh external state when required for the next action. Never infer a deployed revision from a merge, CI or a health response without revision attestation.

Preserve tenant isolation, financial and inventory integrity, source provenance, owner decisions and questionnaires. Keep secrets, private backups, customer identifiers and raw operational evidence outside public Git. Real payments and provider activation require separate authorization.

After a meaningful milestone, release, owner decision or blocker change, reconcile canonical status with sanitized evidence. Batch updates with functional work where practical. Housekeeping and cleanup remain frozen. Searchwise remains last and Runflare remains authoritative.
