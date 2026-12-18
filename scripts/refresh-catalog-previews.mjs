import { createClient } from "@supabase/supabase-js";
import { gzipSync, gunzipSync } from "node:zlib";
import assert from "node:assert/strict";
import {
  propertyCatalogPath,
  propertyCatalogRows,
  propertyCatalogPage,
  catalogPreviewPath,
  readCatalogPreview,
} from "../src/lib/property-card-catalog.ts";
import { TOWN_PARCEL_BUCKET } from "../src/lib/parcel-town-snapshot.ts";
import { PROPERTY_CARD_PAGE_SIZE as size } from "../src/lib/parcels.ts";

const publish = process.argv.includes("--publish");
const admin = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const bucket = admin.storage.from(TOWN_PARCEL_BUCKET);
const { data: towns, error } = await admin
  .from("town_parcel_snapshots")
  .select("town_id,version,chunk_count")
  .order("town_id");
if (error || !towns?.length) throw Error("Cannot read snapshot versions");
let cursor = 0,
  verified = 0,
  total = 0,
  compact = 0;
async function worker() {
  while (cursor < towns.length) {
    const { town_id: townId, version, chunk_count: chunks } = towns[cursor++];
    try {
      const source = await bucket.download(propertyCatalogPath(townId, version));
      if (source.error) throw Error("missing catalog");
      const catalog = propertyCatalogRows.parse(
        JSON.parse(gunzipSync(await source.data.arrayBuffer()).toString()),
      );
      const { page: rows } = propertyCatalogPage(catalog, "", 0, size + 1, true);
      assert(rows.every((row) => row[6] < chunks));
      const data = gzipSync(
        JSON.stringify({ townId, version, rows, complete: rows.length <= size }),
      );
      const verify = (bytes) => {
        const preview = readCatalogPreview(
          JSON.parse(gunzipSync(bytes).toString()),
          townId,
          version,
          size,
        );
        assert(preview);
        assert.deepEqual(
          propertyCatalogPage(preview, "", 0, size, true),
          propertyCatalogPage(catalog, "", 0, size, true),
        );
      };
      verify(data);
      if (publish) {
        const path = catalogPreviewPath(townId, version, size);
        const prior = await bucket.download(path);
        if (prior.data) verify(await prior.data.arrayBuffer());
        else {
          const result = await bucket.upload(path, data, {
            contentType: "application/gzip",
            cacheControl: "86400",
            upsert: false,
          });
          if (result.error && !/already exists|duplicate/i.test(result.error.message))
            throw Error("upload failed");
          const stored = await bucket.download(path);
          assert(stored.data);
          verify(await stored.data.arrayBuffer());
        }
      }
      verified++;
      total += source.data.size;
      compact += data.length;
      if ([35, 160, 347].includes(townId) || verified % 50 === 0)
        console.log({ townId, verified, source: source.data.size, preview: data.length });
    } catch {
      console.error("Verification failed for town", townId);
      process.exitCode = 1;
    }
  }
}
await Promise.all(Array.from({ length: 10 }, worker));
console.log({ publish, verified, towns: towns.length, total, compact });
