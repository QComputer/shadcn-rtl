import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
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

test("independent stay coordination request requires and sends every guest name", { timeout: 60000 }, async t => {
  const executablePath = process.env.CHROME_PATH || (process.platform === "win32" ? "C:/Program Files/Google/Chrome/Application/chrome.exe" : undefined);
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, [join(siteRoot, "server.mjs")], {
    cwd: siteRoot,
    env: { ...process.env, PORT: String(port) },
    windowsHide: true,
    stdio: "ignore",
  });
  let browser;
  try {
    for (let attempt = 0; attempt < 40; attempt++) {
      if (child.exitCode !== null) throw new Error(`Damoon server exited early (${child.exitCode}).`);
      try { if ((await fetch(`${base}/healthz`)).ok) break; } catch { /* wait for startup */ }
      await new Promise(resolve => setTimeout(resolve, 100));
      if (attempt === 39) throw new Error("Damoon local server did not become ready.");
    }
    const executable = executablePath && (await import("node:fs")).existsSync(executablePath) ? executablePath : undefined;
    browser = await chromium.launch({ headless: true, ...(executable ? { executablePath: executable } : {}), args: ["--disable-features=HttpsFirstBalancedModeAutoEnable,HttpsUpgrades"] });
    const page = await browser.newPage();
    const checkIn = new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10);
    const checkOut = new Date(Date.now() + 12 * 86400000).toISOString().slice(0, 10);
    await page.goto(`${base}/en/contact?room=studio-suite&checkIn=${checkIn}&checkOut=${checkOut}&adults=2&guests=2&children=1&childAges=7`, { waitUntil: "domcontentloaded" });
    const form = page.locator("[data-coordination-request]");
    await form.waitFor({ state: "visible" });
    assert.equal(await form.locator("[data-request-adult-name]").getAttribute("maxlength"), "120");
    assert.equal(await form.locator("[data-request-child-name]").getAttribute("maxlength"), "120");
    assert.equal(await form.locator("[data-request-adult-name]").getAttribute("required"), "");
    assert.equal(await form.locator("[data-request-child-name]").getAttribute("required"), "");

    const payloads = [];
    const idempotencyKeys = [];
    await page.route("**/api/hotel/v1/requests", async route => {
      payloads.push(route.request().postDataJSON());
      idempotencyKeys.push(route.request().headers()["idempotency-key"]);
      const attempt = payloads.length;
      await route.fulfill(attempt === 1
        ? { status: 503, contentType: "application/json", body: JSON.stringify({ error: "Unavailable" }) }
        : { status: 201, contentType: "application/json", body: JSON.stringify({ reference: "G".repeat(43) }) });
    });
    let requests = 0;
    page.on("request", request => { if (request.url().endsWith("/api/hotel/v1/requests") && request.method() === "POST") requests++; });
    await form.locator("button[type=submit]").click();
    assert.equal(requests, 0, "required companion names block submission before a request is sent");

    await form.locator("[name=fullName]").fill("Primary Guest");
    await form.locator("[data-request-adult-name]").fill("Adult Companion");
    await form.locator("[data-request-child-name]").fill("Child Companion");
    await form.locator("[name=phone]").fill("+989121234567");
    await form.locator("button[type=submit]").click();
    await page.locator("[data-request-result]").getByText("The request could not be submitted").waitFor();
    assert.equal(await form.locator("[data-request-adult-name]").inputValue(), "Adult Companion", "failed submission preserves the companion name");
    assert.equal(await form.locator("[data-request-child-name]").inputValue(), "Child Companion", "failed submission preserves the child name");
    await form.locator("button[type=submit]").click();
    await page.locator("[data-request-result]").getByText(/Tracking reference/).waitFor();

    assert.deepEqual(payloads[0].guestNames, ["Primary Guest", "Adult Companion", "Child Companion"]);
    assert.deepEqual(payloads[0].occupancy, { adults: 2, children: 1, childAges: [7] });
    assert.equal(payloads[0].preferredCategory, "studio-suite");
    assert.deepEqual(payloads[1], payloads[0], "retry reuses the same guest details after the failed response");
    assert.equal(idempotencyKeys[1], idempotencyKeys[0], "same request retry preserves its idempotency key");
    await page.close();
  } finally {
    await browser?.close();
    child.kill();
  }
});
