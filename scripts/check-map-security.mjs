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
import React, {useState} from "react";
import {createRoot} from "react-dom/client";
import "@/styles.css";
import ParcelMapCanvas from "@/components/app/parcel-map";
import {normalizeParcelResponse} from "@/lib/parcels";
import {makeParcelScope} from "@/lib/parcel-scope";

const square = (x, y, dx, dy) => ({
  type: "Polygon",
  coordinates: [[[x,y],[x+dx,y],[x+dx,y+dy],[x,y+dy],[x,y]]],
});
const town = {type:"Feature", geometry:square(-71.4,42.54,0.10,0.12), properties:{id:56,name:"Chelmsford"}};
const geometry = square(-71.3505,42.5995,0.001,0.001);
const roads = [{
  type: "Feature",
  geometry: {type:"LineString",coordinates:[[-71.351,42.6003],[-71.349,42.6003]]},
  properties: {name:"MAIN STREET",roadClass:4},
}];
const parcel = normalizeParcelResponse({type:"FeatureCollection",features:[{
  type:"Feature", geometry, properties:{
    OBJECTID:1, TOWN_ID:56, LOC_ID:"QA_1", PROP_ID:"QA_1", USE_CODE:"101",
    YEAR_BUILT:1972, UNITS:1, RES_AREA:1470, OWNER1:"Recorded Owner",
    SITE_ADDR:'<img src="missing.png" onerror="window.parcelInjected=true">', CITY:"Chelmsford",
  },
}]}).collection;
const scope = makeParcelScope("address", "Fixture address", parcel);

function App() {
  const [selected,setSelected] = useState(null);
  const [locked,setLocked] = useState(false);
  const [filterBounds,setFilterBounds] = useState(null);
  const [mounted,setMounted] = useState(true);
  const [hover,setHover] = useState(null);
  const [townId,setTownId] = useState(null);
  const reset = (id) => { setTownId(id); setLocked(false); setSelected(null); setFilterBounds(null); };
  return <div className="workspace-light">
    <div className="flex flex-wrap gap-2 p-3">
      <button aria-pressed={townId === 56} onClick={() => reset(56)}>Focus Chelmsford</button>
      <button onClick={() => setFilterBounds([-71.351,42.599,-71.349,42.601])}>Fit parcel</button>
      <button onClick={() => setLocked(true)}>Lock address</button>
      <button onClick={() => setMounted(x=>!x)}>Toggle map</button>
      <output aria-label="Selection">{selected ? "Selected parcel" : "No selection"}</output>
    </div>
    <div style={{height:"65dvh",minHeight:280}}>
      {mounted && <ParcelMapCanvas
        collection={parcel}
        municipalities={[town]}
        townId={townId}
        roads={roads}
        estimateStatus={{[parcel.features[0].properties.footprint]:"updated"}}
        parcelColors={{[parcel.features[0].properties.footprint]:"#b64a17"}}
        parcelFuels={{[parcel.features[0].properties.footprint]:"oil"}}
        onHoverParcel={setHover}
        crmPreview={hover ? {...hover,heatingType:"Hot water",records:[
          {id:"1",unit:"2",placement:"Pre-Lead",status:"Follow-Up Required",assignee:"Team Member"},
        ]} : undefined}
        selected={selected}
        focus={null}
        scope={locked ? scope : null}
        focusRequest={0}
        filterBounds={filterBounds}
        onBrowse={reset}
        onViewport={(bounds,zoom,filterFit)=>window.mapView={bounds,zoom,filterFit}}
        onPoint={(lng,lat)=>{
          window.parcelClicks=(window.parcelClicks||0)+1;
          window.lastParcelPoint=[lng,lat];
          setSelected(parcel.features[0]);
        }}
      />}
    </div>
  </div>;
}
createRoot(document.getElementById("root")).render(<App/>);
`,
);

await build({
  configFile: false,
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
    await page.addInitScript(() => {
      const fill = CanvasRenderingContext2D.prototype.fillText;
      window.mapLabels = new Set();
      CanvasRenderingContext2D.prototype.fillText = function (text, ...args) {
        window.mapLabels.add(text);
        return fill.call(this, text, ...args);
      };
    });
    page.on("pageerror", (error) => errors.push(error.message));
    await page.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (url.hostname === "parcel-check.test") return route.fulfill({ path: out + url.pathname });
      external.push(url.href);
      return route.abort();
    });
    await page.goto("https://parcel-check.test/index.html");
    await page.waitForFunction(() => window.mapView?.zoom < 12);
    await page.waitForFunction(() => window.mapLabels.has("Massachusetts"));
    const map = page.locator("canvas");
    const town = page.getByRole("button", { name: "Focus Chelmsford" });
    const center = async () => {
      const box = await map.boundingBox();
      return { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) };
    };
    await town.click();
    await page.waitForFunction(() => window.mapView?.zoom >= 10);
    const townPixel = await page
      .locator("canvas")
      .evaluate((element) => [
        ...element.getContext("2d").getImageData(element.width / 2, element.height / 2, 1, 1).data,
      ]);
    assert.equal(townPixel[3], 255, "The town geometry should fill the map center");
    assert.ok(await page.evaluate(() => window.mapView.zoom < 15));
    const townParcel = await center();
    if (mobile) await page.touchscreen.tap(townParcel.x, townParcel.y);
    else await page.mouse.click(townParcel.x, townParcel.y);
    await page.getByText("Selected parcel", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Show all of Massachusetts" }).click();
    await page.getByText("No selection", { exact: true }).waitFor();
    await page.evaluate(() => {
      window.parcelClicks = 0;
    });
    await town.click();
    const oldZoom = await page.evaluate(() => window.mapView.zoom);
    await page.getByRole("button", { name: "Zoom in", exact: true }).click();
    await page.waitForFunction((zoom) => window.mapView.zoom > zoom, oldZoom);

    if (mobile) {
      const cdp = await page.context().newCDPSession(page);
      const c = await center();
      const initial = await page.evaluate(() => window.mapView.zoom);
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [
          { x: c.x - 22, y: c.y },
          { x: c.x + 22, y: c.y },
        ],
      });
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [
          { x: c.x - 55, y: c.y },
          { x: c.x + 55, y: c.y },
        ],
      });
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await page.waitForFunction((zoom) => window.mapView.zoom > zoom, initial);
      assert.equal(await page.evaluate(() => window.parcelClicks ?? 0), 0);
    } else {
      const previous = await page.evaluate(() => window.mapView.bounds[0]);
      await map.press("ArrowRight");
      await page.waitForFunction((left) => window.mapView.bounds[0] > left, previous);
    }

    await page.getByRole("button", { name: "Fit parcel", exact: true }).click();
    await page.waitForFunction(() => window.mapView?.filterFit && window.mapView.zoom >= 15);
    await page.waitForFunction(() => window.mapLabels.has("Main Street"));
    const c = await center();
    await page.mouse.move(c.x, c.y);
    await map.locator("..").getByText("Oil · Hot water", { exact: true }).waitFor();
    await map
      .locator("..")
      .getByText(/Built 1972/)
      .waitFor();
    await map.locator("..").getByText("Recorded Owner", { exact: true }).waitFor();
    await map
      .locator("..")
      .getByText(/^Follow-Up Required/)
      .waitFor();
    await map.locator("..").getByText("Team Member", { exact: true }).waitFor();
    assert.equal(await page.locator('img[src="missing.png"]').count(), 0);
    assert.equal(await page.evaluate(() => Boolean(window.parcelInjected)), false);
    if (mobile) await page.touchscreen.tap(c.x, c.y);
    else await page.mouse.click(c.x, c.y);
    await page.getByText("Selected parcel", { exact: true }).waitFor();
    const [lng, lat] = await page.evaluate(() => window.lastParcelPoint);
    assert.ok(Math.abs(lng + 71.35) < 0.0001 && Math.abs(lat - 42.6) < 0.0001);

    await page.getByRole("button", { name: "Lock address" }).click();
    await page.waitForFunction(() => !window.mapView.filterFit);
    const lockedBox = await map.boundingBox();
    await page.mouse.click(lockedBox.x + 3, lockedBox.y + lockedBox.height - 3);
    assert.equal(
      await page.evaluate(() => window.parcelClicks),
      1,
      "Clicks outside a locked parcel must be ignored",
    );
    await page.getByRole("button", { name: "Show all of Massachusetts" }).click();
    await page.waitForFunction(() => window.mapView.zoom < 12);
    assert.equal(await town.getAttribute("aria-pressed"), "false");
    await page.getByText("No selection", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Toggle map" }).click();
    await map.waitFor({ state: "detached" });
    await page.getByRole("button", { name: "Toggle map" }).click();
    await map.waitFor();
    assert.deepEqual(errors, []);
    assert.deepEqual(external, []);
    console.log(`PASS Canvas map at ${width}px`);
    await page.close();
  }
} finally {
  await browser.close();
}
