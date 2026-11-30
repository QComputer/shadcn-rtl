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

The follow-up visual refinement is [PR #221](https://github.com/QComputer/shadcn-rtl/pull/221), head `39a2a7f3097ebac0e6d81902d0a9aebd92809818`. It preserves the approved palettes and supplied logo files while distinguishing the brand layouts: Heritage uses a framed split hero, editorial room-card treatment and rounded, warm surfaces; Premium Minimal uses a full-bleed hero image plane with overlay copy, an open four-column category grid and crisp line-based detail sections. Both reuse the same verified content and approved conceptual media disclosures. Footer text and background now follow the selected mode tokens for readable contrast. The checked-in public bundle was regenerated. Focused local browser checks passed (3/3); hosted TypeScript, public-assets and focused-regression checks pass while two Hotel jobs are in progress. Vercel is blocked under the known suspended-preview exception. Sixteen local comparison screenshots (A/D × light/dark × home, rooms, room detail and VTour; desktop and mobile sizes as appropriate) are retained under the ignored worktree screenshot artifact directory for owner review. No real photos or additional room-tour relationships were introduced. Agent 5 retains merge and Production release authority.
