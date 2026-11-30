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

/* Approved identities share verified content and assets, with distinct editorial systems. */
:root[data-brand="A"] .site-header{border:0;background:var(--damoon-background)}
:root[data-brand="A"] .site-header__inner{min-height:104px;border-bottom:1px solid color-mix(in srgb,var(--accent) 18%,transparent)}
:root[data-brand="A"] .site-nav__link{font-size:12px;letter-spacing:.01em}
:root[data-brand="A"] .site-nav__link.is-active::after{height:1px}
:root[data-brand="A"] .home-top .page-hero--home{min-height:clamp(520px,42vw,700px);grid-template-columns:minmax(320px,.88fr) minmax(0,1.12fr);gap:clamp(16px,3vw,44px);padding:clamp(14px,2vw,28px);background:var(--damoon-background)}
:root[data-brand="A"] .home-top .page-hero--home .page-hero__copy{border-inline-start:3px solid var(--damoon-secondary);padding:clamp(34px,5vw,82px);background:var(--damoon-surface);box-shadow:var(--damoon-shadow)}
:root[data-brand="A"] .home-top .page-hero--home .page-hero__visual{border-radius:var(--damoon-radius) 0 var(--damoon-radius) 0;box-shadow:var(--damoon-shadow)}
:root[data-brand="A"] .home-top .page-hero--home h1,:root[data-brand="A"] .accommodation-page h1,:root[data-brand="A"] .section-heading h2{font-family:var(--damoon-font-fa);letter-spacing:-.025em}
:root[data-brand="A"] .content-section{padding-block:clamp(8px,1.5vw,20px)}
:root[data-brand="A"] .accommodation-grid{grid-template-columns:repeat(3,minmax(0,1fr));gap:clamp(18px,2.4vw,32px)}
:root[data-brand="A"] .accommodation-card{overflow:hidden;border-color:color-mix(in srgb,var(--accent) 17%,var(--line));box-shadow:var(--damoon-shadow);transition:transform .24s ease,box-shadow .24s ease}
:root[data-brand="A"] .accommodation-card:hover{transform:translateY(-4px);box-shadow:0 14px 34px color-mix(in srgb,var(--ink) 12%,transparent)}
:root[data-brand="A"] .accommodation-card__image{padding:10px 10px 0;background:var(--surface)}
:root[data-brand="A"] .accommodation-card__image img{border-radius:8px 8px 0 0}
:root[data-brand="A"] .accommodation-card__body h2{font-family:var(--damoon-font-fa);font-weight:600}
:root[data-brand="A"] .accommodation-detail__layout{gap:clamp(22px,3vw,42px)}
:root[data-brand="A"] .accommodation-gallery__main{border-radius:var(--damoon-radius) 0 var(--damoon-radius) 0}
:root[data-brand="A"] .accommodation-coordination{border:0;border-inline-start:3px solid var(--damoon-secondary);box-shadow:var(--damoon-shadow)}
:root[data-brand="A"] .booking-strip{border-color:color-mix(in srgb,var(--accent) 20%,var(--line));border-radius:var(--damoon-radius);box-shadow:var(--damoon-shadow)}
:root[data-brand="A"] .vtour-card{border-radius:var(--damoon-radius);box-shadow:var(--damoon-shadow)}
:root[data-brand="A"] .vtour-card__mark{border-radius:50% 50% 50% 8px}
:root[data-brand="A"] .site-footer{border-top:1px solid var(--line);border-radius:var(--damoon-radius) var(--damoon-radius) 0 0}

:root[data-brand="D"] .site-header{border-bottom:2px solid var(--ink);box-shadow:none}
:root[data-brand="D"] .site-header__inner{min-height:84px}
:root[data-brand="D"] .site-nav__link{font-size:11px;letter-spacing:.025em}
:root[data-brand="D"] .site-nav__link.is-active::after{height:3px}
:root[data-brand="D"] .home-top .page-hero--home{position:relative;display:grid;min-height:clamp(560px,48vw,760px);grid-template-columns:minmax(0,1fr);padding:0;background:var(--damoon-background)}
:root[data-brand="D"] .home-top .page-hero--home .page-hero__visual{grid-area:1/1;min-height:0}
:root[data-brand="D"] .home-top .page-hero--home .page-hero__copy{z-index:2;grid-area:1/1;justify-self:end;align-self:center;width:min(43%,620px);margin:clamp(20px,4vw,64px);padding:clamp(28px,4vw,58px);border-inline-start:1px solid var(--line);background:color-mix(in srgb,var(--damoon-background) 96%,transparent)}
:root[data-brand="D"] .home-top .page-hero--home .page-hero__visual::after{background:linear-gradient(90deg,transparent 50%,color-mix(in srgb,var(--damoon-background) 18%,transparent))}
:root[data-brand="D"] .home-top .page-hero--home .page-hero__visual img{object-position:center 54%}
:root[data-brand="D"] .home-top .page-hero--home h1,:root[data-brand="D"] .accommodation-page h1,:root[data-brand="D"] .section-heading h2{font-family:var(--damoon-font-fa);letter-spacing:-.045em}
:root[data-brand="D"] .accommodation-page{width:min(1380px,calc(100% - 72px))}
:root[data-brand="D"] .accommodation-heading,:root[data-brand="D"] .accommodation-detail__heading{max-width:none;margin-inline:0;text-align:start}
:root[data-brand="D"] .accommodation-crumbs{justify-content:flex-start}
:root[data-brand="D"] .accommodation-grid{grid-template-columns:repeat(4,minmax(0,1fr));gap:1px;border:1px solid var(--line);background:var(--line)}
:root[data-brand="D"] .accommodation-card{border:0;box-shadow:none;transition:background-color .2s ease}
:root[data-brand="D"] .accommodation-card:hover{background:var(--surface-soft)}
:root[data-brand="D"] .accommodation-card__image img{aspect-ratio:5/4;transition:filter .2s ease}
:root[data-brand="D"] .accommodation-card:hover .accommodation-card__image img{filter:saturate(.86)}
:root[data-brand="D"] .accommodation-card__body{padding:clamp(14px,1.8vw,23px)}
:root[data-brand="D"] .accommodation-card__body h2{font-weight:500}
:root[data-brand="D"] .accommodation-card__body>.accommodation-card__count{border:0;border-inline-start:2px solid var(--damoon-secondary);border-radius:0;padding-inline:10px;background:transparent}
:root[data-brand="D"] .accommodation-detail__layout{grid-template-columns:minmax(0,1.55fr) minmax(280px,.65fr);gap:clamp(24px,4vw,64px)}
:root[data-brand="D"] .accommodation-gallery__main{aspect-ratio:16/10;height:auto;max-height:680px}
:root[data-brand="D"] .accommodation-coordination{align-self:stretch;border:0;border-block-start:2px solid var(--ink);background:transparent}
:root[data-brand="D"] .accommodation-related>div{grid-template-columns:repeat(4,minmax(0,1fr))}
:root[data-brand="D"] .booking-strip{border-radius:0;box-shadow:none}
:root[data-brand="D"] .booking-field{border-radius:0}
:root[data-brand="D"] .vtour-card{border-radius:0;box-shadow:none}
:root[data-brand="D"] .vtour-card__mark{border-radius:0;border:1px solid var(--line);background:transparent}
:root[data-brand="D"] .site-footer{border-top:2px solid var(--ink);border-radius:0}
:root[data-brand="D"] :is(.button,.theme-toggle,.menu-toggle){transition:background-color .16s linear,color .16s linear,border-color .16s linear}

:root[data-brand] .site-footer{color:var(--ink);background:var(--surface-soft)}
:root[data-brand] .site-footer__brand p,:root[data-brand] .site-footer__note{color:var(--muted)}
:root[data-brand] .site-footer .brand__mark{color:var(--ink);background:var(--surface)}
:root[data-brand] .footer-links a{color:var(--ink)}
:root[data-brand] .site-footer__bottom{color:var(--muted);border-color:var(--line)}

@media(max-width:900px){:root[data-brand="D"] .accommodation-grid{grid-template-columns:repeat(2,minmax(0,1fr))}:root[data-brand="D"] .accommodation-related>div{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media(max-width:760px){
  :root[data-brand="A"] .site-header__inner{min-height:76px}
  :root[data-brand="A"] .home-top .page-hero--home{gap:0;padding:0}
  :root[data-brand="A"] .home-top .page-hero--home .page-hero__visual{border-radius:0 0 var(--damoon-radius) var(--damoon-radius);box-shadow:none}
  :root[data-brand="A"] .home-top .page-hero--home .page-hero__copy{margin:0 16px 18px;padding:28px 22px 30px;border-inline-start-width:2px;border-radius:0 0 var(--damoon-radius) var(--damoon-radius)}
  :root[data-brand="D"] .home-top .page-hero--home{display:flex;min-height:0;flex-direction:column-reverse}
  :root[data-brand="D"] .home-top .page-hero--home .page-hero__visual{height:56vw;min-height:250px;max-height:390px}
  :root[data-brand="D"] .home-top .page-hero--home .page-hero__copy{width:auto;align-self:stretch;margin:0;padding:26px 24px 32px;border-inline-start:0;border-block-start:2px solid var(--ink);background:var(--damoon-background)}
  :root[data-brand="D"] .accommodation-page{width:calc(100% - 32px)}
  :root[data-brand="D"] .accommodation-heading,:root[data-brand="D"] .accommodation-detail__heading{margin-bottom:22px}
  :root[data-brand="D"] .accommodation-grid{grid-template-columns:repeat(2,minmax(0,1fr))}
  :root[data-brand="D"] .accommodation-card__body{padding:13px}
  :root[data-brand="D"] .accommodation-card__body h2{font-size:clamp(17px,4.3vw,22px)}
  :root[data-brand="D"] .accommodation-detail__layout{grid-template-columns:1fr}
  :root[data-brand="D"] .accommodation-coordination{padding:20px 4px}
  :root[data-brand="D"] .accommodation-related>div{grid-template-columns:1fr}
}
@media(max-width:380px){:root[data-brand="D"] .accommodation-grid{grid-template-columns:1fr}}
@media(prefers-reduced-motion:reduce){:root[data-brand] *,:root[data-brand] *::before,:root[data-brand] *::after{scroll-behavior:auto!important;transition-duration:.01ms!important;animation-duration:.01ms!important;animation-iteration-count:1!important}}
`;
}
