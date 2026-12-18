import { build } from "vite";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";
import { chromium } from "../tmp/mobile-qa/node_modules/playwright-core/index.mjs";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import assert from "node:assert/strict";

const root = resolve("tmp/map-security-qa");
const out = resolve(root, "dist");
mkdirSync(root, { recursive: true });
writeFileSync(
  resolve(root, "index.html"),
  '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/fixture.tsx"></script></body></html>',
);
writeFileSync(
  resolve(root, "fixture.tsx"),
  `
import React from "react";
import {createRoot} from "react-dom/client";
import "@/styles.css";
import {SinglePropertyMap} from "@/components/app/single-property-map";
import {normalizeParcelResponse} from "@/lib/parcels";


const square = (x, y, dx, dy) => ({
  type: "Polygon",
  coordinates: [[[x,y],[x+dx,y],[x+dx,y+dy],[x,y+dy],[x,y]]],
});
const geometry = square(-71.3505,42.5995,0.001,0.001);
const parcel = normalizeParcelResponse({type:"FeatureCollection",features:[{
  type:"Feature", geometry, properties:{
    OBJECTID:1, TOWN_ID:56, LOC_ID:"QA_1", PROP_ID:"QA_1", USE_CODE:"101",
    YEAR_BUILT:1972, UNITS:1, RES_AREA:1470, OWNER1:"Recorded Owner",
    SITE_ADDR:'<img src="missing.png" onerror="window.parcelInjected=true">', CITY:"Chelmsford",
  },
}]}).collection;
function App() {
  return <div className="workspace-light"><SinglePropertyMap parcel={parcel.features[0]} /></div>;
}
createRoot(document.getElementById("root")).render(<App/>);
`,
);

await build({
  configFile: false,
  define: { "import.meta.env.VITE_MAPBOX_PUBLIC_TOKEN": JSON.stringify("pk.fixture") },
  root,
  plugins: [react(), tailwind()],
  resolve: { alias: { "@": resolve("src") } },
  build: { outDir: out, emptyOutDir: true },
});

const browser = await chromium.launch({
  executablePath:
    process.env.CRM_QA_BROWSER || "C:/Program Files/Google/Chrome/Application/chrome.exe",
  headless: true,
});

try {
  for (const width of [1440, 768, 390, 320]) {
    const mobile = width < 768;
    const page = await browser.newPage({ viewport: { width, height: 850 }, hasTouch: mobile });
    const errors = [];
    const external = [];
    let blocked = true;
    page.on("pageerror", (error) => errors.push(error.message));
    await page.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (url.hostname === "parcel-check.test") return route.fulfill({ path: out + url.pathname });
      external.push(url.href);
      if (url.hostname === "api.mapbox.com" && url.pathname.startsWith("/styles/"))
        return route.fulfill({
          status: blocked ? 403 : 200,
          headers: { "access-control-allow-origin": "*" },
          json: {
            version: 8,
            sources: {},
            layers: [{ id: "base", type: "background", paint: { "background-color": "#555555" } }],
          },
        });
      return route.abort();
    });
    await page.goto("https://parcel-check.test/index.html");
    const open = page.getByRole("button", { name: "View on map" });
    await open.waitFor();
    assert.equal(external.length, 0);
    assert.equal(await page.locator("canvas").count(), 0);
    if (mobile) await open.tap();
    else await open.click();
    const retry = page.getByRole("button", { name: "Retry map" });
    await retry.waitFor({ timeout: 20000 });
    blocked = false;
    await retry.click();
    const canvas = page.locator("canvas.mapboxgl-canvas");
    const center = page.getByRole("button", { name: "Center on property" });
    const verifyOutline = async () => {
      await center.click();
      for (let i = 0; i < 12; i++) {
        const png = await canvas.screenshot();
        const green = await page.evaluate(async (image) => {
          const img = new Image();
          img.src = "data:image/png;base64," + image;
          await img.decode();
          const c = document.createElement("canvas");
          c.width = img.width;
          c.height = img.height;
          const ctx = c.getContext("2d");
          ctx.drawImage(img, 0, 0);
          const pixels = ctx.getImageData(0, 0, c.width, c.height).data;
          let count = 0;
          for (let j = 0; j < pixels.length; j += 4)
            if (pixels[j + 1] > 200 && pixels[j + 1] > pixels[j + 2] + 60) count++;
          return count;
        }, png.toString("base64"));
        if (green > 100) return;
      }
      assert.fail("Selected parcel outline missing");
    };
    await verifyOutline();
    await page.getByRole("button", { name: "Streets", exact: true }).click();
    await verifyOutline();
    await page.getByRole("button", { name: "Satellite", exact: true }).click();
    await verifyOutline();
    await page.getByRole("button", { name: "Hide map" }).click();
    assert.equal(await page.locator("canvas").count(), 0);
    assert.equal(await page.evaluate(() => Boolean(window.parcelInjected)), false);
    assert.equal(await page.locator('img[src="missing.png"]').count(), 0);
    for (const request of external) {
      assert.match(new URL(request).hostname, /(^|\.)mapbox\.com$/);
      assert.doesNotMatch(decodeURIComponent(request), /Recorded Owner|parcelInjected|QA_1/);
    }
    assert.deepEqual(errors, []);
    await page.close();
    console.log(
      "PASS",
      width,
      "Mapbox denied, retry, selected parcel, both styles, cleanup and untrusted address",
    );
  }
} finally {
  await browser.close();
}
