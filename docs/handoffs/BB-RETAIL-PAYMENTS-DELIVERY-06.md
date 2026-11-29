# BazarBaaz Retail and Payments — Agent 2 checkpoint

Updated: 2026-11-29. This checkpoint records local and Git evidence separately from PR CI, merge, and Production evidence.

## Theme switcher fix

- Base: `ba0f2303a612e6f4b6366489345d4e4c5a5f9216` (`origin/main` at recovery).
- Reproduced in the production build on the synthetic PostgreSQL 17 storefront/login routes: selecting a radio item changed the selected theme but left the menu open.
- Root cause: Base UI `Menu.RadioItem` defaults `closeOnClick` to `false`; the shared theme switcher did not override it.
- Fix: pass `closeOnClick` for the theme switcher's radio items; add a focused regression assertion in `tests/unit/theme-prepaint.test.mjs`.
- Local acceptance: production build passed (Prisma generation, Next compilation, TypeScript and route generation); `node --test tests/unit/theme-prepaint.test.mjs` passed 4/4; post-fix production browser acceptance passed at 1440×900 and 390×844. Both verified Persian RTL, all five options, menu dismissal, system light/dark changes, reload and route-navigation persistence, no horizontal overflow, and no page errors.
- The preference remains a browser-level UI preference. The theme switcher does not write tenant branding or payment settings. Independent cross-tenant branding comparison is still required before claiming full tenant-isolation acceptance.
- PR203 is open at exact head `eafcf6cd7bbac5ab84cd6b372a02414769779f15`; exact-head RunFlare TypeScript (46236796416) and focused regressions (46236796465) passed. Vercel deployment remains blocked under the known suspended-preview exception. No merge or deployment was made here.

## Next actions

1. PR203's theme fix and PR200's refreshed multi-select tag filtering are ready for Agent 1's release sequencing; Vercel remains suspended, and no merge/deployment is claimed.
2. PR200 is at exact head `336e0c63f38fba4c77330a1e52dbd9451b1728a3`, base `ba0f2303a612e6f4b6366489345d4e4c5a5f9216`. RunFlare TypeScript (46237240490) and focused regressions (46237240479) passed after the vendored Leaflet ESLint exclusion; no merge occurred here.
3. Agent 1's current priority is Damoon data delivery. Preserve PR197's independent Hotel release path and keep the combined candidate separate; no merge or Production deployment from this checkout.
4. Credential-vault work is on PR204, branch `codex/payment-credential-vault`; exact-head hosted checks are pending after a focused migration-gap harness update. SnappPay remains disabled until official provider contract and Stage acceptance. Searchwise remains deferred by owner.
