import { outlineTiles } from "../src/lib/parcel-vector.ts";
import { buildOutlineTiles } from "./parcel-vector.mjs";
import { createHash } from "node:crypto";
import { gunzipSync, gzipSync } from "node:zlib";
import { createClient } from "@supabase/supabase-js";
import { PARCEL_SERVICE, parcelBounds, parcelCategory } from "../src/lib/parcels.ts";
import {
  PARCEL_PILOT_TOWNS,
  LOWELL_PARCEL_TOWN_ID,
  LOWELL_START_BOUNDS,
  PARCEL_POINT_CELL_DENSITY,
  PARCEL_PILOT_DETAIL_FIELDS,
  TOWN_PARCEL_BUCKET,
  parcelPilotCells,
  parcelPilotPath,
  townParcelChunkPath,
} from "../src/lib/parcel-town-snapshot.ts";
import { readSourceRevision, sourceRequest, townsForImport } from "./refresh-town-parcels.mjs";

const buildOutlines = (townId) =>
  townId === LOWELL_PARCEL_TOWN_ID && process.env.PARCEL_VECTOR_TILES === "1";
const townIds = process.env.PARCEL_PILOT_TOWN_IDS
  ? townsForImport(process.env.PARCEL_PILOT_TOWN_IDS)
  : Object.keys(PARCEL_PILOT_TOWNS).map(Number);
if (townIds.some((id) => !Object.hasOwn(PARCEL_PILOT_TOWNS, id)))
  throw new Error("PARCEL_PILOT_TOWN_IDS must select supported parcel pilot towns.");
const detailFields = PARCEL_PILOT_DETAIL_FIELDS.split(",").slice(4);
const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env;
if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY)
  throw new Error("Configure Supabase for the parcel pilot.");
const db = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const bucket = db.storage.from(TOWN_PARCEL_BUCKET);
const { data: snapshots, error } = await db
  .from("town_parcel_snapshots")
  .select("town_id,version,source_revision,record_count,chunk_count")
  .in("town_id", townIds);
if (error || snapshots?.length !== townIds.length)
  throw new Error("Every selected pilot town must have a base snapshot.");
const revision = await readSourceRevision(fetch);
const versionFor = (snapshot) =>
  createHash("sha256").update(`pilot-v1:${snapshot.version}:${revision}`).digest("hex");
const pending = [];
for (const snapshot of snapshots) {
  const { data } = await bucket.download(parcelPilotPath(snapshot.town_id));
  const previous = data ? JSON.parse(await data.text()) : null;
  if (previous?.version === versionFor(snapshot)) {
    if (
      !previous.displayCells ||
      (buildOutlines(snapshot.town_id) && (!previous.outlineTiles || !previous.startupOutlines)) ||
      (snapshot.town_id === LOWELL_PARCEL_TOWN_ID && !previous.pointCells)
    )
      await addMapCells(snapshot.town_id, previous);
    continue;
  }
  if (snapshot.source_revision !== revision)
    throw new Error("Refresh the town snapshots to the current MassGIS revision first.");
  pending.push(snapshot);
}

async function uploadFiles(townId, version, files) {
  for (let i = 0; i < files.length; i += 12) {
    await Promise.all(
      files.slice(i, i + 12).map(async ([file, content]) => {
        const { error } = await bucket.upload(
          parcelPilotPath(townId, version, file),
          gzipSync(JSON.stringify(content)),
          { contentType: "application/gzip", upsert: true },
        );
        if (error) throw new Error(`Could not upload parcel pilot file ${file} (town ${townId}).`);
      }),
    );
  }
}

async function addMapCells(townId, manifest) {
  const files = Object.entries(manifest.cells).flatMap(([cell, count]) =>
    Array.from({ length: count }, (_, index) => `${cell}-${index}`),
  );
  const rows = new Map();
  for (let index = 0; index < files.length; index += 12) {
    const pages = await Promise.all(
      files.slice(index, index + 12).map(async (file) => {
        const { data, error } = await bucket.download(
          parcelPilotPath(townId, manifest.version, file),
        );
        if (error || !data) throw new Error(`Could not read stored pilot file ${file}.`);
        return JSON.parse(gunzipSync(Buffer.from(await data.arrayBuffer()))).features;
      }),
    );
    for (const row of pages.flat()) rows.set(row.properties.OBJECTID, row);
  }
  if (rows.size !== manifest.recordCount) throw new Error("Stored pilot is incomplete.");
  await publishManifest(townId, manifest, rows);
}

async function publishManifest(townId, manifest, rows) {
  if (townId === LOWELL_PARCEL_TOWN_ID && !manifest.pointCells) {
    const points = new Map();
    for (const row of rows.values()) {
      for (const cell of parcelPilotCells(parcelBounds(row), PARCEL_POINT_CELL_DENSITY)) {
        if (!points.has(cell)) points.set(cell, []);
        points.get(cell).push(row);
      }
    }
    const pointCells = {};
    const files = [];
    for (const [cell, features] of points) {
      pointCells[cell] = Math.ceil(features.length / 500);
      for (let start = 0; start < features.length; start += 500)
        files.push([
          `point-${cell}-${start / 500}`,
          { type: "FeatureCollection", features: features.slice(start, start + 500) },
        ]);
    }
    await uploadFiles(townId, manifest.version, files);
    manifest = { ...manifest, pointCells };
  }
  const cells = new Map();
  const displayed = new Set();
  for (const row of rows.values()) {
    const { LOC_ID, MAP_PAR_ID, OBJECTID, USE_CODE } = row.properties;
    const category = parcelCategory(String(USE_CODE));
    const footprint = JSON.stringify([LOC_ID || MAP_PAR_ID || OBJECTID, category]);
    if (displayed.has(footprint)) continue;
    displayed.add(footprint);
    for (const key of parcelPilotCells(parcelBounds(row), 400)) {
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push(row);
    }
  }
  const files = Array.from(cells, ([key, features]) => [
    `display-${key}`,
    Array.from({ length: Math.ceil(features.length / 500) }, (_, index) => ({
      type: "FeatureCollection",
      features: features.slice(index * 500, (index + 1) * 500),
    })),
  ]);
  if (buildOutlines(townId) && !manifest.outlineTiles) {
    const outlines = buildOutlineTiles(rows.values());
    await uploadFiles(townId, manifest.version, outlines);
    manifest = {
      ...manifest,
      outlineTiles: outlines.map(([name]) => name.slice("outline-".length)),
    };
  }
  if (buildOutlines(townId) && !manifest.startupOutlines) {
    // Bundle only the default view so it can render before the assessment files arrive.
    const keys = outlineTiles(LOWELL_START_BOUNDS).filter(({ key }) =>
      manifest.outlineTiles.includes(key),
    );
    const entries = await Promise.all(
      keys.map(async ({ key }) => {
        const { data, error } = await bucket.download(
          parcelPilotPath(townId, manifest.version, "outline-" + key),
        );
        if (error || !data) throw new Error("Could not verify Lowell startup tiles.");
        const value = JSON.parse(gunzipSync(Buffer.from(await data.arrayBuffer())).toString());
        if (typeof value !== "string" || !value.length) throw new Error("Invalid startup tile.");
        return [key, value];
      }),
    );
    if (JSON.stringify(entries).length > 128_000)
      throw new Error("Lowell startup tiles exceed budget.");
    manifest = { ...manifest, startupOutlines: Object.fromEntries(entries) };
  }
  if (!manifest.displayCells) await uploadFiles(townId, manifest.version, files);
  if (manifest.baseVersion) {
    const { data, error } = await db
      .from("town_parcel_snapshots")
      .select("version,source_revision")
      .eq("town_id", townId)
      .single();
    if (error || data?.version !== manifest.baseVersion || data?.source_revision !== revision)
      throw new Error("Base snapshot changed during publication. Retry the pilot refresh.");
  }
  const { error } = await bucket.upload(
    parcelPilotPath(townId),
    JSON.stringify({ ...manifest, displayCells: [...cells.keys()] }),
    { contentType: "application/json", cacheControl: "60", upsert: true },
  );
  if (error) throw new Error(`Could not publish town ${townId} pilot manifest.`);
  console.log(
    `Published ${PARCEL_PILOT_TOWNS[townId]} with ${cells.size} display cells, ${rows.size} assessment records.`,
  );
}

if (!pending.length) console.log("The selected parcel pilots are current.");
else await refresh(pending);

async function refresh(pendingTowns) {
  const towns = new Map();
  for (const snapshot of pendingTowns) {
    const rows = new Map();
    for (let start = 0; start < snapshot.chunk_count; start += 12) {
      const pages = await Promise.all(
        Array.from({ length: Math.min(12, snapshot.chunk_count - start) }, async (_, i) => {
          const { data, error } = await bucket.download(
            townParcelChunkPath(snapshot.town_id, snapshot.version, start + i),
          );
          if (error || !data)
            throw new Error(`Could not download town ${snapshot.town_id} file ${start + i}.`);
          return JSON.parse(gunzipSync(Buffer.from(await data.arrayBuffer()))).features;
        }),
      );
      for (const feature of pages.flat()) rows.set(feature.properties.OBJECTID, feature);
    }
    if (rows.size !== snapshot.record_count) throw new Error("Town snapshot is incomplete.");
    towns.set(snapshot.town_id, { snapshot, rows });
    console.log(`Read ${rows.size} stored parcels for ${PARCEL_PILOT_TOWNS[snapshot.town_id]}.`);
  }
  const starts = new Set();
  const windowSize = 15_000;
  for (const { rows } of towns.values())
    for (const id of rows.keys()) starts.add(Math.floor((id - 1) / windowSize) * windowSize + 1);
  const windows = [...starts].sort((a, b) => a - b);
  const townFilter = `TOWN_ID IN (${[...towns.keys()].join(",")})`;
  let matched = 0;
  for (let offset = 0; offset < windows.length; offset += 6) {
    const pages = await Promise.all(
      windows.slice(offset, offset + 6).map(async (start) => {
        const result = await sourceRequest(
          `${PARCEL_SERVICE}/query`,
          {
            f: "json",
            where: `${townFilter} AND OBJECTID BETWEEN ${start} AND ${start + windowSize - 1}`,
            outFields: PARCEL_PILOT_DETAIL_FIELDS,
            returnGeometry: "false",
            resultType: "standard",
            resultRecordCount: String(windowSize),
            orderByFields: "OBJECTID ASC",
          },
          fetch,
          "GET",
        );
        if (!Array.isArray(result.features) || result.exceededTransferLimit)
          throw new Error(`MassGIS returned an incomplete detail window at ${start}.`);
        return result.features;
      }),
    );
    for (const { attributes: attrs } of pages.flat()) {
      const row = towns.get(attrs.TOWN_ID)?.rows.get(attrs.OBJECTID);
      if (!row) continue;
      if (row.properties.LOC_ID !== attrs.LOC_ID || row.properties.PROP_ID !== attrs.PROP_ID)
        throw new Error("A MassGIS parcel identity changed during import.");
      for (const field of detailFields) row.properties[field] = attrs[field] ?? null;
      matched++;
    }
    if (offset % 30 === 0)
      console.log(
        `Loaded assessor fields through window ${Math.min(offset + 6, windows.length)} of ${windows.length}.`,
      );
  }
  const expected = pendingTowns.reduce((sum, town) => sum + town.record_count, 0);
  if (matched !== expected || (await readSourceRevision(fetch)) !== revision)
    throw new Error(
      "The assessor data could not be verified against the complete snapshot revision.",
    );
  for (const [townId, { snapshot, rows }] of towns) await publish(townId, snapshot, rows);
}

async function publish(townId, snapshot, rows) {
  const version = versionFor(snapshot);
  const cells = new Map();
  const index = [];
  for (const [id, feature] of rows) {
    const keys = parcelPilotCells(parcelBounds(feature));
    const { SITE_ADDR: address, FULL_STR: street } = feature.properties;
    if (address || street) index.push([address ?? "", street ?? "", keys[0], id]);
    for (const key of keys) {
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push(feature);
    }
  }
  const files = [["search", index]];
  const counts = {};
  for (const [cell, features] of cells) {
    counts[cell] = Math.ceil(features.length / 500);
    for (let offset = 0; offset < features.length; offset += 500)
      files.push([
        `${cell}-${offset / 500}`,
        { type: "FeatureCollection", features: features.slice(offset, offset + 500) },
      ]);
  }
  await uploadFiles(townId, version, files);
  const manifest = {
    version,
    baseVersion: snapshot.version,
    publishedAt: new Date().toISOString(),
    recordCount: rows.size,
    cells: counts,
  };
  await publishManifest(townId, manifest, rows);
}
