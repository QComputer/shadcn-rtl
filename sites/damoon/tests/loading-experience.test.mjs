import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import test from "node:test";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = resolve(root, "../..");
const themes = ["A-light", "A-dark", "D-light", "D-dark"];

async function loadRuntime({ locale = "fa", scriptPath = "/theme-init.js" } = {}) {
  const source = await readFile(resolve(root, "theme-init.js"), "utf8");
  const document = {
    documentElement: { dataset: {}, lang: "fa", dir: "rtl" },
    currentScript: { src: `https://damoon.test${scriptPath}` },
    querySelector: () => null,
    addEventListener: () => {},
  };
  const localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
  const context = {
    document,
    localStorage,
    location: { href: `https://damoon.test/${locale === "fa" ? "" : `${locale}/`}` },
    URL,
    Object,
    MutationObserver: class { observe() {} disconnect() {} },
  };
  context.globalThis = context;
  vm.runInNewContext(source, context, { filename: "theme-init.js" });
  return { api: context.DamoonLoadingExperiences, document };
}

test("the approved catalog resolves all 16 models, H03 defaults and safe common/per-theme overrides", async () => {
  const catalog = JSON.parse(await readFile(resolve(root, "loading-experience/catalog.json"), "utf8"));
  const { api } = await loadRuntime();
  assert.deepEqual([...api.themes], themes);
  assert.deepEqual([...api.models].sort(), catalog.models.map(({ id }) => id).sort());
  assert.equal(api.models.length, 16);
  assert.deepEqual(JSON.parse(JSON.stringify(api.defaultSelection)), Object.fromEntries(themes.map((theme) => [theme, "H03"])));
  for (const theme of themes) assert.equal(api.resolveModel(theme), "H03");

  for (const theme of themes) assert.equal(api.resolveModel(theme, "M08"), "M08");
  const independent = { "A-light": "H01", "A-dark": "M04", "D-light": "C03", "D-dark": "H04" };
  for (const theme of themes) assert.equal(api.resolveModel(theme, independent), independent[theme]);
  for (const invalid of [null, "C02;alert(1)", "../../elsewhere", "V03", ""]) {
    assert.equal(api.resolveModel("A-light", invalid), "H03");
  }
  assert.equal(api.resolveModel("unknown-theme", "M01"), "M01", "an allowlisted common model can be shared after a safe theme fallback");
  assert.equal(api.resolveTheme("D-dark"), "D-dark");
  assert.equal(api.resolveTheme("../../tenant"), "A-light");
});

test("loading assets are fixed local allowlisted URLs with localized accessible labels and still fallbacks", async () => {
  const { api } = await loadRuntime({ scriptPath: "/damoon-front/theme-init.js" });
  assert.deepEqual(JSON.parse(JSON.stringify(api.messages)), {
    fa: "لطفاً منتظر بمانید", en: "Please wait", ar: "يرجى الانتظار",
  });
  for (const theme of themes) {
    const urls = api.assetUrls(theme, "H03");
    assert.equal(urls.animated, `/damoon-front/loading-experience/assets/${theme}/H03/loader.svg`);
    assert.equal(urls.still, `/damoon-front/loading-experience/assets/${theme}/H03/still.svg`);
    assert.equal(api.assetUrls(theme, "../../evil").animated, `/damoon-front/loading-experience/assets/${theme}/H03/loader.svg`);
  }

  const image = { src: "", onerror: null };
  const stillSource = { srcset: "" };
  const label = { textContent: "" };
  const attributes = {};
  const element = {
    nodeType: 1,
    dataset: {},
    matches: (selector) => selector === "[data-damoon-loading]",
    setAttribute: (name, value) => { attributes[name] = value; },
    querySelector: (selector) => selector.includes("loading-image") ? image : selector.includes("loading-static") ? stillSource : label,
  };
  const result = api.apply(element, "D-dark", "ar", { common: "M05" });
  assert.equal(result.model, "M05");
  assert.equal(element.dir, "rtl");
  assert.equal(element.lang, "ar");
  assert.equal(attributes["aria-busy"], "true");
  assert.equal(attributes.role, "status");
  assert.equal(attributes["aria-live"], "polite");
  assert.equal(image.src, "/damoon-front/loading-experience/assets/D-dark/M05/loader.svg");
  assert.equal(stillSource.srcset, "/damoon-front/loading-experience/assets/D-dark/M05/still.svg");
  assert.equal(label.textContent, "يرجى الانتظار");
});

test("source library contains the full four-theme asset matrix without unsafe SVG features", async () => {
  const themeDirs = await readdir(resolve(root, "loading-experience/assets"), { withFileTypes: true });
  assert.deepEqual(themeDirs.filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort(), [...themes].sort());
  const catalog = JSON.parse(await readFile(resolve(root, "loading-experience/catalog.json"), "utf8"));
  let svgCount = 0;
  for (const theme of themes) {
    const ids = await readdir(resolve(root, "loading-experience/assets", theme), { withFileTypes: true });
    for (const { id } of catalog.models) {
      assert.ok(ids.some((entry) => entry.isDirectory() && entry.name === id), `${theme}/${id} exists`);
      for (const filename of ["loader.svg", "still.svg"]) {
        const svg = await readFile(resolve(root, "loading-experience/assets", theme, id, filename), "utf8");
        assert.match(svg, /^<svg\b/u, `${theme}/${id}/${filename} is an SVG image`);
        assert.doesNotMatch(svg, /<script\b|<foreignObject\b|(?:href|src)=["'](?:https?:|\/\/|data:)/iu, `${theme}/${id}/${filename} has no script, foreign object or external asset`);
        svgCount += 1;
      }
    }
    assert.ok(await readFile(resolve(root, "loading-experience/assets", theme, "design-tokens.json"), "utf8"));
  }
  assert.equal(svgCount, 128);
});

test("checked-in source and public projection retain verified bytes without publishing preview material", async () => {
  const sourceRoot = resolve(root, "loading-experience");
  const checksumText = await readFile(resolve(sourceRoot, "SHA256SUMS.txt"), "utf8");
  const checksums = new Map(checksumText.trim().split(/\r?\n/u).map((line) => {
    const match = /^([a-f0-9]{64})  (.+)$/u.exec(line);
    assert.ok(match, `valid SHA256 row: ${line}`);
    return [match[2], match[1]];
  }));
  const walk = async (directory, prefix = "") => {
    const output = [];
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) output.push(...await walk(resolve(directory, entry.name), relative));
      else if (entry.name !== "SHA256SUMS.txt") output.push(relative);
    }
    return output;
  };
  const sourceFiles = await walk(sourceRoot);
  assert.equal(checksums.size, sourceFiles.length);
  for (const relative of sourceFiles) {
    const bytes = await readFile(resolve(sourceRoot, relative));
    assert.equal(createHash("sha256").update(bytes).digest("hex"), checksums.get(relative), `${relative} remains byte-identical to the reviewed source manifest`);
  }

  const catalog = JSON.parse(await readFile(resolve(sourceRoot, "catalog.json"), "utf8"));
  const publicRoot = resolve(repoRoot, "public/damoon-front/loading-experience/assets");
  const publicFiles = await walk(publicRoot);
  assert.equal(publicFiles.length, 132, "public bundle contains 128 model SVGs and four theme token files");
  for (const theme of themes) {
    const palette = JSON.parse(await readFile(resolve(sourceRoot, "assets", theme, "design-tokens.json"), "utf8"));
    assert.deepEqual(palette, catalog.themes[theme], `${theme} uses the approved catalog palette`);
    assert.equal(publicFiles.filter((file) => file.startsWith(`${theme}/`) && file.endsWith(".svg")).length, 32);
    for (const { id } of catalog.models) {
      for (const filename of ["loader.svg", "still.svg"]) {
        const relative = `${theme}/${id}/${filename}`;
        const sourceBytes = await readFile(resolve(sourceRoot, "assets", relative));
        const publicBytes = await readFile(resolve(publicRoot, relative));
        assert.deepEqual(publicBytes, sourceBytes, `${relative} is copied without modification`);
      }
    }
  }
  assert.ok(publicFiles.every((file) => file.endsWith(".svg") || file.endsWith("design-tokens.json")));
  const releaseManifest = JSON.parse(await readFile(resolve(repoRoot, "public/damoon-front/release-manifest.json"), "utf8"));
  assert.equal(Object.keys(releaseManifest.files).filter((file) => file.startsWith("loading-experience/assets/")).length, 132);
});
