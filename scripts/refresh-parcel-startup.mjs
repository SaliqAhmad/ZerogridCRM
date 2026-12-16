import { decodeStartup } from "../src/lib/parcel-startup.ts";
// Derive immutable startup files from already published, private assessment cells.
import { createClient } from "@supabase/supabase-js";
import { gzipSync, gunzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { parcelBounds } from "../src/lib/parcels.ts";
import { overlaps } from "../src/lib/parcel-cells.ts";
import {
  STARTUP_FILE,
  startupCoverage,
  parcelPilotCells,
  parcelPilotPath,
  TOWN_PARCEL_BUCKET,
  PARCEL_PILOT_TOWNS,
} from "../src/lib/parcel-town-snapshot.ts";

const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});
const bucket = db.storage.from(TOWN_PARCEL_BUCKET);
async function download(path) {
  const { data, error } = await bucket.download(path);
  if (error || !data) throw Error("Failed to read a pilot file");
  return Buffer.from(await data.arrayBuffer());
}
for (const town of Object.keys(PARCEL_PILOT_TOWNS).map(Number)) {
  const manifest = JSON.parse(await download(parcelPilotPath(town)));
  const { data: base, error } = await db
    .from("town_parcel_snapshots")
    .select("version,source_revision,record_count")
    .eq("town_id", town)
    .single();
  assert(!error && base && base.record_count === manifest.recordCount);
  const version = createHash("sha256")
    .update(["pilot-v1", base.version, base.source_revision].join(":"))
    .digest("hex");
  assert.equal(manifest.version, version, "Refresh the pilot before building startup files");
  const path = parcelPilotPath(town, version, STARTUP_FILE);
  const bounds = startupCoverage(town);
  const paths = parcelPilotCells(bounds).flatMap((cell) =>
    Array.from({ length: manifest.cells[cell] ?? 0 }, (_, i) =>
      parcelPilotPath(town, version, cell + "-" + i),
    ),
  );
  const rows = new Map();
  for (let start = 0; start < paths.length; start += 8) {
    const pages = await Promise.all(
      paths.slice(start, start + 8).map(async (p) => JSON.parse(gunzipSync(await download(p)))),
    );
    for (const page of pages)
      for (const f of page.features) {
        assert.equal(Number(f.properties.TOWN_ID), town);
        const id = Number(f.properties.OBJECTID);
        assert(Number.isSafeInteger(id));
        if (overlaps(bounds, parcelBounds(f))) rows.set(id, f);
      }
  }
  const payload = {
    town,
    version,
    bounds,
    count: rows.size,
    type: "FeatureCollection",
    features: [...rows.values()],
  };
  const bytes = gzipSync(JSON.stringify(payload));
  const result = decodeStartup(JSON.parse(gunzipSync(bytes)), town, version);
  assert.deepEqual(
    result.map((f) => f.properties.objectId),
    [...rows.keys()],
  );
  const current = JSON.parse(await download(parcelPilotPath(town)));
  assert.equal(current.version, version);
  if (!process.argv.includes("--publish")) {
    console.log(town, rows.size, bytes.length, "validated");
    continue;
  }
  const { error: write } = await bucket.upload(path, bytes, {
    contentType: "application/gzip",
    upsert: false,
  });
  if (
    write &&
    String(write.statusCode ?? write.status) !== "409" &&
    !/already exists/i.test(write.message)
  )
    throw Error("Startup file upload failed");
  assert(
    gunzipSync(await download(path)).equals(gunzipSync(bytes)),
    "Startup file did not match source",
  );
  console.log(town, rows.size, bytes.length, "verified");
}
