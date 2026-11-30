# Damoon approved loading experience library

Source package: owner-supplied `Hotel-Damoon-Loading-Library-Final.zip` (SHA-256 `b11e5e207d226432e541aa46f3aca613a25f4d7eca8535f2281abc811707f7a8`). Its supplied `SHA256SUMS.txt` covered 152 files; all 152 matched, with no missing, mismatched, or unhashed package entries before integration.

The original `catalog.json`, `source-provenance.json`, artwork, and per-theme tokens are retained here. The catalog's `defaultTheme` fields and `integration/selection.example.json` are illustrative only. The approved production selection is H03 — Quiet Alignment — for A-light, A-dark, D-light and D-dark. Version 3 is excluded. The four `compact-original.svg` references remain source-only.

`../theme-init.js` is the canonical browser selection contract and uses the existing Damoon A/D appearance resolver. Model and theme values are allowlisted; unsupported selections resolve to H03 and paths are built only from fixed local parts. The contract accepts either one common model ID or an explicit per-theme map for a future authorized server configuration. It does not persist manager selections locally. No existing tenant-scoped persistence contract has been confirmed, so this delivery does not expose a settings UI or claim manager changes are saved.

The public asset build copies only the 128 approved loader/still SVGs and four palette-token JSON files. It does not publish the package ZIP, previews, integration samples, QA screenshots, compact logo references, or its source documentation. The initial Damoon application shell is the only loader wired in this slice; actual page content replaces it as soon as the existing app module renders. A failed module shows a localized error and stops the animation. Reduced-motion users receive the matching still asset. No unrelated Bazarbaaz organization, booking, payment, CMS, publication, VTour, or activation behavior is changed.

`SHA256SUMS.txt` is an integration-time integrity manifest for the checked-in source files in this directory; it is separate from the supplied package manifest.

The owner supplied and approved this package for this Damoon integration. The archive contains no standalone license file; this repository preserves the supplied provenance and approval without asserting a separate license grant.
