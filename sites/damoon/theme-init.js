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
})();
