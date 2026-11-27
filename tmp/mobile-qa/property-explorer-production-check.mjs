import { chromium } from "./node_modules/playwright-core/index.mjs";
import { existsSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import assert from "node:assert/strict";

const target = "https://zerogrid-crm.vercel.app";
const browser = await chromium.launch({
  executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe",
  headless: false,
  args: ["--window-size=442,955"],
});
try {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2,
  });
  await page.goto(target + "/inbox", { waitUntil: "domcontentloaded", timeout: 30000 });
  console.log("Mobile CRM browser is open.");
  const section = page.getByRole("region", { name: "Massachusetts property explorer" });
  await section.waitFor({ timeout: 180000 });
  console.log("Authenticated Property Explorer is ready.");
  const search = section.getByRole("combobox", { name: "Town, address, or street" });
  const cards = section.getByRole("list", { name: "Properties" });
  const readPage = () => cards.getByRole("button");
  for (const [town, street] of [["Lowell", "Central St"], ["Boston", "Washington St"], ["Woburn", "Main St"]]) {
    const start = performance.now();
    await search.fill(street + ", " + town);
    await search.press("Enter");
    await section.getByRole("heading", { name: "Properties in " + town }).waitFor({ timeout: 30000 });
    await readPage().first().waitFor({ timeout: 30000 });
    assert.equal(await readPage().count(), 24);
    await section.getByRole("button", { name: "Next page" }).tap();
    await section.getByText("Page 2", { exact: true }).waitFor({ timeout: 20000 });
    await readPage().first().waitFor({ timeout: 30000 });
    assert.equal(await readPage().count(), 24);
    await readPage().first().tap();
    await section.locator("canvas[aria-label^='Massachusetts parcel map']").waitFor({ timeout: 30000 });
    await section.getByRole("button", { name: "Back to properties" }).tap();
    await section.getByText("Page 2", { exact: true }).waitFor({ timeout: 15000 });
    assert.equal(await readPage().count(), 24);
    console.log(JSON.stringify({ town, pass: true, width: 390, durationMs: Math.round(performance.now() - start) }));
  }
} finally {
  await browser.close();
}

