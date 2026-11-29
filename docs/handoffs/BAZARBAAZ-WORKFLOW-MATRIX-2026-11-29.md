# GitHub Actions scope (audited PR207 merge)

25 definitions reviewed; 3 additional on open PRs. This inventory describes YAML, not a claim all runs passed. Refresh current HEAD and job-level results. Preserve Retail maintenance regressions; do not run every historical workflow every PR.

| Workflow | Scope / caution |
|---|---|
| `button-variants-rsc-acceptance.yml` | RSC production server/browser |
| `damoon-booking-acceptance.yml` | PG17 request-to-reception; operational steps branch-specific: audit skipped jobs |
| `damoon-public-assets.yml` | source generation artifact; drift not necessarily failure; add path and parity checks |
| `damoon-real-data-acceptance.yml` | isolated import mapping/rollback/replay |
| `hotel-expired-holds-cron-pg-acceptance.yml` | main push/manual expiration |
| `hotel-f5-acceptance.yml` | historical F5 branch/manual; CMS isolated; optional staging browser |
| `hotel-f5-neon-staging.yml` | historical Neon staging only; not Production |
| `hotel-guest-ownership-acceptance.yml` | guest recovery/ownership PG and HTTP |
| `hotel-guest-request-rate-limit-pg.yml` | PG request rate limits |
| `hotel-migration-gap-upgrade.yml` | historical upgrade replay; shared validator conflicts |
| `hotel-phase1-operational-pg.yml` | PG operations, hold, payment, browser |
| `next-security-compilation.yml` | dependency change build |
| `organization-business-hours-pg-acceptance.yml` | organization hours PG |
| `retail-damoon-regressions.yml` | focused Retail/Damoon unit/regression |
| `retail-h2-r5-integration-acceptance.yml` | historical branch migration chain |
| `retail-h2-taxonomy-acceptance.yml` | historical branch taxonomy |
| `retail-hero-media-acceptance.yml` | website studio media PG/browser |
| `retail-homepage-acceptance.yml` | historical branch/manual catalog |
| `retail-performance-comparison.yml` | historical branch/manual performance |
| `retail-r3-acceptance.yml` | historical branch/manual R3 |
| `retail-r4-acceptance.yml` | historical branch/manual R4 |
| `retail-r5-acceptance.yml` | historical branch/manual iNoti R5 |
| `runflare-docker-build.yml` | deterministic Docker and PG* adapter; tenant PWA/browser |
| `runflare-typecheck.yml` | main push/PR typecheck |
| `tenant-pwa-branding-ci.yml` | historical branch PWA; Docker provides current coverage |
| PR204 `payment-credential-vault-acceptance.yml` | Disposable PG17 vault cryptography/lifecycle |
| PR206 `retail-refund-acceptance.yml` | Refund contract + PG |
| PR208 `retail-return-reconciliation.yml` | Return stock + migration replay |

Audit findings: public generated diff can produce artifact without rejection, historical branch filters can skip operational scenarios, shared migration list requires combined validation, no comprehensive Hotel visual acceptance gate identified. Fix only applicable gaps. Vercel suspended preview remains known exception; do not represent as pass.
