(() => {
  const root = document.documentElement;
  let brand = "A";
  let mode = "light";
  try {
    const savedBrand = localStorage.getItem("bazarbaaz:hotel:damoon:brand");
    const savedMode = localStorage.getItem("bazarbaaz:hotel:damoon:mode");
    const legacyPalette = localStorage.getItem("damoon-palette");
    const legacyMode = localStorage.getItem("damoon-theme");
    if (savedBrand === "A" || savedBrand === "D") brand = savedBrand;
    else if (legacyPalette) brand = "A";
    if (savedMode === "light" || savedMode === "dark") mode = savedMode;
    else if (legacyMode === "light" || legacyMode === "dark") mode = legacyMode;
    localStorage.setItem("bazarbaaz:hotel:damoon:brand", brand);
    localStorage.setItem("bazarbaaz:hotel:damoon:mode", mode);
    localStorage.removeItem("damoon-palette");
    localStorage.removeItem("damoon-theme");
  } catch { /* Private browsing uses the approved default for this page load. */ }
  Object.assign(root.dataset, { brand, mode, palette: "hermes", theme: mode });
  const requestedLocale = new URL(location.href).pathname.split("/").filter(Boolean)[0];
  const locale = ["fa", "en", "ar"].includes(requestedLocale) ? requestedLocale : "fa";
  root.lang = locale;
  root.dir = locale === "en" ? "ltr" : "rtl";

  // This is the single client-side loading selection contract. Models and
  // themes are allowlisted; configuration can never supply an asset URL.
  const themes = Object.freeze(["A-light", "A-dark", "D-light", "D-dark"]);
  const models = Object.freeze(["H01", "H02", "H03", "H04", "M01", "M02", "M03", "M04", "M05", "M06", "M07", "M08", "C01", "C02", "C03", "C04"]);
  const defaultSelection = Object.freeze({ "A-light": "H03", "A-dark": "H03", "D-light": "H03", "D-dark": "H03" });
  const messages = Object.freeze({ fa: "لطفاً منتظر بمانید", en: "Please wait", ar: "يرجى الانتظار" });
  const scriptPath = document.currentScript?.src ? new URL(document.currentScript.src, location.href).pathname : "";
  const assetPrefix = scriptPath.startsWith("/damoon-front/") ? "/damoon-front" : "";
  const isAllowedModel = (model) => models.includes(model);
  function resolveTheme(theme) { return themes.includes(theme) ? theme : "A-light"; }
  function resolveModel(theme, selection = defaultSelection) {
    const safeTheme = resolveTheme(theme);
    const candidate = typeof selection === "string"
      ? selection
      : selection && typeof selection === "object"
        ? Object.prototype.hasOwnProperty.call(selection, safeTheme) ? selection[safeTheme] : selection.common
        : defaultSelection[safeTheme];
    return isAllowedModel(candidate) ? candidate : "H03";
  }
  function assetUrls(theme, model) {
    const safeTheme = resolveTheme(theme);
    const safeModel = resolveModel(safeTheme, model);
    const base = `${assetPrefix}/loading-experience/damoon-front/assets/${safeTheme}/${safeModel}`;
    return Object.freeze({ animated: `${base}/loader.svg`, still: `${base}/still.svg` });
  }
  function apply(elementOrDocument, theme, localeValue, selection = defaultSelection) {
    const doc = elementOrDocument?.nodeType === 9 ? elementOrDocument : elementOrDocument?.ownerDocument;
    const element = elementOrDocument?.matches?.("[data-damoon-loading]")
      ? elementOrDocument
      : doc?.querySelector?.("[data-damoon-loading]");
    if (!element) return null;
    const safeTheme = resolveTheme(theme || `${root.dataset.brand}-${root.dataset.mode}`);
    const safeModel = resolveModel(safeTheme, selection);
    const safeLocale = Object.prototype.hasOwnProperty.call(messages, localeValue) ? localeValue : "fa";
    const urls = assetUrls(safeTheme, safeModel);
    const image = element.querySelector("[data-damoon-loading-image]");
    const stillSource = element.querySelector("[data-damoon-loading-static]");
    const label = element.querySelector("[data-damoon-loading-label]");
    element.dataset.theme = safeTheme;
    element.dataset.model = safeModel;
    element.lang = safeLocale;
    element.dir = safeLocale === "en" ? "ltr" : "rtl";
    element.setAttribute("aria-busy", "true");
    element.setAttribute("role", "status");
    element.setAttribute("aria-live", "polite");
    if (stillSource) stillSource.srcset = urls.still;
    if (image && image.src !== new URL(urls.animated, location.href).href) {
      image.onerror = () => { image.onerror = null; image.src = urls.still; };
      image.src = urls.animated;
    }
    if (label) label.textContent = messages[safeLocale];
    return Object.freeze({ theme: safeTheme, model: safeModel, locale: safeLocale, ...urls });
  }
  function failLoading() {
    const element = document.querySelector("[data-damoon-loading]");
    if (!element) return;
    const label = element.querySelector("[data-damoon-loading-label]");
    const failure = {
      fa: "بارگذاری صفحه انجام نشد. صفحه را دوباره بارگیری کنید.",
      en: "The page could not load. Please reload it.",
      ar: "تعذر تحميل الصفحة. يرجى إعادة تحميلها.",
    };
    element.setAttribute("aria-busy", "false");
    element.setAttribute("role", "alert");
    element.setAttribute("aria-live", "assertive");
    const image = element.querySelector("[data-damoon-loading-image]");
    const still = assetUrls(element.dataset.theme || `${root.dataset.brand}-${root.dataset.mode}`, element.dataset.model || "H03").still;
    if (image && image.src !== new URL(still, location.href).href) image.src = still;
    if (label) label.textContent = failure[Object.prototype.hasOwnProperty.call(failure, root.lang) ? root.lang : "fa"];
  }
  document.addEventListener("error", (event) => {
    if (event.target?.id === "damoon-app-script") failLoading();
  }, true);
  const api = Object.freeze({ themes, models, defaultSelection, messages, resolveTheme, resolveModel, assetUrls, apply });
  globalThis.DamoonLoadingExperiences = api;
  const applyWhenReady = (node) => {
    const element = node?.nodeType === 1 && node.matches("[data-damoon-loading]")
      ? node
      : node?.querySelector?.("[data-damoon-loading]");
    if (!element) return null;
    requestAnimationFrame(() => {
      if (element.isConnected && element.getAttribute("aria-busy") !== "false") {
        apply(element, `${root.dataset.brand}-${root.dataset.mode}`, root.lang);
      }
    });
    return element;
  };
  if (!applyWhenReady(document)) {
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (applyWhenReady(node)) { observer.disconnect(); return; }
        }
      }
    });
    observer.observe(document.documentElement, { childList: true, subtree: true });
  }
})();
