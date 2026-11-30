# Damoon Branding and Design System

Decision recorded: 2026-11-29

## Owner approval

The owner officially approved the logo included in `Hotel-Damoon-AD-Hermes (1).zip`, including its corresponding Brand A/Brand D and light/dark variants. These supplied logo files are authoritative and must be used directly. Do not redesign, reconstruct, substitute, or request approval again.

Brand A (Heritage) and Brand D (Premium Minimal) are both approved for parallel implementation. Their Hermes palettes are fixed and are implemented in both light and dark modes. The final choice between A and D remains pending Hotel management review. A is the initial fallback only; it is not a final brand selection.

## Asset and token contract

- Canonical supplied assets are copied verbatim under `sites/damoon/brand/damoon/{A,D}/hermes/{light,dark}/`; generated public-runtime copies live under `public/damoon-front/brand/`.
- Install icons and the Apple touch icon supplied in the package are stored under `brand/damoon/install/icons/` and copied into the public runtime.
- `sites/damoon/themes.js` defines the fixed A/D × Hermes × light/dark token matrix and derives the existing site tokens from those approved values.
- The site loads the matching SVG logo and favicon for the selected brand and mode. Branding preferences use the Damoon-scoped keys `bazarbaaz:hotel:damoon:brand` and `bazarbaaz:hotel:damoon:mode`; unrelated tenant preferences are not read or changed.
- `theme-init.js` applies persisted appearance before first paint. Existing legacy Damoon palette/mode preferences are migrated to the approved defaults and scoped preference keys.
- The PWA manifest retains stable site identity, `id`, `scope`, and start URL at `/` and uses the supplied stable install icon family. A browser-installed shortcut may cache its icon independently; changing the web appearance updates the in-page logo/favicon and theme color, not a promise to rewrite an installed launcher icon.
- Font files and their OFL notices are kept locally in `sites/damoon/assets/fonts/` and included in the generated bundle.

## Presentation and product boundaries

The A/D controls are a management-review switch, not a public promise of the final brand. Brand, mode, locale, and PWA display do not affect tenant data, room facts, rates, inventory, or booking eligibility. Guest requests remain request-only and payment activation remains subject to existing gates.

The logo approval does not approve unverified hotel photography, additional VTour mappings, or conceptual room illustrations as real hotel media. Existing conceptual-media labels remain until approved media is supplied and linked.

## Implementation status

PR [#216](https://github.com/QComputer/shadcn-rtl/pull/216), commit `ab508352cfabe75622d3167fe5e58128f5956c4a`, applies all four supplied A/D light/dark variants across the Damoon source site and checked-in public bundle, with the approved install icon family. Focused browser regression coverage exercises both runtimes, all four combinations, Persian/Arabic RTL, English LTR, narrow mobile layout, persistence, and the supplied asset URLs. The Vercel deployment check is blocked under the known suspended-preview exception; Vercel Preview Comments passed. Agent 3 retains merge and Production release authority.

PR [#224](https://github.com/QComputer/shadcn-rtl/pull/224) is the open shared-frontend comparison candidate, rebased on restored main `f9d98f756f7163f20bb47b09a80df90443ee88a6`. It preserves the approved logo, exact Hermes palettes, CMS projection from PR220 and verified static fallback. Round 02 keeps the two identities distinct: Heritage uses a warm translucent hero card, soft editorial surfaces and restrained depth; Premium Minimal uses an image-led hero, precise alignment, minimal borders and almost no shadow. Persian/Arabic copy follows RTL placement and English follows LTR. The reservation controls now form a compact responsive bar; request tracking stays collapsed until opened, and result/error feedback appears only after interaction. The homepage shows all eight source categories in a balanced full-width grid below the intro/lobby section. Exact source counts, tariffs, conceptual-media labels, booking/request gates and approved logo assets are unchanged.

The generated public bundle was rebuilt against the restored CMS source with `node sites/damoon/build.mjs --shared-runtime --sync-public`. Focused browser checks cover A/D × light/dark, 360/390/768/1440px widths, FA/AR RTL, EN LTR, booking touch targets, collapsed/expanded tracking, all eight categories and public request-only behavior. 120 comparable FA screenshots across A/D × light/dark include desktop/tablet/mobile full pages for the homepage, catalog, room detail, gallery and VTour plus hero, reservation, calendar and tracking close-ups. They are local review artifacts under `.codex/worktrees/damoon-a-d-visual/screenshots/round02/`; they are not hotel photography. No new media or room-tour associations were introduced. The owner and Hotel management retain visual acceptance and final A/D selection. Agent 5 retains main merge and Production release authority.
