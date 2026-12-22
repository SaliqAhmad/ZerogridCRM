// Offline WebGL check with synthetic properties only. No CRM routes or Mapbox network calls.
import { createServer } from "vite";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";
import { chromium } from "../tmp/mobile-qa/node_modules/playwright-core/index.mjs";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import assert from "node:assert/strict";

const scratch = resolve("tmp/mobile-marker-browser");
mkdirSync(scratch, { recursive: true });
const fixture = (p) => resolve(scratch, p);
writeFileSync(
  fixture("index.html"),
  '<meta name="viewport" content="width=device-width,initial-scale=1"><div id="app"></div><script type="module" src="./fixture.tsx"></script>',
);
writeFileSync(
  fixture("fixture.tsx"),
  [
    'import React, {useState} from "react";',
    'import {createRoot} from "react-dom/client";',
    'import "@/styles.css";',
    'import PropertyMap from "@/components/app/property-explorer/mapbox-property-map";',
    'const empty={type:"FeatureCollection",features:[]};',
    "const x=-71.31,y=42.65;",
    'const marker=(footprint,longitude,latitude,count)=>({type:"Feature",geometry:{type:"Point",coordinates:[longitude,latitude]},properties:{footprint,fill:"#74a890",outline:"#234638",count}});',
    'const dense={...empty,features:Array.from({length:121},(_,i)=>marker("cell-"+i,x+(i%11-5)*0.0025,y+(Math.floor(i/11)-5)*0.0025,120+i))};',
    "const degreePerPixel=360/(512*2**17);",
    'const homes={...empty,features:[marker("west",x-4*degreePerPixel,y,1),marker("east",x+4*degreePerPixel,y,1),marker("solo",x+70*degreePerPixel,y,1)].map(m=>({...m,properties:{...m.properties,status:"not_contacted"}}))};',
    'const parcels={...empty, features:homes.features.map((f,i)=>({type:"Feature",geometry:{type:"Polygon",coordinates:[[[-2,-3],[2,-3],[2,3],[-2,3],[-2,-3]].map(([a,b])=>[f.geometry.coordinates[0]+a*degreePerPixel,f.geometry.coordinates[1]+b*degreePerPixel*0.74])]},properties:{footprint:f.properties.footprint,address:["18 CEDAR STREET","20 CEDAR STREET, UNIT B","36 Birch Avenue"][i],town:"Westford",category:"residential"}}))};',
    "window.hits=[];",
    'function App(){const [close,setClose]=useState(false);const [focus,setFocus]=useState(null);const [panel,setPanel]=useState(false);window.showHomes=()=>{setClose(true);setPanel(false);setFocus(null);window.qaMap.jumpTo({center:[x,y],zoom:17});};return <div style={{position:"fixed",inset:0}}><PropertyMap territory={null} fieldRoute={null} drawTerritory={undefined} fieldActive={false} position={null} token="pk.fixture" basemap="satellite" collection={close?parcels:empty} matchingParcels={empty} overviewMarkers={close?empty:dense} outreachMarkers={close?homes:empty} outreachColors={{}} stageColor={undefined} estimateStatus={{}} parcelColors={undefined} selectedFootprint={undefined} activeMatch={undefined} streetOutline={undefined} viewBounds={null} detailBounds={null} filterBounds={null} wholeTown={false} showParcelZoom={false} mobileMarkerPreview mobileHouseholdFocus={focus} panelOpen={panel} preservePanelCamera={panel} focusRequest={0} onViewport={()=>{}} onPoint={(lng,lat,id)=>{window.hits.push(id);if(id&&matchMedia("(max-width: 639px)").matches){setFocus({footprint:id,position:[lng,lat]});setPanel(true);}}} onHoverParcel={()=>{}} crmPreview={undefined} hoverPointProperty={undefined} hoverPointPending={false} onUnavailable={()=>window.unavailable=true}/>{panel&&<div aria-label="Household fixture sheet" style={{position:"absolute",bottom:0,background:"white",height:"76%",width:"100%",zIndex:20}}><button onClick={()=>setPanel(false)}>Close details</button></div>}</div>;}',
    'createRoot(document.querySelector("#app")).render(<App/>);',
  ].join("\n"),
);

const offlineMap = {
  name: "offline-marker-gl",
  enforce: "pre",
  resolveId(id) {
    if (id === "mapbox-gl") return "\0offline-marker-gl";
  },
  load(id) {
    if (id !== "\0offline-marker-gl") return;
    return [
      'import sdk from "mapbox-gl/dist/mapbox-gl.js";',
      'const style={version:8,glyphs:location.origin+"/fonts/{fontstack}/{range}.pbf",sources:{base:{type:"vector",url:location.origin+"/blank/mapbox.mapbox-streets-v8"}},layers:[{id:"land",type:"background",paint:{"background-color":"#35483c"}}]};',
      'export default {...sdk,Map:class extends sdk.Map{constructor(options){super({...options,style,center:[-71.31,42.65],zoom:12,localFontFamily:"Arial"});window.qaMap=this;}}};',
    ].join("\n");
  },
};
const server = await createServer({
  configFile: false,
  root: process.cwd(),
  plugins: [offlineMap, react(), tailwind()],
  resolve: { alias: { "@": resolve("src") } },
  cacheDir: fixture(".vite"),
  optimizeDeps: {
    include: ["react", "react-dom/client", "@radix-ui/react-dialog", "mapbox-gl/dist/mapbox-gl.js"],
  },
  server: { host: "127.0.0.1", port: 5197, strictPort: true, hmr: false },
});
await server.listen();
let browser;
try {
  browser = await chromium.launch({
    executablePath:
      process.env.CRM_QA_BROWSER || "C:/Program Files/Google/Chrome/Application/chrome.exe",
    headless: true,
    args: ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  });
  const page = await browser.newPage({ viewport: { width: 390, height: 640 } });
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.hostname !== "127.0.0.1") return route.abort();
    if (url.pathname.startsWith("/blank/")) {
      if (url.pathname.endsWith(".pbf")) {
        // An empty but valid MVT layer named "building".
        const layer = Buffer.from([0x0a, 8, ...Buffer.from("building"), 0x28, 0x80, 0x20, 0x78, 2]);
        return route.fulfill({
          contentType: "application/x-protobuf",
          body: Buffer.from([0x1a, layer.length, ...layer]),
        });
      }
      return route.fulfill({
        json: {
          tilejson: "3.0.0",
          tiles: [`${url.origin}/blank/{z}/{x}/{y}.pbf`],
          vector_layers: [{ id: "building", fields: {} }],
        },
      });
    }
    return route.continue();
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(15000);
  await page.goto("http://127.0.0.1:5197/tmp/mobile-marker-browser/index.html", {
    timeout: 60000,
  });
  const settled = () =>
    page.waitForFunction(
      () =>
        !window.unavailable &&
        window.qaMap?.getLayer("property-town-overview-dots") &&
        window.qaMap.loaded() &&
        window.qaMap.queryRenderedFeatures({
          layers: ["property-town-overview-dots", "property-mobile-overview-dots"],
        }).length > 0,
      undefined,
      { timeout: 10000 },
    );
  await settled();
  const measure = () =>
    page.evaluate(() => {
      const m = window.qaMap;
      const c = m.project([-71.31, 42.65]);
      const box = [
        [c.x - 110, c.y - 110],
        [c.x + 110, c.y + 110],
      ];
      const dots = m.queryRenderedFeatures(box, {
        layers: ["property-town-overview-dots", "property-mobile-overview-dots"],
      });
      const labels = m.queryRenderedFeatures(box, {
        layers: ["property-town-overview-count", "property-mobile-overview-count"],
      });
      return {
        dots: dots.length,
        labels: labels.length,
        radius: m.getPaintProperty("property-town-overview-dots", "circle-radius"),
      };
    });
  const mobile = await measure();
  assert(mobile.dots > 0 && mobile.labels >= mobile.dots * 0.8, JSON.stringify(mobile));
  await page.screenshot({ path: fixture("mobile-overview.png") });
  await page.setViewportSize({ width: 1100, height: 640 });
  await page.waitForFunction(
    () =>
      window.qaMap?.getLayoutProperty("property-mobile-overview-count", "visibility") === "none",
  );
  await settled();
  const desktop = await measure();
  assert(desktop.dots > mobile.dots * 2, JSON.stringify({ mobile, desktop }));
  await page.setViewportSize({ width: 390, height: 640 });
  await page.waitForFunction(
    () =>
      window.qaMap?.getLayoutProperty("property-mobile-overview-count", "visibility") ===
        "visible" && window.qaMap.loaded(),
  );
  const cluster = await page.evaluate(() => {
    const m = window.qaMap;
    const feature = m
      .queryRenderedFeatures({ layers: ["property-mobile-overview-dots"] })
      .find((f) => f.properties.footprint.startsWith("mobile-cluster:"));
    const { x, y } = m.project(feature.geometry.coordinates);
    return [x, y];
  });
  await page.mouse.click(...cluster);
  await page.waitForFunction(() => window.qaMap.getZoom() > 13.2 && !window.qaMap.isMoving());
  assert.deepEqual(await page.evaluate(() => window.hits), []);
  await page.evaluate(() => window.showHomes());
  const group = page.getByRole("button", { name: "Spread 2 nearby household pins" });
  await group.waitFor();
  const badge = await group.boundingBox();
  assert(badge && badge.width >= 44 && badge.height >= 44, JSON.stringify(badge));
  await page.waitForFunction(() => {
    const m = window.qaMap;
    if (m.getZoom() !== 17 || m.isMoving() || !m.loaded()) return false;
    const footprints = m
      .queryRenderedFeatures({ layers: ["property-outreach-dots"] })
      .map((feature) => feature.properties.footprint);
    return (
      footprints.includes("solo") && !footprints.includes("west") && !footprints.includes("east")
    );
  });
  await page.screenshot({ path: fixture("mobile-closeup.png") });
  await group.focus();
  await page.keyboard.press("Enter");
  const spread = page.getByRole("group", { name: "Nearby household pins" });
  await spread.waitFor();
  assert.equal(await page.getByRole("dialog").count(), 0);
  const westPin = spread.getByRole("button", { name: /Open 18 Cedar Street/ });
  const eastPin = spread.getByRole("button", { name: /Open 20 Cedar Street, Unit B/ });
  await westPin.waitFor();
  await eastPin.getByText("Unit B", { exact: true }).waitFor();
  const leaders = await spread
    .locator("path[data-pin-leader]")
    .evaluateAll((paths) => paths.map((path) => path.getAttribute("d")));
  assert.equal(leaders.length, 2);
  assert(leaders.every((path) => / C/.test(path)));
  const westBox = await westPin.boundingBox();
  const eastBox = await eastPin.boundingBox();
  assert(
    westBox &&
      eastBox &&
      westBox.height >= 44 &&
      eastBox.height >= 44 &&
      eastBox.x - westBox.x >= westBox.width,
  );
  await page.screenshot({ path: fixture("mobile-pin-spread.png") });
  await page.keyboard.press("Escape");
  await spread.waitFor({ state: "hidden" });
  await page.waitForFunction(
    () => document.activeElement?.getAttribute("aria-label") === "Spread 2 nearby household pins",
  );
  assert.deepEqual(await page.evaluate(() => window.hits), []);
  await group.click();
  await eastPin.click();
  await spread.waitFor({ state: "hidden" });
  assert.deepEqual(await page.evaluate(() => window.hits), ["east"]);
  const selectedHome = page.locator("[data-mobile-selected-home]");
  const waitForOutline = () =>
    page.waitForFunction(() => {
      const m = window.qaMap;
      if (!m?.getLayer("property-mobile-focus-outline") || m.isMoving() || m.getZoom() < 18.5)
        return false;
      const ids = new Set(
        m
          .queryRenderedFeatures({ layers: ["property-mobile-focus-outline"] })
          .map((f) => f.properties?.footprint),
      );
      return ids.size === 1 && ids.has("east");
    });
  await waitForOutline();
  assert.equal(await selectedHome.count(), 0);
  const sheet = await page.getByLabel("Household fixture sheet").boundingBox();
  const pinY = await page.evaluate(
    () => window.qaMap.project([-71.31 + (4 * 360) / 512 / 2 ** 17, 42.65]).y,
  );
  assert(sheet && pinY < sheet.y);
  await page.getByRole("button", { name: "Close details" }).click();
  await page.waitForFunction(() => {
    const m = window.qaMap;
    if (m.isMoving() || m.getZoom() < 18.5) return false;
    const c = m.getCenter();
    return (
      Math.abs(c.lng - (-71.31 + (4 * 360) / 512 / 2 ** 17)) < 0.000002 &&
      Math.abs(c.lat - 42.65) < 0.000002
    );
  });
  await waitForOutline();
  assert.equal(await selectedHome.count(), 0);
  await page.screenshot({ path: fixture("mobile-selected-home.png") });
  await page.evaluate(() => window.showHomes());
  await page.waitForFunction(
    () => window.qaMap.getZoom() === 17 && !window.qaMap.isMoving() && window.qaMap.loaded(),
  );
  const solo = await page.evaluate(() => {
    const { x, y } = window.qaMap.project([-71.31 + (70 * 360) / 512 / 2 ** 17, 42.65]);
    return [x, y];
  });
  await page.mouse.click(...solo);
  assert.deepEqual(await page.evaluate(() => window.hits), ["east", "solo"]);
  await page.getByRole("button", { name: "Close details" }).click();
  await page.evaluate(() => {
    window.showHomes();
    window.qaMap.jumpTo({ zoom: 20 });
  });
  await group.waitFor({ state: "hidden" });
  await page.waitForFunction(() => {
    const m = window.qaMap;
    const ids = new Set(
      m
        .queryRenderedFeatures({ layers: ["property-outreach-dots"] })
        .map((f) => f.properties.footprint),
    );
    return ids.has("east") && ids.has("west");
  });
  await page.setViewportSize({ width: 1100, height: 640 });
  await page.evaluate(() => window.qaMap.jumpTo({ zoom: 17 }));
  await page.waitForFunction(() => {
    const m = window.qaMap;
    const ids = new Set(
      m
        .queryRenderedFeatures({ layers: ["property-outreach-dots"] })
        .map((f) => f.properties.footprint),
    );
    return ids.size === 3;
  });
  assert.equal(await group.count(), 0);
  assert.equal(await selectedHome.count(), 0);
  assert.equal(
    await page.evaluate(
      () =>
        window.qaMap.queryRenderedFeatures({ layers: ["property-mobile-focus-outline"] }).length,
    ),
    0,
  );
  const desktopCenter = await page.evaluate(() => {
    const { x, y } = window.qaMap.project([-71.31, 42.65]);
    return [x, y];
  });
  await page.mouse.click(...desktopCenter);
  await page.waitForFunction(() => window.hits.length === 3);
  assert.equal(await spread.count(), 0);
  await page.setViewportSize({ width: 320, height: 640 });
  await page.evaluate(() => window.qaMap.jumpTo({ center: [-71.31, 42.65], zoom: 17 }));
  await group.click();
  for (const pin of [westPin, eastPin]) {
    const r = await pin.boundingBox();
    assert(r && r.x >= 0 && r.x + r.width <= 320 && r.height >= 44, JSON.stringify(r));
  }
  assert.deepEqual(errors, []);
  console.log(
    "PASS actual WebGL marker layers: overview zoom, in-map pin separation, split-on-zoom and desktop parity",
    { mobile: mobile.dots, desktop: desktop.dots },
  );
} finally {
  await browser?.close();
  await server.close();
}
