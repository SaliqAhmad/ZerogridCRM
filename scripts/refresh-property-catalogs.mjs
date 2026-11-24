import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { gunzip, gzip } from "node:zlib";
import { readFile } from "node:fs/promises";
import { createClient } from "@supabase/supabase-js";
import { normalizeParcelResponse } from "../src/lib/parcels.ts";
import {
  catalogStreet,
  propertyCatalogPath,
  sortPropertyCatalog,
} from "../src/lib/property-card-catalog.ts";
import { TOWN_PARCEL_BUCKET, townParcelChunkPath } from "../src/lib/parcel-town-snapshot.ts";

const unzip = promisify(gunzip);
const zip = promisify(gzip);
const missing = (error) =>
  String(error?.statusCode ?? error?.status) === "404" ||
  /object not found|not_found/i.test(error?.message ?? "");

export async function publishPropertyCatalog(bucket, town, stagedChunks) {
  const { town_id: townId, version, chunk_count: chunkCount, record_count: recordCount } = town;
  const path = propertyCatalogPath(townId, version);
  const existing = await bucket.info(path);
  if (!existing.error && existing.data) return "already indexed";
  if (!missing(existing.error)) throw new Error("Could not check the saved catalog.");

  const rows = [];
  const ids = new Set();
  for (let offset = 0; offset < chunkCount; offset += 4) {
    const pages = await Promise.all(
      Array.from({ length: Math.min(4, chunkCount - offset) }, async (_, index) => {
        const chunk = offset + index;
        const staged = stagedChunks?.[chunk];
        let compressed;
        if (staged) {
          compressed = typeof staged === "string" ? await readFile(staged) : staged;
        } else {
          const { data, error } = await bucket.download(
            townParcelChunkPath(townId, version, chunk),
          );
          if (error || !data) throw new Error(`Could not open saved parcel chunk ${chunk}.`);
          compressed = Buffer.from(await data.arrayBuffer());
        }
        const raw = await unzip(compressed);
        const page = normalizeParcelResponse(JSON.parse(raw.toString("utf8")));
        if (page.truncated) throw new Error(`Saved parcel chunk ${chunk} is incomplete.`);
        return { chunk, features: page.collection.features };
      }),
    );
    for (const { chunk, features } of pages) {
      for (const { properties: p } of features) {
        if (p.townId !== townId || ids.has(p.objectId))
          throw new Error("The snapshot contains duplicate or mismatched parcels.");
        ids.add(p.objectId);
        if (p.address)
          rows.push([
            p.objectId,
            p.key,
            p.address,
            catalogStreet(p.street, p.address),
            p.useDescription,
            p.category,
            chunk,
          ]);
      }
    }
  }
  if (ids.size !== recordCount)
    throw new Error("The saved parcel count does not match its manifest.");
  const content = await zip(JSON.stringify(sortPropertyCatalog(rows)));
  const { error } = await bucket.upload(path, content, {
    contentType: "application/gzip",
    cacheControl: "86400",
    upsert: false,
  });
  if (
    error &&
    String(error.statusCode ?? error.status) !== "409" &&
    !/already exists/i.test(error.message)
  )
    throw new Error("Could not publish the saved catalog.");
  return `indexed ${rows.length} addressed parcels`;
}

async function main() {
  const { SUPABASE_URL: url, SUPABASE_SERVICE_ROLE_KEY: key } = process.env;
  if (!url || !key) throw new Error("Configure the Supabase snapshot project credentials.");
  const admin = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: towns, error } = await admin
    .from("town_parcel_snapshots")
    .select("town_id,version,chunk_count,record_count")
    .order("town_id");
  if (error) throw new Error("Could not read the snapshot index.");
  const bucket = admin.storage.from(TOWN_PARCEL_BUCKET);
  let cursor = 0;
  async function indexTowns() {
    while (cursor < towns.length) {
      const town = towns[cursor++];
      try {
        console.log(`Town ${town.town_id}: ${await publishPropertyCatalog(bucket, town)}`);
      } catch (error) {
        console.error(`Town ${town.town_id}: ${error.message}`);
        process.exitCode = 1;
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(2, towns.length) }, indexTowns));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
