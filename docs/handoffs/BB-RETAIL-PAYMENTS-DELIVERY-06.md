# BazarBaaz Retail and Payments — Agent 2 checkpoint

Updated: 2026-11-29. This checkpoint records local and Git evidence separately from PR CI, merge, and Production evidence.

## Theme switcher fix

- Base: `ba0f2303a612e6f4b6366489345d4e4c5a5f9216` (`origin/main` at recovery).
- Reproduced in the production build on the synthetic PostgreSQL 17 storefront/login routes: selecting a radio item changed the selected theme but left the menu open.
- Root cause: Base UI `Menu.RadioItem` defaults `closeOnClick` to `false`; the shared theme switcher did not override it.
- Fix: pass `closeOnClick` for the theme switcher's radio items; add a focused regression assertion in `tests/unit/theme-prepaint.test.mjs`.
- Local acceptance: production build passed (Prisma generation, Next compilation, TypeScript and route generation); `node --test tests/unit/theme-prepaint.test.mjs` passed 4/4; post-fix production browser acceptance passed at 1440×900 and 390×844. Both verified Persian RTL, all five options, menu dismissal, system light/dark changes, reload and route-navigation persistence, no horizontal overflow, and no page errors.
- The preference remains a browser-level UI preference. The theme switcher does not write tenant branding or payment settings. Independent cross-tenant branding comparison is still required before claiming full tenant-isolation acceptance.
- PR state: pending branch commit and hosted review.

## Next actions

1. Open a dedicated theme-fix PR and verify its exact-head CI.
2. Refresh PR200 (`16e0c854c3d18c397efbaf71dea7f9655d9f423b`) on current main; check whether the reported vendor ESLint issue still applies and validate filtering, pagination, tenant isolation, and existing storefront behavior.
3. Coordinate release readiness with Agent 1; do not perform Production deployment or block PR200 on Hotel/SnappPay activation.
4. Preserve combined migration candidate `dd1435f7e661a16b8b46141977f553042f3c0dff` and its recorded tree `1e0cf7c821e4ad4dfb3314c6165a953f4c09dc64`; reuse exact-tree migration evidence unless source or conditions change.
5. Continue the credential-vault audit and highest-priority approved Retail work. Keep SnappPay disabled until official provider contract and Stage acceptance are available. Searchwise remains deferred by owner.
