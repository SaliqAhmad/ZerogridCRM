import { createClient } from "@supabase/supabase-js";
import { gzipSync, gunzipSync } from "node:zlib";
import { setTimeout as sleep } from "node:timers/promises";
import { TOWN_PARCEL_BUCKET } from "../src/lib/parcel-town-snapshot.ts";
import { townMapOverviewPath } from "../src/lib/town-map-overview.ts";
import { statewidePath, residentialGrid } from "../src/lib/statewide-overview.ts";

const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const bucket = db.storage.from(TOWN_PARCEL_BUCKET);
async function read(fn) {
  for (let attempt = 0; ; attempt++) {
    try {
      const { data, error } = await fn();
      if (error) throw error;
      return data;
    } catch (error) {
      if (attempt === 2) throw error;
      await sleep(500 * 2 ** attempt);
    }
  }
}
const revisions = () =>
  read(() => db.from("town_parcel_snapshots").select("town_id,version,record_count"));
const towns = await revisions();
const path = await statewidePath(towns);
const existing = await read(() =>
  bucket.list("overview/statewide/v1", { search: path.split("/").pop() }),
);
if (existing.length) {
  console.log("Statewide overview already exists");
  process.exit(0);
}
const download = async (name) =>
  Buffer.from(await (await read(() => bucket.download(name))).arrayBuffer());
const totals = new Map();
async function worker() {
  while (towns.length) {
    const { town_id: id, version, record_count } = towns.pop();
    const page = JSON.parse(
      gunzipSync(await download(townMapOverviewPath(id, version))).toString("utf8"),
    );
    if (page.length !== record_count) throw Error("Count mismatch in town " + id);
    for (const cell of residentialGrid(page)) {
      const key = cell[0] + "," + cell[1];
      const prior = totals.get(key);
      if (prior) prior[2] += cell[2];
      else totals.set(key, cell);
    }
  }
}
await Promise.all([worker(), worker(), worker()]);
const cells = Array.from(totals.values());
console.log(
  cells.length,
  "cells",
  cells.reduce((n, c) => n + c[2], 0),
  "residential footprints",
);
if (process.argv.includes("--publish")) {
  if ((await statewidePath(await revisions())) !== path) throw Error("Snapshot changed");
  const bytes = gzipSync(JSON.stringify(cells));
  const { error } = await bucket.upload(path, bytes, {
    upsert: false,
    contentType: "application/gzip",
    cacheControl: "86400",
  });
  if (error) throw error;
  if (!(await download(path)).equals(bytes)) throw Error("Readback mismatch");
  console.log("Verified statewide overview", bytes.length, "bytes");
}
