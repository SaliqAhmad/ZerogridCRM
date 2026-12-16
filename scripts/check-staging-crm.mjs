import assert from "node:assert/strict";
import { chromium, devices } from "../tmp/mobile-qa/node_modules/playwright-core/index.mjs";

function required(key) {
  const value = process.env[key]?.trim();
  assert(value, `Set ${key} for the disposable staging workspace.`);
  return value;
}

const base = new URL(required("CRM_QA_BASE_URL"));
assert(["https:", "http:"].includes(base.protocol) && !base.username && !base.password);
const expectedWorkspace = required("CRM_QA_WORKSPACE");
const write = process.env.CRM_QA_ALLOW_WRITES === "1";
const profileOnly = process.argv.includes("--profile-map");
const portalEmail = write && !profileOnly ? required("CRM_QA_PORTAL_EMAIL") : null;
if (portalEmail) {
  assert(portalEmail.endsWith("@example.test"), "Use a synthetic @example.test portal email.");
  required("CRM_QA_OWNER");
}
const { defaultBrowserType: _deviceBrowser, ...mobile } = devices["Pixel 7"];
const browser = await chromium.launch({
  channel: process.env.CRM_QA_BROWSER ? undefined : "chrome",
  executablePath: process.env.CRM_QA_BROWSER,
});

try {
  const context = await browser.newContext(profileOnly ? mobile : {});
  const page = await context.newPage();
  page.setDefaultTimeout(30_000);
  const open = (path) => page.goto(new URL(path, base).href);
  await open("/auth");
  await page.locator("#email").fill(required("CRM_QA_EMAIL"));
  const password = required("CRM_QA_PASSWORD");
  try {
    await page.locator("#password").fill(password);
  } catch {
    throw new Error("The staging password field did not become available.");
  }
  await page.getByRole("button", { name: /^sign in$/i }).click();
  await page.waitForURL((url) => url.origin === base.origin && !url.pathname.startsWith("/auth"));
  await page.waitForFunction((name) => document.title.endsWith(name), expectedWorkspace);

  if (profileOnly) {
    const cdp = await context.newCDPSession(page);
    await cdp.send("Network.enable");
    await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
    await cdp.send("Network.emulateNetworkConditions", {
      offline: false,
      latency: 150,
      downloadThroughput: 200_000,
      uploadThroughput: 93_750,
    });
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    const samples = [];
    for (let i = 0; i < 3; i++) {
      await open("/inbox?view=properties");
      await page.locator("canvas.mapboxgl-canvas, canvas.maplibregl-canvas").first().waitFor();
      const canvasMs = await page.evaluate(() => Math.round(performance.now()));
      await page
        .locator('[data-parcel-state="ready"], [data-parcel-state="error"]')
        .first()
        .waitFor({ timeout: 45000 });
      samples.push(
        await page.evaluate((canvasMs) => {
          const explorer = document.querySelector("[data-parcel-state]");
          const canvas = document.querySelector(
            "canvas.mapboxgl-canvas, canvas.maplibregl-canvas",
          );
          return {
            canvasMs,
            observedMs: Math.round(performance.now()),
            parcelState: explorer.dataset.parcelState,
            visibleFootprints: Number(explorer.dataset.parcelCount),
            provider: canvas?.classList.contains("mapboxgl-canvas")
              ? "Mapbox"
              : "OpenFreeMap",
            assets: performance
              .getEntriesByType("resource")
              .filter((entry) =>
                /mapbox-property-map|property-street-map|maplibre-gl-worker/.test(entry.name),
              )
              .map((entry) => ({
                file: new URL(entry.name).pathname.split("/").at(-1),
                encodedBytes: entry.encodedBodySize,
                startMs: Math.round(entry.startTime),
                endMs: Math.round(entry.responseEnd),
              })),
          };
        }, canvasMs),
      );
    }
    console.log(JSON.stringify(samples, null, 2));
  } else {
    await open("/inbox?view=properties");
    const address = required("CRM_QA_PROPERTY_ADDRESS");
    const addressLabel = address.split(",")[0].trim();
    await page.getByPlaceholder("Town or address").fill(address);
    await page.getByRole("button", { name: "Search properties", exact: true }).click();
    await page
      .getByRole("button", { name: /^(Assign|Change) owner$/ })
      .first()
      .or(page.locator("[data-parcel-result]").filter({ hasText: addressLabel }).first())
      .first()
      .waitFor();
    const match = page.locator("[data-parcel-result]").filter({ hasText: addressLabel }).first();
    if (await match.isVisible()) await match.click();
    const assign = page.getByRole("button", { name: /^(Assign|Change) owner$/ });
    await assign.click();
    const assignment = page.getByRole("dialog", { name: "Assign household" });
    await assignment.waitFor();
    assert((await assignment.innerText()).toLowerCase().includes(addressLabel.toLowerCase()));
    if (write) {
      const unit = page.getByLabel("Unit number", { exact: true });
      if (await unit.isVisible()) await unit.fill(required("CRM_QA_PROPERTY_UNIT"));
      await assignment.getByRole("radio", { name: required("CRM_QA_OWNER"), exact: true }).check();
      await assignment.getByRole("button", { name: "Confirm assignment" }).click();
      await page.getByText("Household assigned.", { exact: true }).waitFor();
    }
    console.log(`Property search and assignment ${write ? "saved" : "dialog verified"}.`);

    const lead = required("CRM_QA_LEAD_ID");
    assert.match(lead, /^[\da-f-]{36}$/i);
    await open("/leads/" + lead);
    await page.getByRole("tab", { name: "Installation", exact: true }).click();
    await page.getByRole("button", { name: "View all stages" }).click();
    const stages = page.getByRole("dialog", { name: "All workflow stages" });
    await stages
      .getByText(/assessment/i)
      .first()
      .waitFor();
    if (write) {
      await stages.getByRole("button", { name: /assessment.*current/i }).click();
      const assessment = page.getByRole("dialog");
      const date = new Date().toISOString().slice(0, 10);
      await assessment.getByLabel("Assessment date").fill(date);
      await assessment
        .getByRole("button", { name: "Mark assessment complete", exact: true })
        .click();
      await assessment.waitFor({ state: "hidden" });
      await page.reload();
      await page.getByRole("tab", { name: "Installation", exact: true }).click();
      await page.getByRole("button", { name: "View all stages" }).click();
      await stages.getByRole("button", { name: /assessment/i }).click();
      await page
        .getByRole("dialog")
        .getByRole("button", { name: "Save date", exact: true })
        .waitFor();
      assert.equal(await page.getByRole("dialog").getByLabel("Assessment date").inputValue(), date);
    }
    console.log(`Installation workflow ${write ? "completion persisted" : "preview verified"}.`);

    await open("/customers");
    await page
      .getByRole("button", {
        name: "Portal access for " + required("CRM_QA_CUSTOMER_NAME"),
        exact: true,
      })
      .click();
    const portal = page.getByRole("dialog", { name: "Customer portal access" });
    await portal.waitFor();
    if (portalEmail) {
      await portal.getByLabel("Email address").fill(portalEmail);
      await portal.getByRole("button", { name: "Save portal access" }).click();
      await portal.getByText(portalEmail, { exact: true }).waitFor();
      await portal.getByRole("button", { name: "Revoke access", exact: true }).click();
      await portal.getByRole("button", { name: "Revoke access", exact: true }).click();
      await portal.getByLabel("Email address").waitFor();
    } else {
      await portal
        .getByLabel("Email address")
        .or(portal.getByRole("list", { name: "Portal accounts" }))
        .waitFor();
    }
    console.log(`Customer portal access ${write ? "linked and revoked" : "dialog verified"}.`);
  }
} finally {
  await browser.close();
}
