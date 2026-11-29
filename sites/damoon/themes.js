export const DAMOON_STORAGE_KEYS = Object.freeze({
  brand: "bazarbaaz:hotel:damoon:brand",
  mode: "bazarbaaz:hotel:damoon:mode",
});

const validBrands = new Set(["A", "D"]);
const validModes = new Set(["light", "dark"]);
const assetPrefix = new URL(import.meta.url).pathname.startsWith("/damoon-front/") ? "/damoon-front" : "";

export function damoonBrandAssetUrl(brand, mode, assetName) {
  return `${assetPrefix}/brand/damoon/${brand}/hermes/${mode}/${assetName}`;
}

function persistAppearance(appearance, storage) {
  try {
    storage?.setItem(DAMOON_STORAGE_KEYS.brand, appearance.brand);
    storage?.setItem(DAMOON_STORAGE_KEYS.mode, appearance.mode);
    // Old keys were not tenant-namespaced. Remove them only after writing the
    // Damoon-specific values so another storefront cannot inherit them later.
    storage?.removeItem("damoon-palette");
    storage?.removeItem("damoon-theme");
  } catch { /* The selected appearance still works for this visit. */ }
}

export function readDamoonAppearance(storage) {
  let brand = "A";
  let mode = "light";
  let legacyBrand;
  let legacyMode;
  try {
    const savedBrand = storage?.getItem(DAMOON_STORAGE_KEYS.brand);
    const savedMode = storage?.getItem(DAMOON_STORAGE_KEYS.mode);
    legacyBrand = storage?.getItem("damoon-palette");
    legacyMode = storage?.getItem("damoon-theme");
    if (validBrands.has(savedBrand)) brand = savedBrand;
    else if (legacyBrand) brand = "A";
    if (validModes.has(savedMode)) mode = savedMode;
    else if (validModes.has(legacyMode)) mode = legacyMode;
  } catch { /* Default to the approved A / Hermes / light presentation. */ }
  const appearance = { brand, mode, palette: "hermes" };
  persistAppearance(appearance, storage);
  return appearance;
}

export function applyDamoonAppearance(brand, mode, document, storage) {
  const appearance = {
    brand: validBrands.has(brand) ? brand : "A",
    mode: validModes.has(mode) ? mode : "light",
    palette: "hermes",
  };
  const root = document.documentElement;
  Object.assign(root.dataset, {
    brand: appearance.brand,
    mode: appearance.mode,
    palette: appearance.palette,
    theme: appearance.mode,
  });
  document.querySelectorAll("[data-damoon-logo]").forEach((logo) => {
    logo.src = damoonBrandAssetUrl(appearance.brand, appearance.mode, "logo.svg");
  });
  document.querySelectorAll("link[data-damoon-favicon]").forEach((icon) => {
    icon.href = damoonBrandAssetUrl(appearance.brand, appearance.mode, "favicon.svg");
  });
  const themeColor = document.querySelector('meta[name="theme-color"]');
  if (themeColor) {
    const color = getComputedStyle(root).getPropertyValue("--damoon-background").trim();
    if (color) themeColor.content = color;
  }
  for (const button of document.querySelectorAll("button[data-brand-choice]")) {
    const selected = button.dataset.brandChoice === appearance.brand;
    button.setAttribute("aria-pressed", String(selected));
    button.classList.toggle("is-selected", selected);
  }
  const themeButton = document.querySelector("[data-theme-toggle]");
  if (themeButton) {
    themeButton.setAttribute("aria-pressed", String(appearance.mode === "dark"));
    themeButton.dataset.mode = appearance.mode;
  }
  persistAppearance(appearance, storage);
  return appearance;
}

export function brandStyles() {
  const palette = {
    A: {
      light: { background: "#F5EBDD", surface: "#FFF9F1", foreground: "#624333", logoAccent: "#8B482D", action: "#A85430", actionText: "#FFFFFF", secondary: "#647B51", scheme: "light" },
      dark: { background: "#29231F", surface: "#3B2D26", foreground: "#F5EBDD", logoAccent: "#E9A16B", action: "#E6A06B", actionText: "#29231F", secondary: "#A4B98A", scheme: "dark" },
    },
    D: {
      light: { background: "#FCFAF6", surface: "#FFFFFF", foreground: "#302D29", logoAccent: "#9C4F21", action: "#A65728", actionText: "#FFFFFF", secondary: "#B9A58E", scheme: "light" },
      dark: { background: "#1B1A18", surface: "#292622", foreground: "#FCFAF6", logoAccent: "#F0A96D", action: "#F0A96D", actionText: "#1B1A18", secondary: "#B9A58E", scheme: "dark" },
    },
  };
  return Object.entries(palette).flatMap(([brand, modes]) => Object.entries(modes).map(([mode, tokens]) => {
    const selector = `:root[data-brand="${brand}"][data-mode="${mode}"]`;
    return `${selector}{color-scheme:${tokens.scheme};--damoon-background:${tokens.background};--damoon-surface:${tokens.surface};--damoon-foreground:${tokens.foreground};--damoon-logo-accent:${tokens.logoAccent};--damoon-action:${tokens.action};--damoon-action-text:${tokens.actionText};--damoon-secondary:${tokens.secondary};--paper:${tokens.background};--surface:${tokens.surface};--surface-soft:color-mix(in srgb,${tokens.background} 48%,${tokens.surface});--ink:${tokens.foreground};--muted:color-mix(in srgb,${tokens.foreground} 68%,${tokens.background});--line:color-mix(in srgb,${tokens.foreground} 20%,transparent);--wood:${tokens.secondary};--wood-deep:${tokens.background};--accent:${tokens.action};--accent-hover:color-mix(in srgb,${tokens.action} 82%,${tokens.foreground});--live:${tokens.secondary};--focus:${tokens.action};--shadow:var(--damoon-shadow)}`;
  })).join("\n") + `
:root[data-brand="A"]{--damoon-radius:12px;--damoon-shadow:0 6px 20px #00000012;--damoon-section-space:32px;--damoon-heading-weight:600;--damoon-font-fa:Estedad,var(--damoon-font-latin),Vazirmatn,Tahoma,sans-serif;--damoon-font-latin:Lora,Georgia,serif}
:root[data-brand="D"]{--damoon-radius:4px;--damoon-shadow:none;--damoon-section-space:48px;--damoon-heading-weight:500;--damoon-font-fa:Estedad,var(--damoon-font-latin),Vazirmatn,Tahoma,sans-serif;--damoon-font-latin:Inter,Arial,sans-serif}
:root[data-brand="A"]{--radius:12px}
:root[data-brand="D"]{--radius:4px}
:root[data-brand]{font-synthesis:none;--shadow:var(--damoon-shadow)}
body{font-family:var(--damoon-font-fa)}
:root[lang="en"] body{font-family:var(--damoon-font-latin),Arial,sans-serif}
:root[data-brand] :is(h1,h2,h3,h4){font-weight:var(--damoon-heading-weight)}
.content-section{margin-block:var(--damoon-section-space)}
:root[data-brand] :is(.page-hero,.info-card,.hospitality-card,.accommodation-card,.accommodation-detail__layout,.booking-form,.booking-summary,.contact-strip,.site-footer){border-radius:var(--damoon-radius)}
:root[data-brand] :is(.site-header,.mobile-menu,.language-switcher__options,.booking-calendar,.gallery-dialog){box-shadow:var(--damoon-shadow)}
:root[data-brand] .button--primary,:root[data-brand] .mobile-menu__cta{color:var(--damoon-action-text);background:var(--damoon-action)}
:root[data-brand] .button--primary:hover,:root[data-brand] .mobile-menu__cta:hover{background:var(--accent-hover)}
:root[data-brand] .theme-toggle,:root[data-brand] .menu-toggle,:root[data-brand] .brand-switcher,:root[data-brand] .brand-choice{border-radius:var(--damoon-radius)}
:root[data-brand="A"] .page-hero--home .page-hero__copy{background:var(--damoon-background)}
:root[data-brand="D"] .page-hero--home{background:var(--damoon-background)}
:root[data-brand="D"] .page-hero--home .page-hero__copy{background:var(--damoon-background)}
@media(max-width:760px){.content-section{margin-block:var(--damoon-section-space)}}
`;
}
