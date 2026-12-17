import { gunzipSync, gzipSync } from "node:zlib";
import { setTimeout as sleep } from "node:timers/promises";
import { createClient } from "@supabase/supabase-js";
import { normalizeParcelResponse } from "../src/lib/parcels.ts";
import { townMapOverviewPath, townMapParcel } from "../src/lib/town-map-overview.ts";
import { TOWN_PARCEL_BUCKET, townParcelChunkPath } from "../src/lib/parcel-town-snapshot.ts";
import { townsForImport } from "./refresh-town-parcels.mjs";

const publish = process.argv.includes("--publish");
const ids = townsForImport(process.env.PARCEL_SNAPSHOT_TOWNS || "all");
const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const bucket = db.storage.from(TOWN_PARCEL_BUCKET);
async function read(request) {
  for (let attempt = 0; ; attempt++) {
    try {
      const { data, error } = await request();
      if (error) throw error;
      return data;
    } catch (error) {
      if (attempt >= 2) throw error;
      await sleep(500 * 2 ** attempt);
    }
  }
}
const snapshots = () =>
  db.from("town_parcel_snapshots").select("town_id,version,record_count,chunk_count");
const towns = new Map((await read(snapshots)).map((t) => [t.town_id, t]));
const download = async (path) =>
  Buffer.from(await (await read(() => bucket.download(path))).arrayBuffer());
async function repair(id) {
  const town = towns.get(id);
  if (!town) throw Error("No snapshot");
  const { version, record_count, chunk_count } = town;
  const path = townMapOverviewPath(id, version);
  const filename = path.split("/").pop();
  const exists = await read(() => bucket.list("overview/v1/" + id, { search: filename }));
  if (exists.some((file) => file.name === filename)) return "existing";
  const points = [];
  for (let i = 0; i < chunk_count; i += 3) {
    const pages = await Promise.all(
      Array.from({ length: Math.min(3, chunk_count - i) }, async (_, j) => {
        const bytes = await download(townParcelChunkPath(id, version, i + j));
        const { collection } = normalizeParcelResponse(
          JSON.parse(gunzipSync(bytes).toString("utf8")),
        );
        return collection.features.map((feature) => {
          const point = townMapParcel(feature);
          if (!point || feature.properties.townId !== id || !point.location.every(Number.isFinite))
            throw Error("Invalid town or point");
          return point;
        });
      }),
    );
    points.push(...pages.flat());
  }
  if (points.length !== record_count || !points.length) throw Error("Count mismatch");
  const bytes = gzipSync(JSON.stringify(points));
  if (!publish) return "verified";
  const current = await read(() => snapshots().eq("town_id", id).single());
  if (
    current.version !== version ||
    current.record_count !== record_count ||
    current.chunk_count !== chunk_count
  )
    throw Error("Snapshot changed");
  const { error } = await bucket.upload(path, bytes, {
    upsert: false,
    contentType: "application/gzip",
    cacheControl: "86400",
  });
  if (error) throw error;
  if (!(await download(path)).equals(bytes)) throw Error("Readback mismatch");
  return "published";
}
const totals = { existing: 0, verified: 0, published: 0, failed: 0 };
async function worker() {
  while (ids.length) {
    const id = ids.shift();
    try {
      const status = await repair(id);
      totals[status]++;
      console.log(id, status);
    } catch (error) {
      totals.failed++;
      console.error(id, error.message);
    }
  }
}
await Promise.all([worker(), worker()]);
console.log(totals);
if (totals.failed) process.exitCode = 1;
