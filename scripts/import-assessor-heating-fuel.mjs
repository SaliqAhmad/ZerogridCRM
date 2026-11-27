import { readFile, stat } from "node:fs/promises";
import { promisify } from "node:util";
import { gunzip } from "node:zlib";
import { createClient } from "@supabase/supabase-js";
import { normalizeParcelResponse } from "../src/lib/parcels.ts";
import { heatingSystemLabel } from "../src/lib/parcel-fuel.ts";
import { saveCardSupplement } from "../src/lib/property-card-supplements.ts";

const fuels = new Map([
  ["Gas", "gas"],
  ["Oil", "oil"],
  ["Electric", "electricity"],
  ["Coal or Wood", "other"],
  ["Solar Assisted", "other"],
]);
const addressKey = (address) =>
  address
    .toUpperCase()
    .trim()
    .replace(/[.,]/g, "")
    .replace(/\s*(?:#|\b(?:APT|UNIT)\s+)\s*/g, " #")
    .replace(/\s+/g, " ")
    .replace(
      /\b(STREET|AVENUE|ROAD|DRIVE|COURT|PLACE|LANE|TERRACE|CIRCLE|PARKWAY|BOULEVARD)\b/g,
      (word) =>
        ({
          STREET: "ST",
          AVENUE: "AVE",
          ROAD: "RD",
          DRIVE: "DR",
          COURT: "CT",
          PLACE: "PL",
          LANE: "LN",
          TERRACE: "TER",
          CIRCLE: "CIR",
          PARKWAY: "PKWY",
          BOULEVARD: "BLVD",
        })[word],
    );

function groupByAddress(rows, getAddress) {
  const groups = new Map();
  for (const row of rows) {
    const key = addressKey(getAddress(row));
    const group = groups.get(key) ?? [];
    group.push(row);
    groups.set(key, group);
  }
  return groups;
}

const [file, mode] = process.argv.slice(2);
if (!file || (mode && !["--apply", "--heating-only"].includes(mode)))
  throw new Error(
    "Usage: node scripts/import-assessor-heating-fuel.mjs <fuel map HTML> [--apply|--heating-only]",
  );

const html = await readFile(file, "utf8");
function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error("The fuel map contains invalid embedded data.");
  }
}

function readSource() {
  if (html.includes("<title>Woburn Heating Fuel Map</title>")) {
    const data = parseJson(
      html.match(/<script id="data" type="application\/json">([\s\S]*?)<\/script>/)?.[1],
    );
    const date = html.match(/scraped (\d{1,2} [A-Za-z]{3} \d{4})\b/)?.[1];
    if (!date || !Array.isArray(data?.feat) || !Array.isArray(data?.fuels))
      throw new Error("The Woburn export is missing its data or assessor collection date.");
    return {
      townId: 347,
      date: new Date(`${date} 00:00:00 UTC`),
      records: data.feat.map(({ a, f, n, fb, pid, ht }) => ({
        address: a,
        fuel: data.fuels[f],
        heating: heatingSystemLabel(ht),
        grouped: n !== 1 || Boolean(fb),
        url: /^\d{1,12}$/.test(pid) ? `https://gis.vgsi.com/woburnma/Parcel.aspx?pid=${pid}` : null,
      })),
    };
  }
  if (html.includes("<title>Lowell Heating Fuel Map</title>")) {
    const data = parseJson(html.match(/^const DATA = (.*), YEAR = \d{4};\s*$/m)?.[1]);
    return {
      townId: 160,
      records: data.flatMap(([lat, lon, entries]) =>
        entries.map(([address, fuel]) => ({ address, fuel, point: [lon, lat], url: null })),
      ),
    };
  }
  throw new Error("The file is not a supported Lowell or Woburn fuel map.");
}

const source = readSource();
const { townId } = source;
// The Lowell export has no observation timestamp. Use the file timestamp for cache age.
const checked_at = (source.date ?? (await stat(file)).mtime).toISOString();
const { SUPABASE_URL: url, SUPABASE_SERVICE_ROLE_KEY: key } = process.env;
if (!url || !key) throw new Error("Configure the Supabase snapshot project credentials.");
const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
const { data: manifest, error: manifestError } = await db
  .from("town_parcel_snapshots")
  .select("version")
  .eq("town_id", townId)
  .single();
if (manifestError) throw new Error("Could not read the town's active snapshot.");
const unzip = promisify(gunzip);
const bucket = db.storage.from("massgis-parcel-snapshots");
async function download(path) {
  const { data, error } = await bucket.download(path);
  if (error || !data) throw new Error("Could not open a saved parcel file.");
  return parseJson(await unzip(Buffer.from(await data.arrayBuffer())));
}
const version = manifest.version;
const catalog = await download(`catalog/v1/${townId}/${version}.json.gz`);
const targets = groupByAddress(catalog, (row) => row[2]);
const observations = new Map();
const heatingSystems = {};
const locations = new Map();
const counts = { unknownFuel: 0, grouped: 0, unmatched: 0, matched: 0 };
for (const [address, records] of groupByAddress(source.records, (record) => record.address)) {
  const [record] = records;
  if (records.length !== 1 || record.grouped) {
    counts.grouped += records.length;
    continue;
  }
  const rows = targets.get(address);
  const row = rows?.[0];
  if (
    !rows ||
    rows.length !== 1 ||
    row[5] !== "residential" ||
    !row[1] ||
    (!record.url && !record.point) ||
    observations.has(row[1]) ||
    Object.hasOwn(heatingSystems, row[1])
  ) {
    counts.unmatched++;
    continue;
  }
  if (record.heating && record.url) {
    heatingSystems[row[1]] = {
      value: record.heating,
      checkedAt: checked_at,
      sourceUrl: record.url,
    };
  }
  const components = String(record.fuel)
    .split(",")
    .map((name) => fuels.get(name.trim()));
  if (components.some((fuel) => !fuel)) {
    counts.unknownFuel++;
    continue;
  }
  observations.set(row[1], {
    parcel_key: row[1],
    fuel: new Set(components).size > 1 ? "mixed" : components[0],
    source_url: record.url,
    checked_at,
  });
  if (record.point) {
    const chunk = row[6];
    const group = locations.get(chunk) ?? [];
    group.push({ key: row[1], objectId: row[0], point: record.point });
    locations.set(chunk, group);
  }
  counts.matched++;
}

function nearParcel(point, geometry) {
  if (!point.every(Number.isFinite) || !geometry) return false;
  const rings = geometry.type === "Polygon" ? geometry.coordinates : geometry.coordinates.flat();
  return rings.some((ring) => {
    let west = Infinity,
      east = -Infinity,
      south = Infinity,
      north = -Infinity;
    for (const [lon, lat] of ring) {
      west = Math.min(west, lon);
      east = Math.max(east, lon);
      south = Math.min(south, lat);
      north = Math.max(north, lat);
    }
    // Allow roughly 25 m for differences in the two maps' parcel reference points.
    return (
      point[0] >= west - 0.0003 &&
      point[0] <= east + 0.0003 &&
      point[1] >= south - 0.00023 &&
      point[1] <= north + 0.00023
    );
  });
}

const chunks = [...locations];
for (let start = 0; start < chunks.length; start += 4) {
  await Promise.all(
    chunks.slice(start, start + 4).map(async ([chunk, matches]) => {
      const page = normalizeParcelResponse(await download(`${townId}/${version}/${chunk}.json.gz`));
      const features = new Map(
        page.collection.features.map((feature) => [feature.properties.objectId, feature.geometry]),
      );
      for (const { key, objectId, point } of matches) {
        if (nearParcel(point, features.get(objectId))) continue;
        observations.delete(key);
        counts.unmatched++;
        counts.matched--;
      }
    }),
  );
}
console.log(
  JSON.stringify({
    townId,
    sourceDate: source.date?.toISOString() ?? null,
    sourceRecords: source.records.length,
    heatingSystems: Object.keys(heatingSystems).length,
    ...counts,
  }),
);
if (mode && Object.keys(heatingSystems).length) {
  const saved = await saveCardSupplement(bucket, "heating-bulk", townId, heatingSystems);
  console.log(JSON.stringify({ townId, heatingSystemsSaved: saved }));
}
if (mode === "--apply") {
  const rows = [...observations.values()];
  for (let start = 0; start < rows.length; start += 500) {
    const { error: uploadError } = await db
      .from("parcel_heating_fuel")
      .upsert(rows.slice(start, start + 500), { onConflict: "parcel_key", ignoreDuplicates: true });
    if (uploadError) throw new Error(`Could not import the batch starting at ${start}.`);
  }
  const { count, error: countError } = await db
    .from("parcel_heating_fuel")
    .select("parcel_key", { head: true, count: "exact" })
    .like("parcel_key", `[${townId},%`)
    .neq("fuel", "unknown");
  if (countError) throw new Error("Could not verify the imported records.");
  console.log(JSON.stringify({ townId, knownFuel: count }));
}
