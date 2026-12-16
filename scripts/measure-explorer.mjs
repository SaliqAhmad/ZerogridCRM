// Read-only. Run node --env-file=.env scripts/measure-explorer.mjs. Logs aggregate metrics only.
import assert from "node:assert/strict";
import { createServer } from "vite";
import { resolve } from "node:path";
import { gzipSync } from "node:zlib";
const vite = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false, watch: null },
  resolve: { alias: { "@": resolve("src") } },
  optimizeDeps: { noDiscovery: true },
});
const nativeFetch = globalThis.fetch;
try {
  const { queryParcelPilot } = await vite.ssrLoadModule("/src/lib/parcel-pilot.server.ts");
  const { INITIAL_PARCEL_BOUNDS, DEFAULT_TOWN_ID, initialParcelBounds } = await vite.ssrLoadModule(
    "/src/components/app/property-explorer/startup.ts",
  );
  const { PARCEL_PILOT_CENTERS, PARCEL_PILOT_TOWNS } = await vite.ssrLoadModule(
    "/src/lib/parcel-town-snapshot.ts",
  );
  const town = Number(
    process.argv.find((arg) => arg.startsWith("--town="))?.slice(7) ?? DEFAULT_TOWN_ID,
  );
  assert(Object.hasOwn(PARCEL_PILOT_TOWNS, town), "Use --town=35, --town=160 or --town=347");
  const center = PARCEL_PILOT_CENTERS[town];
  const bounds = center
    ? initialParcelBounds([...center, ...center]).map((n) => Number(n.toFixed(6)))
    : INITIAL_PARCEL_BOUNDS;
  const { packViewport, unpackViewport } = await vite.ssrLoadModule("/src/lib/parcel-viewport.ts");
  const { MAP_FILTER_LIMIT, mapFilterBatches } = await vite.ssrLoadModule(
    "/src/lib/parcel-crm-filter.ts",
  );
  const { createParcelCache } = await vite.ssrLoadModule(
    "/src/components/app/property-explorer/parcel-cache.ts",
  );
  const disk = new Map();
  const storage = {
    read: async (keys) => keys.map((key) => disk.get(key)),
    write: async (rows) => {
      for (const row of rows) disk.set(row.key, row);
    },
  };
  let reads = 0;
  globalThis.fetch = (...args) => {
    reads++;
    return nativeFetch(...args);
  };
  for (const full of process.argv.includes("--compare-display") ? [true, false] : [true]) {
    for (const cache of ["cold cells", "warm cells"]) {
      reads = 0;
      const start = performance.now();
      const result = await queryParcelPilot(
        town,
        { mode: "viewport", bounds, category: "residential" },
        full,
        undefined,
        full && !process.argv.includes("--cells-only") ? {} : undefined,
      );
      const elapsed = performance.now() - start;
      const viewportReads = reads;
      if (!result) throw new Error("No published pilot snapshot available.");
      const features = result.collection.features;
      const data = JSON.stringify(result);
      const keys = [
        ...new Set(features.flatMap((f) => (f.properties.key ? [f.properties.key] : []))),
      ];
      const started = performance.now();
      const packed = packViewport(result);
      const encoded = performance.now();
      const restored = unpackViewport(packed);
      const decoded = performance.now();
      assert.deepEqual(restored, result);
      if (full && cache === "warm cells" && !process.argv.includes("--cells-only")) {
        const scope = { orgId: "measurement", userId: "fixture", townId: town };
        const signal = new AbortController().signal;
        let client = createParcelCache(storage);
        for (const scenario of ["first", "repeat", "reload", "pan"]) {
          if (scenario === "reload") client = createParcelCache(storage);
          const area =
            scenario === "pan"
              ? [bounds[0] + 0.002, bounds[1], bounds[2] + 0.002, bounds[3]]
              : bounds;
          let requests = 0,
            bytes = 0,
            reused = 0;
          const startedAt = performance.now();
          const page = await client.load(
            scope,
            area,
            async ({ data }) => {
              requests++;
              reused = data.cached?.length ?? 0;
              const snapshot = await queryParcelPilot(
                town,
                { mode: "viewport", bounds: area, category: "residential" },
                true,
                undefined,
                data,
              );
              const body = packViewport(snapshot);
              bytes += Buffer.byteLength(body);
              return body;
            },
            signal,
          );
          const ms = Math.round(performance.now() - startedAt);
          // Force the original cell path, including on the first view and reload.
          const baseline = await queryParcelPilot(
            town,
            { mode: "viewport", bounds: area, category: "residential" },
            true,
          );
          const ids = (r) =>
            r.collection.features.map((f) => f.properties.objectId).sort((a, b) => a - b);
          assert.deepEqual(ids(page), ids(baseline));
          console.log({
            scenario,
            fullViewportBytes: Buffer.byteLength(packViewport(baseline)),
            ms,
            requests,
            bytes,
            reused,
            count: page.collection.features.length,
          });
        }
      }
      const bytes = (value) => ({ json: Buffer.byteLength(value), gzip: gzipSync(value).length });
      console.log({
        town,
        full,
        cache,
        ms: Math.round(elapsed),
        reads: viewportReads,
        assessments: features.length,
        keys: keys.length,
        footprints: new Set(features.map((f) => f.properties.footprint)).size,
        original: bytes(data),
        packed: bytes(packed),
        encodeMs: Math.round(encoded - started),
        decodeMs: Math.round(decoded - encoded),
        // Model an active filter over the entire returned area, including the pan buffer.
        filterRequestsBefore: Math.ceil(keys.length / 40),
        filterRequestsAfter: Math.ceil(keys.length / MAP_FILTER_LIMIT),
        postgrestGroups: mapFilterBatches(keys).length,
      });
    }
  }
} finally {
  globalThis.fetch = nativeFetch;
  await vite.close();
}
