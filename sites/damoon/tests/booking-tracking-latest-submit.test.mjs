import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { chromium } from "playwright";

const siteRoot = dirname(dirname(fileURLToPath(import.meta.url)));

async function freePort() {
  const server = createServer();
  await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  return port;
}

async function waitReady(url, child) {
  for (let attempt = 0; attempt < 40; attempt++) {
    if (child.exitCode !== null) throw new Error(`Damoon server exited early (${child.exitCode}).`);
    try { if ((await fetch(url)).ok) return; } catch { /* wait for startup */ }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error("Damoon local server did not become ready.");
}

test("guest tracking keeps the result for the latest submitted reference", { timeout: 30000 }, async t => {
  const executablePath = process.env.CHROME_PATH || (process.platform === "win32" ? "C:/Program Files/Google/Chrome/Application/chrome.exe" : undefined);
  if (executablePath && !existsSync(executablePath)) {
    t.skip("Installed Chrome is unavailable; this regression requires the existing browser runtime.");
    return;
  }

  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, [join(siteRoot, "server.mjs")], {
    cwd: siteRoot,
    env: { ...process.env, PORT: String(port) },
    windowsHide: true,
    stdio: "ignore",
  });
  let browser;
  let stage = "launch";
  try {
    await waitReady(`${base}/healthz`, child);
    browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}), args: ["--disable-features=HttpsFirstBalancedModeAutoEnable,HttpsUpgrades"] });
    const page = await browser.newPage();
    const firstReference = "012345";
    const latestReference = "654321";
    // Control response order in the page so browser network scheduling cannot
    // serialize the two identical endpoint URLs.
    await page.addInitScript(({ firstReference }) => {
      const originalFetch = window.fetch.bind(window);
      window.__trackingTest = { references: [], released: false };
      window.fetch = (input, init) => {
        if (input !== "/api/hotel/v1/requests/status") return originalFetch(input, init);
        const { trackingCode: reference, property } = JSON.parse(init.body);
        if (property !== "damoon-hotel") throw Error("Unexpected property");
        window.__trackingTest.references.push(reference);
        const response = status => new Response(JSON.stringify({ status }), {
          status: 200, headers: { "content-type": "application/json" },
        });
        if (reference === firstReference) {
          return new Promise(resolve => {
            window.__trackingTest.release = () => { window.__trackingTest.released = true; resolve(response("RECEIVED")); };
          });
        }
        return Promise.resolve(response("IN_REVIEW"));
      };
    }, { firstReference });

    page.setDefaultTimeout(10000);
    stage = "open page";
    await page.goto(`${base}/en/`, { waitUntil: "load", timeout: 15000 });
    const input = page.locator("[data-track-code]");
    const submit = page.locator("[data-track-request] button[type=submit]");
    const result = page.locator("[data-track-result]");

    stage = "submit first reference";
    await page.locator(".booking-tracking > summary").click();
    await input.fill(firstReference);
    await submit.click();
    await page.waitForFunction(reference => window.__trackingTest.references[0] === reference, firstReference);

    stage = "submit latest reference";
    // Dispatch the second submit event directly. Some Chromium builds suppress
    // rapid repeated native form submissions before the handler receives them.
    const references = await page.locator("[data-track-request]").evaluate((form, reference) => {
      form.querySelector("[data-track-code]").value = reference;
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      return window.__trackingTest.references;
    }, latestReference);
    assert.deepEqual(references, [firstReference, latestReference]);
    await result.getByText("Under review").waitFor({ state: "visible", timeout: 3000 });

    await page.evaluate(() => window.__trackingTest.release());
    await page.waitForFunction(() => window.__trackingTest.released);
    await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 50)));
    await result.getByText("Under review").waitFor({ state: "visible", timeout: 3000 });
    assert.equal((await result.textContent()).trim(), "Under review");
  } catch (error) {
    throw new Error(`Tracking acceptance failed during ${stage}`, { cause: error });
  } finally {
    await browser?.close();
    child.kill();
  }
});
