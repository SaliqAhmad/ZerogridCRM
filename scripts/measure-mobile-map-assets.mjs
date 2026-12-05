import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { createServer } from "node:http";
import { gzipSync } from "node:zlib";
import { chromium, devices } from "../tmp/mobile-qa/node_modules/playwright-core/index.mjs";

const dir = new URL("../.vercel/output/static/assets/", import.meta.url);
const files = readdirSync(dir);
const assets = new Map();
function asset(prefix, extension) {
  const name = files.find((file) => file.startsWith(prefix + "-") && file.endsWith(extension));
  assert(name, `Build the CRM before profiling ${prefix}.`);
  const body = readFileSync(new URL(name, dir));
  assets.set("/" + name, { rawBytes: body.length, gzip: gzipSync(body), extension });
  return "/" + name;
}

const providers = {
  Mapbox: [asset("mapbox-property-map", ".js"), asset("mapbox-property-map", ".css")],
  OpenFreeMap: [
    asset("property-street-map", ".js"),
    asset("property-street-map", ".css"),
    asset("maplibre-gl-worker", ".js"),
  ],
};
const server = createServer((req, res) => {
  if (req.url === "/")
    return res
      .writeHead(200, { "Content-Type": "text/html" })
      .end("<!doctype html><title>Map asset benchmark</title>");
  const entry = assets.get(req.url);
  if (!entry) return res.writeHead(404).end();
  res
    .writeHead(200, {
      "Content-Type": entry.extension === ".js" ? "text/javascript" : "text/css",
      "Content-Encoding": "gzip",
      "Content-Length": entry.gzip.length,
      "Cache-Control": "no-store",
    })
    .end(entry.gzip);
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
let browser;
try {
  browser = await chromium.launch({
    channel: process.env.CRM_QA_BROWSER ? undefined : "chrome",
    executablePath: process.env.CRM_QA_BROWSER,
  });
  const { defaultBrowserType: _deviceBrowser, ...mobile } = devices["Pixel 7"];
  for (const [provider, paths] of Object.entries(providers)) {
    const times = [];
    for (let i = 0; i < 3; i++) {
      const context = await browser.newContext(mobile);
      try {
        const page = await context.newPage();
        await page.goto("http://127.0.0.1:" + server.address().port);
        const cdp = await context.newCDPSession(page);
        await cdp.send("Network.enable");
        await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
        await cdp.send("Network.emulateNetworkConditions", {
          offline: false,
          latency: 150,
          downloadThroughput: 200_000,
          uploadThroughput: 93_750,
        });
        times.push(
          await page.evaluate(async (urls) => {
            const start = performance.now();
            await Promise.all(
              urls.map(async (url) => {
                const response = await fetch(url);
                if (!response.ok) throw new Error("Could not fetch map asset");
                await response.arrayBuffer();
              }),
            );
            return Math.round(performance.now() - start);
          }, paths),
        );
      } finally {
        await context.close();
      }
    }
    const selected = paths.map((path) => assets.get(path));
    console.log(
      JSON.stringify({
        provider,
        rawBytes: selected.reduce((total, entry) => total + entry.rawBytes, 0),
        gzipBytes: selected.reduce((total, entry) => total + entry.gzip.length, 0),
        transferMs: times,
        medianMs: [...times].sort((a, b) => a - b)[1],
      }),
    );
  }
} finally {
  await browser?.close();
  server.close();
}
