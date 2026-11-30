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

/* Round 02: shared component language, expressed through the approved A/D tokens. */
:root[data-brand]{
  --damoon-control-height:48px;
  --damoon-reservation-radius:var(--damoon-radius);
  --damoon-reservation-shadow:var(--damoon-shadow);
  --damoon-reservation-surface:color-mix(in srgb,var(--damoon-background) 82%,transparent);
  --damoon-hero-surface:color-mix(in srgb,var(--damoon-background) 86%,transparent);
  --damoon-control-border:color-mix(in srgb,var(--damoon-foreground) 18%,transparent);
  --damoon-focus-ring:0 0 0 3px color-mix(in srgb,var(--damoon-action) 36%,transparent);
  --damoon-control-ease:background-color .18s ease,border-color .18s ease,color .18s ease,box-shadow .18s ease,transform .18s ease
}
:root[data-brand] :is(button,a,input,select,textarea,summary){-webkit-tap-highlight-color:transparent}
:root[data-brand] :is(button,a,input,select,textarea,summary):focus-visible{outline:0;box-shadow:var(--damoon-focus-ring)}
:root[data-brand] :is(.button,.booking-submit,.booking-link,.booking-option__select,.theme-toggle,.menu-toggle,.brand-choice,.booking-calendar__close,.booking-calendar__month button,.language-switcher__options a){transition:var(--damoon-control-ease)}
:root[data-brand] :is(.button,.booking-submit,.booking-link,.booking-option__select){border-radius:var(--damoon-radius)}
:root[data-brand] :is(.button--secondary,.booking-link,.booking-option__select){color:var(--damoon-foreground);border-color:var(--damoon-control-border);background:var(--damoon-surface)}
:root[data-brand] :is(.button--secondary,.booking-link,.booking-option__select):hover{color:var(--damoon-action);border-color:var(--damoon-action);background:var(--damoon-surface)}
:root[data-brand] :is(.button,.booking-submit,.booking-link,.booking-option__select):disabled{opacity:.58;cursor:not-allowed;transform:none}
:root[data-brand] :is(.site-nav__link,.text-link,.footer-links a){text-decoration-color:color-mix(in srgb,var(--damoon-action) 56%,transparent);text-underline-offset:.28em;transition:color .16s ease,text-decoration-color .16s ease}
:root[data-brand] :is(.site-nav__link,.text-link,.footer-links a):hover{color:var(--damoon-action)}
:root[data-brand] :is(.theme-toggle,.menu-toggle,.brand-switcher,.brand-choice,.language-switcher>summary){min-height:44px}
:root[data-brand] :is(.booking-field,.booking-step,.booking-option,.booking-policy,.accommodation-card,.vtour-card,.info-card,.hospitality-card,.gallery-dialog,.booking-calendar){border-color:var(--damoon-control-border)}
:root[data-brand] :is(.booking-field--text input,.booking-field--child-age input,.booking-field--text textarea,.booking-step input,.booking-step select){min-height:var(--damoon-control-height);border-radius:var(--damoon-radius);border-color:var(--damoon-control-border);background:var(--damoon-surface);color:var(--damoon-foreground)}
:root[data-brand] :is(.booking-calendar__close,.booking-calendar__month button){min-width:44px;min-height:44px;border-radius:var(--damoon-radius)}
:root[data-brand] .booking-day{min-height:44px;border-radius:var(--damoon-radius)}
:root[data-brand] .booking-day.is-range-start,:root[data-brand] .booking-day.is-range-end{color:var(--damoon-action-text)}
:root[data-brand] .booking-option__badge{color:var(--damoon-action-text);border-radius:var(--damoon-radius)}
:root[data-brand] .accommodation-card__image img,:root[data-brand] .accommodation-gallery__main,:root[data-brand] .vtour-card__image{aspect-ratio:4/3;object-fit:cover}
:root[data-brand] .accommodation-card__body{display:flex;min-height:200px;flex-direction:column;align-items:flex-start;gap:10px}
:root[data-brand] .accommodation-card__body h2{max-width:100%;margin:0;font-size:clamp(19px,1.7vw,25px);line-height:1.45;text-wrap:pretty}
:root[data-brand] .accommodation-card__body p{max-width:58ch;line-height:1.75}
:root[data-brand] .accommodation-card__body .button,:root[data-brand] .accommodation-card__body a{margin-block-start:auto}
:root[data-brand] .accommodation-card__count{min-height:32px}
:root[data-brand] .accommodation-detail__heading p,:root[data-brand] .accommodation-detail__facts p{max-width:68ch;line-height:1.8}
:root[data-brand] .accommodation-grid{align-items:stretch}
:root[data-brand] .accommodation-gallery__thumbs button{min-width:48px;min-height:48px;border-radius:var(--damoon-radius)}
:root[data-brand] .booking-strip{width:min(1240px,calc(100% - 48px));margin:0 auto;padding:12px;color:var(--damoon-foreground);background:var(--damoon-reservation-surface);border:1px solid var(--damoon-control-border);border-radius:var(--damoon-reservation-radius);box-shadow:var(--damoon-reservation-shadow);backdrop-filter:blur(5px)}
:root[data-brand] .booking-strip__heading{display:none}
:root[data-brand] .booking-form__fields{direction:inherit;grid-template-columns:minmax(0,1.08fr) minmax(0,1.08fr) minmax(120px,.84fr) minmax(110px,.72fr) minmax(168px,.88fr);gap:0;align-items:stretch}
:root[data-brand] .booking-field{min-width:0;height:56px;min-height:56px;padding:6px 13px;color:var(--damoon-foreground);background:transparent;border:0;border-inline-start:1px solid var(--damoon-control-border);border-radius:var(--damoon-radius);transition:var(--damoon-control-ease)}
:root[data-brand] .booking-field:hover,:root[data-brand] .booking-field:focus-visible{background:color-mix(in srgb,var(--damoon-surface) 55%,transparent)}
:root[data-brand] .booking-field>span:first-of-type{font-size:11px;line-height:1.4}
:root[data-brand] .booking-field strong,:root[data-brand] .booking-field select{width:calc(100% - 16px);color:var(--damoon-foreground);font-size:13px;line-height:1.5}
:root[data-brand] .booking-field__icon{color:var(--damoon-action)}
:root[data-brand] .booking-submit{width:auto;min-width:168px;height:56px;min-height:56px;justify-self:stretch;padding:8px 22px;color:var(--damoon-action-text);background:var(--damoon-action);border:1px solid var(--damoon-action);font-size:14px;font-weight:700}
:root[data-brand] .booking-submit:hover{color:var(--damoon-action-text);background:var(--accent-hover);border-color:var(--accent-hover);transform:translateY(-1px)}
:root[data-brand] .booking-message:not(:empty){margin:8px 4px 0;font-size:12px;line-height:1.6}
:root[data-brand] .booking-tracking{width:fit-content;max-width:100%;display:inline-block;vertical-align:middle;margin:5px 8px 0 0}
:root[data-brand] .booking-tracking__summary{min-height:44px;display:inline-flex;align-items:center;gap:12px;padding:6px 11px;color:var(--damoon-foreground);border:1px solid transparent;border-radius:var(--damoon-radius);font-size:12px;font-weight:650;cursor:pointer;list-style:none;transition:var(--damoon-control-ease)}
:root[data-brand] .booking-tracking__summary::-webkit-details-marker{display:none}
:root[data-brand] .booking-tracking:not([open])>:not(summary){display:none}
:root[data-brand] .booking-tracking__summary:hover{color:var(--damoon-action);background:color-mix(in srgb,var(--damoon-surface) 70%,transparent);border-color:var(--damoon-control-border)}
:root[data-brand] .booking-tracking__chevron{color:var(--damoon-action);transition:transform .18s ease}
:root[data-brand] .booking-tracking[open] .booking-tracking__chevron{transform:rotate(180deg)}
:root[data-brand] .booking-tracking__form{width:min(580px,calc(100vw - 36px));display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:end;gap:10px;margin-block:8px;padding:14px;background:var(--damoon-surface);border:1px solid var(--damoon-control-border);border-radius:var(--damoon-radius);box-shadow:var(--damoon-reservation-shadow)}
:root[data-brand] .booking-tracking__form .booking-field{min-height:64px;padding:8px 10px;border:1px solid var(--damoon-control-border);background:var(--damoon-surface)}
:root[data-brand] .booking-tracking__form .booking-field--text input{width:100%;min-height:42px;padding:8px 10px}
:root[data-brand] .booking-tracking__form .booking-link{min-height:48px;padding:10px 16px;border-color:var(--damoon-action);color:var(--damoon-action);white-space:nowrap}
:root[data-brand] .booking-tracking__form .booking-link:hover{color:var(--damoon-action-text);background:var(--damoon-action)}
:root[data-brand] .booking-tracking__form [data-track-result]:empty{display:none}
:root[data-brand] .booking-tracking__form [data-track-result]:not(:empty){grid-column:1/-1;margin:0;padding:8px 10px;color:var(--damoon-foreground);background:var(--surface-soft);border-inline-start:2px solid var(--damoon-secondary);font-size:12px;line-height:1.7}
:root[data-brand] .booking-demo-entry{display:inline-block;vertical-align:middle;margin:5px 0 0}
:root[data-brand] .booking-demo-entry .booking-link{min-height:40px;border-style:dashed;font-size:11px}
:root[data-brand] .home-intro{width:min(1440px,calc(100% - 64px));margin:clamp(34px,5vw,72px) auto 30px;display:grid;grid-template-columns:minmax(0,.9fr) minmax(0,1.35fr);grid-template-areas:"copy visual" "rooms rooms";gap:clamp(20px,3vw,42px);align-items:stretch;direction:inherit}
:root[data-brand] .home-intro::before,:root[data-brand] .home-intro::after{display:none}
:root[data-brand] .home-intro__copy{grid-area:copy;align-self:center;max-width:46ch;padding:0;direction:inherit;text-align:start}
:root[data-brand] .home-lobby{grid-area:visual;width:100%;height:clamp(280px,30vw,420px);background-size:cover;background-position:center}
:root[data-brand] .home-lobby>img{opacity:1}
:root[data-brand] .home-side{grid-area:rooms;min-width:0;padding:0}
:root[data-brand] .home-room-list__grid{grid-template-columns:repeat(4,minmax(0,1fr));gap:clamp(12px,1.5vw,20px)}
:root[data-brand] .home-room-list__grid a{width:100%;min-width:0;height:auto;min-height:230px;display:flex;box-sizing:border-box;flex-direction:column;justify-content:flex-end;aspect-ratio:1.32;color:var(--damoon-foreground);background:var(--damoon-surface);border:1px solid var(--damoon-control-border);border-radius:var(--damoon-radius);box-shadow:var(--damoon-shadow);transition:var(--damoon-control-ease)}
:root[data-brand] .home-room-list__grid a:hover{transform:translateY(-3px);border-color:var(--damoon-secondary)}
:root[data-brand] .home-room-list__grid a::before{display:none}
:root[data-brand] .home-room-list__grid img{position:static;width:100%;height:auto;aspect-ratio:16/10;display:block;object-fit:cover;opacity:1;border-radius:var(--damoon-radius) var(--damoon-radius) 0 0}
:root[data-brand] .home-room-list__grid .home-source-room__concept{position:absolute;inset-block-start:10px;inset-inline-start:10px;padding:5px 8px;color:var(--damoon-foreground);background:color-mix(in srgb,var(--damoon-background) 88%,transparent);border-radius:var(--damoon-radius);font-size:10px;backdrop-filter:blur(3px)}
:root[data-brand] .home-room-list__grid strong{position:static;display:grid;min-width:0;max-width:100%;gap:3px;padding:10px 13px 4px;color:var(--damoon-foreground);background:transparent;font-size:clamp(15px,1.35vw,19px);line-height:1.5;text-wrap:pretty;overflow-wrap:anywhere}
:root[data-brand] .home-room-list__grid strong small{color:var(--muted);font-size:11px;font-weight:500}
:root[data-brand] .home-room-list__grid .home-room-tile__link{position:static;display:inline-flex;align-items:center;min-height:44px;margin-inline:8px;padding-inline:6px;color:var(--damoon-action);font-size:12px;font-weight:650}
:root[data-brand] .home-gallery-list{display:block;margin-block-start:clamp(24px,3vw,40px)}
:root[data-brand] .home-gallery-list>div{grid-template-columns:repeat(4,minmax(0,1fr));gap:clamp(10px,1.3vw,16px)}
:root[data-brand] .home-gallery-list a{height:clamp(110px,13vw,185px);border-radius:var(--damoon-radius);background:var(--surface-soft)}
:root[data-brand] .home-gallery-list a::before{display:none}
:root[data-brand] .home-gallery-list a img{position:static;width:100%;height:100%;object-fit:cover;opacity:1}
:root[data-brand] :is(.home-gallery-list a,.home-lobby){overflow:hidden}
:root[data-brand] .home-top{height:clamp(530px,48vw,740px)}
:root[data-brand] .home-top .page-hero--home{position:relative;isolation:isolate;display:grid;height:100%;min-height:clamp(530px,48vw,740px);grid-template-columns:minmax(0,1fr);padding:0;overflow:hidden;background:var(--damoon-background)}
:root[data-brand] .home-top .page-hero--home .page-hero__visual{grid-area:1/1;z-index:0;width:100%;height:100%;min-height:inherit;border-radius:0;box-shadow:none}
:root[data-brand] .home-top .page-hero--home .page-hero__visual::after{position:absolute;inset:0;content:"";background:linear-gradient(90deg,transparent 40%,color-mix(in srgb,var(--damoon-background) 28%,transparent) 100%);pointer-events:none}
:root[dir="ltr"][data-brand] .home-top .page-hero--home .page-hero__visual::after{background:linear-gradient(270deg,transparent 40%,color-mix(in srgb,var(--damoon-background) 28%,transparent) 100%)}
:root[data-brand] .home-top .page-hero--home .page-hero__visual img{width:100%;height:100%;object-fit:cover;object-position:center 54%}
:root[data-brand] .home-top .page-hero--home .page-hero__copy{position:relative;inset:auto;grid-area:1/1;z-index:1;justify-self:start;align-self:center;width:min(46%,620px);margin-inline:clamp(24px,7vw,110px);padding:clamp(26px,4vw,58px);direction:inherit;text-align:start}
:root[data-brand] .home-top .page-hero--home :is(h1,.home-subtitle,.page-hero__lead){max-width:18ch;text-wrap:balance}
:root[data-brand] .home-top .page-hero--home .page-hero__actions{flex-wrap:wrap;gap:10px}
:root[data-brand] .home-top .page-hero--home .page-hero__actions .button{min-width:unset;min-height:48px;padding-inline:20px}
:root[data-brand] .home-top [data-booking-slot]{width:min(1240px,calc(100% - 48px));margin:18px auto 0}
:root[data-brand] .home-intro__visual figcaption,:root[data-brand] .home-gallery-list a::after{background:color-mix(in srgb,var(--damoon-background) 82%,transparent);backdrop-filter:blur(2px)}
:root[data-brand="A"]{--damoon-reservation-radius:14px;--damoon-reservation-shadow:0 8px 22px color-mix(in srgb,var(--damoon-foreground) 10%,transparent);--damoon-reservation-surface:color-mix(in srgb,var(--damoon-background) 78%,transparent);--damoon-hero-surface:color-mix(in srgb,var(--damoon-surface) 84%,transparent);--damoon-radius:14px;--damoon-shadow:0 6px 20px color-mix(in srgb,var(--damoon-foreground) 10%,transparent)}
:root[data-brand="A"] .home-top .page-hero--home .page-hero__copy{background:var(--damoon-hero-surface);border:1px solid color-mix(in srgb,var(--damoon-secondary) 42%,transparent);border-inline-start:4px solid var(--damoon-secondary);border-radius:14px;box-shadow:0 12px 34px color-mix(in srgb,var(--damoon-foreground) 18%,transparent);backdrop-filter:blur(5px)}
:root[data-brand="A"] .booking-strip{border-block-start:3px solid var(--damoon-secondary)}
:root[data-brand="A"] .booking-submit{font-weight:700;box-shadow:0 4px 12px color-mix(in srgb,var(--damoon-action) 23%,transparent)}
:root[data-brand="A"] .home-room-list__grid a{box-shadow:0 6px 18px color-mix(in srgb,var(--damoon-foreground) 9%,transparent)}
:root[data-brand="D"]{--damoon-reservation-radius:3px;--damoon-reservation-shadow:none;--damoon-reservation-surface:color-mix(in srgb,var(--damoon-background) 90%,transparent);--damoon-hero-surface:color-mix(in srgb,var(--damoon-background) 88%,transparent);--damoon-radius:3px;--damoon-shadow:none;--damoon-heading-weight:500}
:root[data-brand="D"] .home-top .page-hero--home .page-hero__copy{width:min(39%,520px);padding:clamp(30px,4.5vw,68px);background:var(--damoon-hero-surface);border:0;border-inline-start:1px solid var(--damoon-control-border);border-radius:0;box-shadow:none;backdrop-filter:blur(2px)}
:root[data-brand="D"] .home-top .page-hero--home h1{font-weight:500;letter-spacing:-.04em}
:root[data-brand="D"] .booking-strip{border-block:1px solid var(--damoon-control-border)}
:root[data-brand="D"] .booking-field{border-radius:0}
:root[data-brand="D"] .booking-submit{font-weight:600;letter-spacing:.015em;box-shadow:none}
:root[data-brand="D"] .home-room-list__grid a{box-shadow:none;border-radius:2px}
:root[data-brand="D"] .home-room-list__grid a:hover{box-shadow:none}
:root[data-brand="D"] .home-room-list__grid strong{font-weight:500}
@supports not ((backdrop-filter:blur(2px)) or (-webkit-backdrop-filter:blur(2px))){:root[data-brand] .home-top .page-hero--home .page-hero__copy,:root[data-brand] .booking-strip,:root[data-brand] .home-room-list__grid .home-source-room__concept{background:var(--damoon-surface)}}
@media(max-width:1000px){:root[data-brand] .booking-form__fields{grid-template-columns:repeat(4,minmax(0,1fr))}:root[data-brand] .booking-submit{grid-column:span 4;min-width:unset}:root[data-brand] .home-intro{width:calc(100% - 44px)}:root[data-brand] .home-room-list__grid{grid-template-columns:repeat(3,minmax(0,1fr))}}
@media(max-width:760px){
  :root[data-brand] .home-top{height:clamp(500px,145vw,650px)}
  :root[data-brand] .home-top .page-hero--home{min-height:clamp(500px,145vw,650px);display:grid;grid-template-columns:minmax(0,1fr);overflow:hidden}
  :root[data-brand] .home-top .page-hero--home .page-hero__visual{grid-area:1/1;height:100%;min-height:inherit;max-height:none}
  :root[data-brand] .home-top .page-hero--home .page-hero__copy,:root[data-brand="D"] .home-top .page-hero--home .page-hero__copy{position:relative;inset:auto;width:calc(100% - 32px);max-width:560px;justify-self:start;align-self:end;margin:0 16px 18px;padding:20px 18px 22px;border-inline-start:3px solid var(--damoon-secondary);border-block-start:0;border-radius:var(--damoon-radius);background:var(--damoon-hero-surface);box-shadow:var(--damoon-shadow);backdrop-filter:blur(3px);direction:inherit;text-align:start}
  :root[data-brand="D"] .home-top .page-hero--home .page-hero__copy{border-inline-start:1px solid var(--damoon-control-border);box-shadow:none}
  :root[data-brand] .home-top .page-hero--home h1{font-size:clamp(32px,9vw,46px);line-height:1.25}
  :root[data-brand] .home-top .page-hero--home .home-subtitle{font-size:clamp(16px,4.5vw,21px)}
  :root[data-brand] .home-top .page-hero--home .page-hero__lead{font-size:13px;line-height:1.75}
  :root[data-brand] .home-top .page-hero--home .page-hero__actions .button{min-height:48px;width:auto}
  :root[data-brand] .home-top [data-booking-slot]{width:calc(100% - 28px);margin:12px auto 0}
  :root[data-brand] .booking-strip{width:100%;margin:0;padding:8px}
  :root[data-brand] .booking-form__fields{grid-template-columns:repeat(2,minmax(0,1fr));grid-template-rows:auto;gap:4px}
  :root[data-brand] .booking-field{height:auto;min-height:58px;padding:8px 10px;border:1px solid var(--damoon-control-border)}
  :root[data-brand] .booking-field>span:first-of-type{font-size:10px}
  :root[data-brand] .booking-field strong,:root[data-brand] .booking-field select{font-size:12px}
  :root[data-brand] .booking-field>svg{width:20px;height:20px}
  :root[data-brand] .booking-submit{grid-column:1/-1;min-height:52px;margin-block-start:3px}
  :root[data-brand] .booking-tracking{margin:8px 4px 0}
  :root[data-brand] .booking-tracking__summary{min-height:46px}
  :root[data-brand] .booking-tracking__form{width:min(100%,540px);grid-template-columns:minmax(0,1fr);gap:8px;padding:10px}
  :root[data-brand] .booking-tracking__form .booking-link{min-height:48px}
  :root[data-brand] .home-intro{width:calc(100% - 28px);margin:30px auto 20px;grid-template-columns:minmax(0,1fr);grid-template-areas:"copy" "visual" "rooms";gap:20px}
  :root[data-brand] .home-intro__copy{display:block;max-width:none;padding:0}
  :root[data-brand] .home-intro__copy h2{font-size:clamp(23px,6vw,32px)}
  :root[data-brand] .home-lobby{height:clamp(220px,66vw,310px);border-radius:var(--damoon-radius)}
  :root[data-brand] .home-side{display:block;padding:0}
  :root[data-brand] .home-room-list{padding:0}
  :root[data-brand] .home-room-list__grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
  :root[data-brand] .home-room-list__grid a{min-height:180px;aspect-ratio:1.05}
  :root[data-brand] .home-room-list__grid strong{padding-inline:9px;font-size:clamp(14px,4vw,18px)}
  :root[data-brand] .home-gallery-list{margin-block-start:22px}
  :root[data-brand] .home-gallery-list>div{grid-template-columns:repeat(2,minmax(0,1fr))}
  :root[data-brand] .home-gallery-list a{height:clamp(110px,35vw,160px)}
  :root[data-brand] .accommodation-page{width:calc(100% - 28px)}
  :root[data-brand] .accommodation-card__body{min-height:170px;padding:14px}
  :root[data-brand] .accommodation-card__body h2{font-size:clamp(17px,4.8vw,22px)}
  :root[data-brand] .accommodation-grid{gap:10px}
}
@media(max-width:380px){:root[data-brand] .home-room-list__grid{grid-template-columns:1fr}:root[data-brand] .home-room-list__grid a{min-height:200px;aspect-ratio:1.45}:root[data-brand] .accommodation-grid{grid-template-columns:1fr}}
@media(prefers-reduced-motion:reduce){:root[data-brand] :is(.home-room-list__grid a,.booking-submit,.booking-tracking__chevron){transition:none}}

/* Round 03: hero, reservation and introduction stay in document flow. */
:root[data-brand] .home-top{display:flex;height:auto;min-height:0;flex-direction:column;gap:clamp(12px,1.6vw,22px);overflow:visible}
:root[data-brand] .home-top .page-hero--home{height:clamp(520px,43vw,700px);min-height:0;flex:0 0 auto;overflow:hidden}
:root[data-brand] .home-top .page-hero--home .page-hero__visual{height:100%;min-height:0}
:root[data-brand] .home-top .page-hero--home .page-hero__visual img{height:100%;min-height:0;object-fit:cover;object-position:center 54%}
:root[data-brand] .home-top .page-hero--home .page-hero__copy{width:min(40%,540px);max-width:540px;padding:clamp(22px,3.2vw,44px);align-self:center;justify-self:start}
:root[data-brand] .home-top .page-hero--home .page-hero__lead{max-width:38ch;margin-block-start:12px;font-size:clamp(14px,1.05vw,16px);line-height:1.75}
:root[data-brand] .home-top .page-hero--home .page-hero__actions{margin-block-start:18px;direction:inherit}
:root[data-brand] .home-top .page-hero--home .page-hero__actions .button{display:inline-flex;width:fit-content;max-width:100%;align-items:center;justify-content:center;gap:12px;min-height:50px;padding:10px 20px;white-space:normal;text-align:center}
:root[data-brand] .home-top .page-hero__arrow{display:inline-grid;flex:0 0 auto;place-items:center;width:1.25em;height:1.25em;line-height:1}
:root[dir="rtl"][data-brand] .home-top .page-hero__arrow::before{content:"←"}
:root[dir="ltr"][data-brand] .home-top .page-hero__arrow::before{content:"→"}
:root[data-brand] .home-top .page-hero--home .page-hero__visual figcaption{inset-inline-start:auto;inset-inline-end:clamp(14px,2vw,28px);inset-block-end:14px;z-index:3;max-width:min(38ch,calc(100% - 28px));font-size:11px;line-height:1.55}
:root[data-brand] .home-top [data-booking-slot]{position:relative;inset:auto;width:min(1240px,calc(100% - 48px));margin:0 auto;z-index:1}
:root[data-brand] .home-intro{position:relative;overflow:visible}
:root[data-brand] .home-intro__copy{position:relative;inset:auto;display:flex;min-width:0;width:100%;max-width:46ch;flex-direction:column;align-items:flex-start;gap:0;color:var(--damoon-foreground)}
:root[data-brand] .home-intro__copy .text-link{display:inline-flex;width:fit-content;max-width:100%;align-items:baseline;gap:.45em;margin-block-start:10px;color:var(--damoon-action);line-height:1.7;overflow-wrap:anywhere}
:root[data-brand] .home-inline-arrow{display:inline-grid;flex:0 0 auto;place-items:center;width:1em;height:1em;line-height:1}
:root[dir="rtl"][data-brand] .home-inline-arrow::before{content:"←"}
:root[dir="ltr"][data-brand] .home-inline-arrow::before{content:"→"}
:root[data-brand] .home-room-list__grid .home-source-room{display:grid;grid-template-columns:minmax(0,1fr);grid-template-rows:auto 1fr auto;align-content:stretch;justify-content:stretch;min-height:0;aspect-ratio:auto;overflow:hidden}
:root[data-brand] .home-room-list__grid .home-source-room>img,:root[data-brand] .home-room-list__grid .home-source-room>picture{grid-row:1;grid-column:1;width:100%;height:auto;aspect-ratio:16/10;object-fit:cover}
:root[data-brand] .home-room-list__grid .home-source-room strong{grid-row:2;grid-column:1;width:100%;box-sizing:border-box;align-self:start;padding:10px 13px 4px;line-height:1.45}
:root[data-brand] .home-room-list__grid .home-source-room strong small{display:block;width:100%;white-space:normal;overflow-wrap:anywhere;font-size:11px;line-height:1.5}
:root[data-brand] .home-room-list__grid .home-source-room .home-room-tile__link{grid-row:3;grid-column:1;display:inline-flex;width:fit-content;max-width:calc(100% - 16px);min-height:40px;align-items:center;align-self:end;justify-self:start;gap:.45em;margin:0 8px;padding:4px 6px;white-space:normal;line-height:1.45}
:root[data-brand="A"] .home-top .page-hero--home .page-hero__copy{width:min(40%,540px);border-radius:14px;background:color-mix(in srgb,var(--damoon-surface) 78%,transparent);box-shadow:0 8px 24px color-mix(in srgb,var(--damoon-foreground) 12%,transparent);backdrop-filter:blur(2px)}
:root[data-brand="D"] .home-top .page-hero--home .page-hero__copy{width:min(36%,480px);border-inline-start:1px solid var(--damoon-control-border);border-radius:2px;background:linear-gradient(90deg,color-mix(in srgb,var(--damoon-background) 78%,transparent),color-mix(in srgb,var(--damoon-background) 64%,transparent));box-shadow:none;backdrop-filter:none}
@media(max-width:760px){
  :root[data-brand] .home-top{height:auto;gap:12px}
  :root[data-brand] .home-top .page-hero--home{height:clamp(440px,118vw,520px);min-height:0;grid-template-columns:minmax(0,1fr);overflow:hidden}
  :root[data-brand] .home-top .page-hero--home .page-hero__visual{grid-area:1/1;height:100%;min-height:0}
  :root[data-brand] .home-top .page-hero--home .page-hero__visual img{height:100%;min-height:0;object-fit:cover;object-position:center 56%}
  :root[data-brand] .home-top .page-hero--home .page-hero__copy,:root[data-brand="D"] .home-top .page-hero--home .page-hero__copy{position:relative;inset:auto;grid-area:1/1;justify-self:start;align-self:end;width:calc(100% - 28px);max-width:560px;margin:0 14px 14px;padding:16px 18px 18px;text-align:start}
  :root[data-brand="A"] .home-top .page-hero--home .page-hero__copy{border-inline-start:3px solid var(--damoon-secondary);border-radius:12px;background:color-mix(in srgb,var(--damoon-surface) 80%,transparent);box-shadow:0 5px 16px color-mix(in srgb,var(--damoon-foreground) 12%,transparent);backdrop-filter:blur(2px)}
  :root[data-brand="D"] .home-top .page-hero--home .page-hero__copy{border-inline-start:1px solid var(--damoon-control-border);border-block-start:1px solid var(--damoon-control-border);border-radius:2px;background:color-mix(in srgb,var(--damoon-background) 82%,transparent);box-shadow:none;backdrop-filter:none}
  :root[data-brand] .home-top .page-hero--home .eyebrow{margin-block-end:6px;font-size:12px;line-height:1.5}
  :root[data-brand] .home-top .page-hero--home h1{font-size:clamp(30px,8vw,40px);line-height:1.2;letter-spacing:-.02em}
  :root[data-brand] .home-top .page-hero--home .home-subtitle{margin-block-start:4px;font-size:clamp(15px,4.3vw,19px);line-height:1.5}
  :root[data-brand] .home-top .page-hero--home .page-hero__lead{max-width:42ch;margin-block-start:8px;font-size:13px;line-height:1.65}
  :root[data-brand] .home-top .page-hero--home .page-hero__actions{width:auto;margin-block-start:10px}
  :root[data-brand] .home-top .page-hero--home .page-hero__actions .button{width:fit-content;min-width:0;min-height:48px;padding:9px 16px;font-size:14px}
  :root[data-brand] .home-top .page-hero--home .page-hero__visual figcaption{inset-inline-start:auto;inset-inline-end:10px;inset-block-start:10px;inset-block-end:auto;max-width:calc(100% - 20px);padding:4px 8px;font-size:10px;line-height:1.5}
  :root[data-brand] .home-top [data-booking-slot]{width:calc(100% - 28px);margin:0 auto}
  :root[data-brand] .booking-strip{padding:7px}
  :root[data-brand] .booking-form__fields{gap:4px}
  :root[data-brand] .booking-field{min-height:52px;padding:6px 9px}
  :root[data-brand] .booking-field strong,:root[data-brand] .booking-field select{font-size:12px;line-height:1.4}
  :root[data-brand] .booking-submit{min-height:48px}
  :root[data-brand] .booking-tracking{margin:4px 2px 0}
  :root[data-brand] .booking-tracking__summary{min-height:40px;padding-block:5px}
  :root[data-brand] .booking-demo-entry{margin-block-start:2px}
  :root[data-brand] .home-intro{position:relative;width:calc(100% - 28px);margin:26px auto 22px;grid-template-columns:minmax(0,1fr);grid-template-areas:"copy" "visual" "rooms";gap:16px;overflow:visible}
  :root[data-brand] .home-intro__copy{position:relative;inset:auto;display:block;grid-area:copy;width:auto;max-width:none;padding:0;color:var(--damoon-foreground)}
  :root[data-brand] .home-intro__copy .eyebrow{color:var(--damoon-action)}
  :root[data-brand] .home-intro__copy h2{max-width:26ch;font-size:clamp(23px,6vw,30px);line-height:1.45}
  :root[data-brand] .home-intro__copy>p:not(.eyebrow){max-width:58ch;margin-block-start:8px;color:var(--muted);font-size:14px;line-height:1.75}
  :root[data-brand] .home-intro__copy .text-link{display:inline-flex;min-height:40px;margin-block-start:8px;font-size:13px}
  :root[data-brand] .home-room-list__grid .home-source-room{min-height:0;aspect-ratio:auto}
  :root[data-brand] .home-room-list__grid .home-source-room>img,:root[data-brand] .home-room-list__grid .home-source-room>picture{height:auto;aspect-ratio:16/10}
  :root[data-brand] .home-room-list__grid .home-source-room strong{min-height:0;padding:9px 9px 3px;font-size:clamp(14px,3.9vw,17px)}
  :root[data-brand] .home-room-list__grid .home-source-room strong small{font-size:10px}
  :root[data-brand] .home-room-list__grid .home-source-room .home-room-tile__link{min-height:40px;margin:0 6px 4px;padding-inline:5px;font-size:11px}
  :root[data-brand] .home-lobby{grid-area:visual}
}
@media(max-width:380px){:root[data-brand] .home-top .page-hero--home .page-hero__copy{padding-inline:14px}:root[data-brand] .home-top .page-hero--home .page-hero__lead{font-size:12px}}
`;
}
