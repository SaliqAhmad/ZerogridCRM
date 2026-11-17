// Real MapLibre/WebGL regression checks using local parcel and tile fixtures.
import { createServer, build, preview } from "vite";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";
import { chromium } from "../tmp/mobile-qa/node_modules/playwright-core/index.mjs";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import assert from "node:assert/strict";
const root = resolve("tmp/map-security-qa");
mkdirSync(root, { recursive: true });
writeFileSync(
  resolve(root, "index.html"),
  '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/fixture.tsx"></script></body></html>',
);
writeFileSync(
  resolve(root, "fixture.tsx"),
  `
import React,{useState} from 'react';import {createRoot} from 'react-dom/client';import {AttributionControl} from 'maplibre-gl';
import '@/styles.css';import ParcelMapCanvas from '@/components/app/parcel-map';import {normalizeParcelResponse} from '@/lib/parcels';import {makeParcelScope} from '@/lib/parcel-scope';
function feature(id,x){return {type:'Feature',geometry:{type:'Polygon',coordinates:[[[x,42.5995],[x+.001,42.5995],[x+.001,42.6005],[x,42.6005],[x,42.5995]]]},properties:{OBJECTID:id,TOWN_ID:56,LOC_ID:'QA_'+id,PROP_ID:'QA_'+id,USE_CODE:'101',SITE_ADDR:id+' QA STREET'}};}
const parcel=normalizeParcelResponse({type:'FeatureCollection',features:[feature(1,-71.3505)]}).collection;
const expanded=normalizeParcelResponse({type:'FeatureCollection',features:[feature(1,-71.3505),feature(2,-71.3485)]}).collection;
window.__qaSanitize=()=>{window.__qaXss=false;const control=new AttributionControl({compact:false,customAttribution:'<img id="qa-image" src="/invalid-qa-image.png" onerror="window.__qaXss=true" onload="window.__qaXss=true"><a id="qa-link" href="javascript:window.__qaXss=true" onclick="window.__qaXss=true">Link</a>'});window.__qaMap.addControl(control);const elements=window.__qaMap.getContainer().querySelectorAll('#qa-image,#qa-link');if(elements.length!==2)throw new Error('Sanitizer fixture did not render');const unsafe=[...elements].flatMap(el=>[...el.attributes].filter(a=>a.name.toLowerCase().startsWith('on')||/javascript:/i.test(a.value)).map(a=>a.name));window.__qaMap.removeControl(control);return unsafe;};
function App(){const [selected,setSelected]=useState(null),[scope,setScope]=useState(null),[all,setAll]=useState(true),[many,setMany]=useState(false),[mounted,setMounted]=useState(true),[hovered,setHovered]=useState(null),[filterBounds,setFilterBounds]=useState(null);return <div className="workspace-light"><div className="flex flex-wrap gap-2 p-4"><button onClick={()=>setScope(makeParcelScope('address','QA address',parcel))}>Lock address</button><button onClick={()=>setScope(null)}>Clear scope</button><button onClick={()=>setAll(x=>!x)}>Toggle boundaries</button><button onClick={()=>setMany(true)}>Load parcels</button><button onClick={()=>setFilterBounds([-71.3485,42.5995,-71.3475,42.6005])}>Fit filtered parcel</button><button onClick={()=>setFilterBounds([-73.3,42.1,-70.2,42.6])}>Fit workspace assignments</button><button onClick={()=>setMounted(x=>!x)}>Toggle map</button><output aria-label="Selection">{selected?'Selected parcel':'No selection'}</output></div><div style={{height:'65dvh',minHeight:280}}>{mounted&&<ParcelMapCanvas collection={many?expanded:parcel} estimateStatus={{[parcel.features[0].properties.footprint]:'updated',[expanded.features[1].properties.footprint]:'estimated'}} parcelFuels={many?{[parcel.features[0].properties.footprint]:'gas',[expanded.features[1].properties.footprint]:'oil'}:undefined} parcelColors={many?{[parcel.features[0].properties.footprint]:'#1763aa',[expanded.features[1].properties.footprint]:'#b64a17'}:undefined} onHoverParcel={setHovered} crmPreview={hovered?{...hovered,lines:[hovered.key===parcel.features[0].properties.key?'Assigned to Riley · In Pre-Leads':'Assigned to Casey · In Leads']}:undefined} selected={selected} focus={null} scope={scope} focusRequest={0} filterBounds={filterBounds} assignmentOverview={Boolean(filterBounds&&filterBounds[0]<-72)} showAllBoundaries={all} onViewport={(bounds,zoom,filterFit)=>window.__qaViewport={bounds,zoom,filterFit}} onPoint={(lng,lat)=>{window.__qaClicks=(window.__qaClicks||0)+1;setSelected(parcel.features[0])}}/>}</div></div>}
createRoot(document.getElementById('root')).render(<App/>);
`,
);
const expose = {
  name: "qa-map-observer",
  enforce: "pre",
  transform(code, id) {
    if (id.replaceAll("\\", "/").endsWith("/src/components/app/parcel-map.tsx")) {
      assert(code.includes("map.current = instance;"));
      return code.replace(
        "map.current = instance;",
        'map.current = instance; window.__qaMap = instance; window.__qaMapErrors = []; instance.on("error", (e) => window.__qaMapErrors.push(e.error?.message)); instance.on("remove", () => window.__qaRemoved = true);',
      );
    }
  },
};
const config = {
  configFile: false,
  root,
  publicDir: resolve("public"),
  plugins: [expose, react(), tailwind()],
  resolve: { alias: { "@": resolve("src") } },
  server: { host: "127.0.0.1", port: 5188, strictPort: true, fs: { allow: [resolve(".")] } },
  cacheDir: resolve("node_modules/.vite/map-security-qa"),
  optimizeDeps: { include: ["maplibre-gl"] },
};
const production = process.env.CRM_QA_PRODUCTION === "1";
if (production)
  await build({ ...config, build: { outDir: resolve(root, "dist"), emptyOutDir: true } });
const server = production
  ? await preview({ ...config, preview: { host: "127.0.0.1", port: 5188, strictPort: true } })
  : await createServer(config);
let browser;
try {
  if (!production) await server.listen();
  browser = await chromium.launch({
    executablePath:
      process.env.CRM_QA_BROWSER || "C:/Program Files/Google/Chrome/Application/chrome.exe",
    headless: true,
    args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  });
  const page = await browser.newPage({ viewport: { width: 1200, height: 850 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const tile = Buffer.from(
    await page.evaluate(() => {
      const canvas = document.createElement("canvas");
      canvas.width = 256;
      canvas.height = 256;
      const context = canvas.getContext("2d");
      context.fillStyle = "#f4f3ec";
      context.fillRect(0, 0, 256, 256);
      return canvas.toDataURL("image/png").split(",")[1];
    }),
    "base64",
  );
  await page.route("**/*", (route) => {
    const url = route.request().url();
    if (url.includes("/MapServer/tile/"))
      return route.fulfill({ status: 200, contentType: "image/png", body: tile });
    if (new URL(url).hostname === "127.0.0.1") return route.continue();
    return route.abort();
  });
  await page.goto("http://127.0.0.1:5188/");
  await page.waitForFunction(() => window.__qaMap?.loaded() && window.__qaViewport);
  await page.waitForFunction(
    async () => (await window.__qaMap.getSource("parcels").getData()).features.length === 1,
  );
  assert(
    await page.evaluate(() => window.__qaMap.getCanvas().getContext("webgl2") !== null),
    "WebGL2 must render successfully",
  );
  await page.waitForFunction(
    async () =>
      window.__qaMap.isSourceLoaded("parcels") &&
      (await window.__qaMap.getSource("parcels").getData()).features[0]?.properties
        .estimateState === "updated",
  );
  const click = await page.evaluate(() => {
    const p = window.__qaMap.project([-71.35, 42.6]);
    const r = window.__qaMap.getCanvas().getBoundingClientRect();
    return { x: r.x + p.x, y: r.y + p.y };
  });
  const previewPopup = page.locator(".parcel-map-preview");
  await page.mouse.move(click.x, click.y);
  await previewPopup.getByText("Purple dashed outline: Estimate recalculated").waitFor();
  await previewPopup.getByText("Map fill: residential property type").waitFor();
  await previewPopup.getByText("Assigned to Riley · In Pre-Leads").waitFor();
  assert.equal(await page.evaluate(() => window.__qaClicks ?? 0), 0);
  await page.keyboard.press("Escape");
  await previewPopup.waitFor({ state: "hidden" });
  await page.mouse.click(click.x, click.y);
  await page.getByLabel("Selection").filter({ hasText: "Selected parcel" }).waitFor();
  await page.waitForFunction(
    async () => (await window.__qaMap.getSource("selected").getData()).features.length === 1,
  );
  await page.mouse.move(click.x + 2, click.y);
  await previewPopup.getByText("Green highlight: Selected parcel").waitFor();
  const zoom = await page.evaluate(() => window.__qaMap.getZoom());
  await page.getByRole("button", { name: "Zoom in", exact: true }).click();
  await page.waitForFunction((z) => window.__qaMap.getZoom() > z, zoom);
  await page.getByRole("button", { name: "Toggle boundaries" }).click();
  await page.waitForFunction(
    () => window.__qaMap.getLayoutProperty("boundaries", "visibility") === "none",
  );
  await page.getByRole("button", { name: "Load parcels" }).click();
  await page.waitForFunction(
    async () => (await window.__qaMap.getSource("parcels").getData()).features.length === 2,
  );
  assert.deepEqual(
    await page.evaluate(async () =>
      (await window.__qaMap.getSource("parcels").getData()).features.map(
        (feature) => feature.properties.displayColor,
      ),
    ),
    ["#1763aa", "#b64a17"],
  );
  await page.waitForFunction(() => !window.__qaMap.isMoving());
  const second = await page.evaluate(() => {
    const p = window.__qaMap.project([-71.348, 42.6]);
    const r = window.__qaMap.getCanvas().getBoundingClientRect();
    return { x: r.x + p.x, y: r.y + p.y };
  });
  await page.waitForFunction(({ x, y }) => {
    const map = window.__qaMap;
    const rect = map.getCanvas().getBoundingClientRect();
    return map
      .queryRenderedFeatures([x - rect.x, y - rect.y], { layers: ["parcel-fill"] })
      .some((f) => f.properties.estimateState === "estimated");
  }, second);
  await page.mouse.move(second.x, second.y);
  await previewPopup.getByText("Blue dashed outline: Estimate saved").waitFor();
  await previewPopup.getByText("Map fill: Oil heating fuel").waitFor();
  await previewPopup.getByText("Assigned to Casey · In Leads").waitFor();
  assert.equal(await previewPopup.getByText("Assigned to Riley · In Pre-Leads").count(), 0);
  await page.getByRole("button", { name: "Lock address" }).hover();
  await previewPopup.waitFor({ state: "hidden" });
  await page.getByRole("button", { name: "Lock address" }).click();
  await page.waitForFunction(() => !window.__qaMap.dragRotate.isEnabled());
  assert.equal(
    await page.evaluate(
      async () => (await window.__qaMap.getSource("scope").getData()).features.length,
    ),
    1,
  );
  const clicks = await page.evaluate(() => window.__qaClicks);
  await page.evaluate(() =>
    window.__qaMap.fire("click", { lngLat: { lng: -72, lat: 42 }, originalEvent: {} }),
  );
  assert.equal(
    await page.evaluate(() => window.__qaClicks),
    clicks,
    "Out-of-scope parcel clicks must remain blocked",
  );
  await page.getByRole("button", { name: "Clear scope" }).click();
  await page.waitForFunction(() => window.__qaMap.dragRotate.isEnabled());
  await page.getByRole("button", { name: "Fit filtered parcel" }).click();
  await page.waitForFunction(() => {
    const map = window.__qaMap;
    return (
      !map.isMoving() && Math.abs(map.getCenter().lng + 71.348) < 0.00002 && map.getZoom() <= 18
    );
  });
  assert.equal(await page.evaluate(() => window.__qaViewport.filterFit), true);
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 850 });
    await page.waitForFunction(
      () =>
        Math.abs(window.__qaMap.getCanvas().getBoundingClientRect().width - window.innerWidth) < 2,
    );
  }
  await page.setViewportSize({ width: 320, height: 850 });
  await page.getByRole("button", { name: "Fit workspace assignments" }).click();
  await page.waitForFunction(() => {
    const map = window.__qaMap;
    const bounds = map.getBounds();
    return !map.isMoving() && bounds.getWest() < -73.3 && bounds.getEast() > -70.2;
  });
  await page.setViewportSize({ width: 1440, height: 850 });
  assert.deepEqual(
    await page.evaluate(() => window.__qaSanitize()),
    [],
    "Patched sanitizer must remove adjacent event handlers and javascript links",
  );
  assert.equal(await page.evaluate(() => window.__qaXss), false);
  await page.screenshot({ path: resolve(root, "map-desktop.png") });
  assert.deepEqual(
    await page.evaluate(() => window.__qaMapErrors),
    [],
    "Map must not report runtime/style/tile errors",
  );
  await page.getByRole("button", { name: "Toggle map" }).click();
  await page.waitForFunction(() => window.__qaRemoved === true);
  await page.getByRole("button", { name: "Toggle map" }).click();
  await page.waitForFunction(() => window.__qaMap?.loaded());
  assert.deepEqual(errors, []);
  console.log(
    "PASS: real MapLibre/WebGL2 load, parcel/estimate layers, click selection, zoom, source updates, scope guards, four responsive sizes, sanitizer regression and unmount/remount. External GIS tiles were replaced with local fixtures.",
  );
} finally {
  await browser?.close();
  if (production) await new Promise((done) => server.httpServer.close(done));
  else await server.close();
}
