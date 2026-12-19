import "server-only";
import { chromium, type Browser } from "playwright";

export type PdfAsset = { contentType: string; body: Buffer };
export class PdfCapacityError extends Error {}

type RendererState = { browser?: Promise<Browser>; active: number };
const globals = globalThis as typeof globalThis & { bazarbaazPdfRenderer?: RendererState };
const state = globals.bazarbaazPdfRenderer ||= { active: 0 };
const origin = "https://document.invalid";

function getBrowser() {
  if (!state.browser) {
    const pending = chromium.launch({
      channel: "chromium", headless: true, timeout: 30000,
      args: ["--disable-background-networking", "--disable-component-update", "--disable-sync"],
    }).then(browser => {
      browser.once("disconnected", () => { if (state.browser === pending) state.browser = undefined; });
      return browser;
    }).catch(error => {
      if (state.browser === pending) state.browser = undefined;
      throw error;
    });
    state.browser = pending;
  }
  return state.browser;
}

/** Close the shared browser after standalone jobs and test processes finish. */
export async function closePdfRenderer() {
  const browser = state.browser;
  state.browser = undefined;
  if (browser) await (await browser.catch(() => undefined))?.close();
}

/** Render trusted server templates with an explicit, in-memory asset allowlist. */
export async function renderChromiumPdf(html: string, assets: Readonly<Record<string, PdfAsset>> = {}): Promise<Buffer> {
  if (state.active >= 2) throw new PdfCapacityError("PDF renderer is busy");
  state.active++;
  let context: Awaited<ReturnType<Browser["newContext"]>> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const browser = await getBrowser();
    context = await browser.newContext({ javaScriptEnabled: false, serviceWorkers: "block" });
    await context.route("**/*", async route => {
      const request = route.request(), url = new URL(request.url());
      if (request.method() !== "GET" || url.origin !== origin || url.search) return route.abort();
      if (url.pathname === "/document") return route.fulfill({ contentType: "text/html; charset=utf-8", body: html });
      const asset = Object.prototype.hasOwnProperty.call(assets, url.pathname) ? assets[url.pathname] : undefined;
      return asset ? route.fulfill({ contentType: asset.contentType, body: asset.body }) : route.abort();
    });
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    const work = (async () => {
      await page.goto(origin + "/document", { waitUntil: "load", timeout: 15000 });
      await page.evaluate(async () => {
        await document.fonts.ready;
        await Promise.all(Array.from(document.images, image => image.decode()));
      });
      return page.pdf({ format: "A4", preferCSSPageSize: true, printBackground: true });
    })();
    return await Promise.race([work, new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("PDF rendering timed out")), 20000);
      timer.unref();
    })]);
  } finally {
    if (timer) clearTimeout(timer);
    await context?.close().catch(() => undefined);
    state.active--;
  }
}
