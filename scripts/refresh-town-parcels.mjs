import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { gunzipSync, gzipSync } from "node:zlib";
import { setTimeout as delay } from "node:timers/promises";
import { createClient } from "@supabase/supabase-js";
import { geometrySchema, PARCEL_SERVICE, normalizeParcelResponse } from "../src/lib/parcels.ts";
import { townMapOverviewPath, townMapParcel } from "../src/lib/town-map-overview.ts";
import {
  TOWN_PARCEL_BUCKET,
  TOWN_PARCEL_FIELDS,
  townParcelChunkPath,
} from "../src/lib/parcel-town-snapshot.ts";

const pageSize = 500;
const parallelPages = 3;
const fields = TOWN_PARCEL_FIELDS.split(",");
const townFilter = (id) => `TOWN_ID=${id}`;

function storedFeature(row) {
  return {
    type: "Feature",
    geometry: row.geometry,
    properties: Object.fromEntries(fields.map((field) => [field, row.properties[field] ?? null])),
  };
}

function serializeChunk(features) {
  return JSON.stringify({ type: "FeatureCollection", features });
}

export function townsForImport(selection = "all") {
  const ids =
    selection.trim().toLowerCase() === "all"
      ? Array.from({ length: 351 }, (_, index) => index + 1)
      : [...new Set(selection.split(",").map((id) => Number(id.trim())))];
  if (ids.some((id) => !Number.isInteger(id) || id < 1 || id > 351))
    throw new Error('PARCEL_SNAPSHOT_TOWNS must be "all" or comma-separated MassGIS town IDs.');
  return ids;
}

export async function sourceRequest(url, params, fetchSource, method = "POST", attempts = 3) {
  for (let attempt = 0; ; attempt++) {
    try {
      const query = params ? new URLSearchParams(params) : null;
      const response = await fetchSource(method === "GET" && query ? `${url}?${query}` : url, {
        ...(method === "POST" && query ? { method, body: query } : {}),
        signal: AbortSignal.timeout(25_000),
      });
      if (!response.ok && response.status < 500 && ![408, 429].includes(response.status))
        throw new Error(`MassGIS rejected a request (HTTP ${response.status}).`, {
          cause: "rejected",
        });
      if (!response.ok) throw new Error(`MassGIS is unavailable (HTTP ${response.status}).`);
      const data = await response.json();
      if (data.error) {
        const code = data.error.code;
        throw new Error(`MassGIS returned an API error (${code}).`, {
          cause: code >= 500 || [408, 429].includes(code) ? undefined : "rejected",
        });
      }
      return data;
    } catch (error) {
      if (attempt === attempts - 1 || error.cause === "rejected") throw error;
      await delay(750 * 2 ** attempt);
    }
  }
}

export async function readSourceRevision(fetchSource) {
  const data = await sourceRequest(`${PARCEL_SERVICE}?f=json`, null, fetchSource);
  const revision = data.editingInfo?.dataLastEditDate;
  if (!Number.isSafeInteger(revision) || revision <= 0)
    throw new Error("The MassGIS source revision could not be verified.");
  return revision;
}

export async function readStatewideParcelIndex(sourceRevision, townIds, fetchSource = fetch) {
  const query = (params) =>
    sourceRequest(`${PARCEL_SERVICE}/query`, { ...params, f: "json" }, fetchSource, "GET");
  const [last, total] = await Promise.all([
    query({
      where: "1=1",
      outFields: "OBJECTID",
      returnGeometry: "false",
      orderByFields: "OBJECTID DESC",
      resultRecordCount: "1",
    }),
    query({ where: "1=1", returnCountOnly: "true" }),
  ]);
  const lastId = last.features?.[0]?.attributes?.OBJECTID;
  if (
    !Number.isSafeInteger(lastId) ||
    lastId <= 0 ||
    !Number.isSafeInteger(total.count) ||
    total.count <= 0 ||
    total.count > lastId
  )
    throw new Error("MassGIS did not return a valid statewide parcel count.");
  const wanted = new Map(townIds.map((id) => [id, []]));
  const windowSize = 20_000;
  const parallelWindows = 4;
  let seen = 0;
  for (let start = 1; start <= lastId; start += windowSize * parallelWindows) {
    const windows = await Promise.all(
      Array.from(
        { length: Math.min(parallelWindows, Math.ceil((lastId - start + 1) / windowSize)) },
        async (_, index) => {
          const from = start + index * windowSize;
          const to = Math.min(lastId, from + windowSize - 1);
          const result = await query({
            where: `OBJECTID BETWEEN ${from} AND ${to}`,
            outFields: "OBJECTID,TOWN_ID",
            returnGeometry: "false",
            resultType: "standard",
            resultRecordCount: String(windowSize),
            orderByFields: "OBJECTID ASC",
          });
          if (!Array.isArray(result.features) || result.exceededTransferLimit)
            throw new Error(`MassGIS returned an incomplete statewide index window at ${from}.`);
          let previous = from - 1;
          for (const { attributes } of result.features) {
            const id = attributes?.OBJECTID;
            if (!Number.isSafeInteger(id) || id <= previous || id > to)
              throw new Error(
                `MassGIS returned invalid parcel IDs in the window starting at ${from}.`,
              );
            previous = id;
          }
          return result.features;
        },
      ),
    );
    for (const features of windows) {
      seen += features.length;
      for (const { attributes } of features)
        wanted.get(attributes.TOWN_ID)?.push(attributes.OBJECTID);
    }
  }
  if (seen !== total.count || (await readSourceRevision(fetchSource)) !== sourceRevision)
    throw new Error("Could not verify a complete statewide index for this MassGIS revision.");
  return wanted;
}

export async function collectTownSnapshot(townId, sourceRevision, fetchSource = fetch) {
  const source = await sourceRequest(
    `${PARCEL_SERVICE}/query`,
    { f: "json", where: townFilter(townId), returnIdsOnly: "true" },
    fetchSource,
  );
  if (
    !Array.isArray(source.objectIds) ||
    !source.objectIds.length ||
    source.objectIds.some((id) => !Number.isSafeInteger(id) || id <= 0)
  )
    throw new Error("MassGIS did not return the town's parcel IDs.");
  const ids = source.objectIds.toSorted((a, b) => a - b);
  if (new Set(ids).size !== ids.length) throw new Error("MassGIS returned duplicate parcel IDs.");

  const hash = createHash("sha256").update("massgis-parcels-v1\n");
  const chunks = [];
  let fiscalYearMin = null;
  let fiscalYearMax = null;

  async function fetchPage(pageIds) {
    const raw = await sourceRequest(
      `${PARCEL_SERVICE}/query`,
      {
        f: "geojson",
        where: townFilter(townId),
        objectIds: pageIds.join(","),
        outFields: TOWN_PARCEL_FIELDS,
        returnGeometry: "true",
        outSR: "4326",
        maxAllowableOffset: "0.000008",
      },
      fetchSource,
    );
    const parsed = normalizeParcelResponse(raw);
    const recordsById = new Map(
      parsed.collection.features.map((feature) => [
        feature.properties.objectId,
        feature.properties.townId,
      ]),
    );
    if (
      parsed.truncated ||
      raw.features.length !== pageIds.length ||
      recordsById.size !== pageIds.length ||
      pageIds.some((id) => recordsById.get(id) !== townId)
    )
      throw new Error(`MassGIS returned an incomplete parcel batch starting at ${pageIds[0]}.`);
    const rawById = new Map(raw.features.map((row) => [row.properties.OBJECTID, row]));
    return pageIds.map((id) => storedFeature(rawById.get(id)));
  }

  for (let offset = 0; offset < ids.length; offset += pageSize * parallelPages) {
    const pages = await Promise.all(
      Array.from(
        { length: Math.min(parallelPages, Math.ceil((ids.length - offset) / pageSize)) },
        (_, index) =>
          fetchPage(ids.slice(offset + index * pageSize, offset + (index + 1) * pageSize)),
      ),
    );
    const records = pages.flat();
    for (let index = 0; index < records.length; index += pageSize) {
      const features = records.slice(index, index + pageSize);
      for (const {
        properties: { FY },
      } of features) {
        if (!Number.isInteger(FY) || FY < 1900 || FY > 2200) continue;
        fiscalYearMin = Math.min(fiscalYearMin ?? FY, FY);
        fiscalYearMax = Math.max(fiscalYearMax ?? FY, FY);
      }
      const content = serializeChunk(features);
      hash.update(content).update("\n");
      chunks.push(gzipSync(content));
    }
  }
  if ((await readSourceRevision(fetchSource)) !== sourceRevision)
    throw new Error("MassGIS changed during import. The previous town map is still active.");
  return {
    version: hash.digest("hex"),
    chunks,
    recordCount: ids.length,
    fiscalYearMin,
    fiscalYearMax,
  };
}

export async function refreshTown(
  admin,
  townId,
  fetchSource = fetch,
  sourceRevision,
  stagedSnapshot,
  beforePublish,
) {
  sourceRevision ??= await readSourceRevision(fetchSource);
  const table = () => admin.from("town_parcel_snapshots");
  const previous = admin
    ? await table().select("version,source_revision,checked_at").eq("town_id", townId).maybeSingle()
    : { data: null, error: null };
  if (previous.error)
    throw new Error("Could not read the town snapshot index. Verify migration 0046 was applied.");
  const checkedAt = new Date().toISOString();
  if (previous.data && previous.data.source_revision >= sourceRevision) {
    const { error } = await table()
      .update({ checked_at: checkedAt })
      .eq("town_id", townId)
      .eq("checked_at", previous.data.checked_at);
    if (error) throw new Error("Could not record the successful source check.");
    return "up to date";
  }

  const snapshot =
    stagedSnapshot ?? (await collectTownSnapshot(townId, sourceRevision, fetchSource));
  if (!admin) return `validated ${snapshot.recordCount} parcels in ${snapshot.chunks.length} files`;
  const { version, chunks, recordCount, fiscalYearMin, fiscalYearMax } = snapshot;
  const metadata = { checked_at: checkedAt, source_revision: sourceRevision };
  if (previous.data?.version === version) {
    const { error } = await table()
      .update(metadata)
      .eq("town_id", townId)
      .eq("checked_at", previous.data.checked_at);
    if (error) throw new Error("Could not record the successful source check.");
    return "unchanged";
  }

  const bucket = admin.storage.from(TOWN_PARCEL_BUCKET);
  const overviewChunks = [];
  for (let offset = 0; offset < chunks.length; offset += parallelPages) {
    const results = await Promise.allSettled(
      chunks.slice(offset, offset + parallelPages).map(async (chunk, index) => {
        const bytes = typeof chunk === "string" ? await readFile(chunk) : chunk;
        const page = normalizeParcelResponse(JSON.parse(gunzipSync(bytes).toString("utf8")));
        overviewChunks[offset + index] = page.collection.features.flatMap((feature) => {
          const point = townMapParcel(feature);
          return point ? [point] : [];
        });
        return bucket.upload(townParcelChunkPath(townId, version, offset + index), bytes, {
          contentType: "application/gzip",
          cacheControl: "86400",
          upsert: true,
        });
      }),
    );
    const failed = results.findIndex(
      (result) => result.status === "rejected" || result.value.error,
    );
    if (failed !== -1)
      throw new Error(
        `Could not store parcel file ${offset + failed + 1}. The previous town map is still active.`,
      );
  }
  const overview = await bucket
    .upload(townMapOverviewPath(townId, version), gzipSync(JSON.stringify(overviewChunks.flat())), {
      contentType: "application/gzip",
      cacheControl: "86400",
      upsert: true,
    })
    .catch(() => ({ error: true }));
  if (overview.error) console.warn(`Could not precompute the map overview for town ${townId}.`);
  const manifest = {
    ...metadata,
    version,
    chunk_count: chunks.length,
    record_count: recordCount,
    fiscal_year_min: fiscalYearMin,
    fiscal_year_max: fiscalYearMax,
    published_at: new Date().toISOString(),
  };
  if (beforePublish) await beforePublish(bucket, { town_id: townId, ...manifest }, chunks);
  const publication = previous.data
    ? table().update(manifest).eq("town_id", townId).eq("checked_at", previous.data.checked_at)
    : table().insert({ town_id: townId, ...manifest });
  const { data, error } = await publication.select("town_id");
  if (error || !data?.length) throw new Error("Could not publish the town map. Retry the refresh.");
  return `published ${recordCount} parcels`;
}

export async function stageStatewideSnapshots(
  index,
  sourceRevision,
  directory,
  fetchSource,
  cacheDirectory,
) {
  const towns = new Map(
    [...index].map(([id, ids]) => [
      id,
      {
        ids,
        recordCount: 0,
        chunks: [],
        features: [],
        hash: createHash("sha256").update("massgis-parcels-v1\n"),
        fiscalYearMin: null,
        fiscalYearMax: null,
      },
    ]),
  );
  const lastId = Math.max(...[...index.values()].map((ids) => ids.at(-1) ?? 0));
  const geometryPage = 1500;
  const geometryConcurrency = 8;

  async function requestRange(from, to) {
    const data = await sourceRequest(
      `${PARCEL_SERVICE}/query`,
      {
        f: "geojson",
        where: `OBJECTID BETWEEN ${from} AND ${to}`,
        orderByFields: "OBJECTID ASC",
        resultRecordCount: String(to - from + 1),
        outFields: TOWN_PARCEL_FIELDS,
        returnGeometry: "true",
        outSR: "4326",
        maxAllowableOffset: "0.000008",
      },
      fetchSource,
      "GET",
      2,
    );
    if (
      !Array.isArray(data.features) ||
      data.exceededTransferLimit ||
      data.properties?.exceededTransferLimit
    )
      throw new Error(`MassGIS returned incomplete geometry between ${from} and ${to}.`);
    return data.features;
  }

  async function loadRange(from, to) {
    const cachePath =
      cacheDirectory && join(cacheDirectory, `${sourceRevision}-${from}-${to}.json.gz`);
    if (cachePath) {
      try {
        return JSON.parse(gunzipSync(await readFile(cachePath)));
      } catch (error) {
        if (
          !["ENOENT", "Z_DATA_ERROR", "Z_BUF_ERROR"].includes(error.code) &&
          !(error instanceof SyntaxError)
        )
          throw error;
      }
    }
    let features;
    try {
      features = await requestRange(from, to);
    } catch (error) {
      if (from === to || error.cause === "rejected")
        throw new Error(
          `Could not read MassGIS parcel geometry at records ${from}–${to}: ${error.message}`,
        );
      const middle = Math.floor((from + to) / 2);
      // Split a slow range into smaller sequential requests without increasing concurrency.
      features = [...(await loadRange(from, middle)), ...(await loadRange(middle + 1, to))];
    }
    if (cachePath) await writeFile(cachePath, gzipSync(JSON.stringify(features)));
    return features;
  }

  function flush(townId, town) {
    const json = serializeChunk(town.features);
    town.hash.update(json).update("\n");
    const path = join(directory, `${townId}-${town.chunks.length}.json.gz`);
    town.chunks.push(path);
    town.features = [];
    return writeFile(path, gzipSync(json));
  }

  const waveSize = geometryPage * geometryConcurrency;
  for (let from = 1; from <= lastId; from += waveSize) {
    const pages = await Promise.all(
      Array.from(
        { length: Math.min(geometryConcurrency, Math.ceil((lastId - from + 1) / geometryPage)) },
        (_, offset) => {
          const start = from + offset * geometryPage;
          return loadRange(start, Math.min(lastId, start + geometryPage - 1));
        },
      ),
    );
    const writes = [];
    for (const page of pages) {
      for (const row of page) {
        const townId = row.properties?.TOWN_ID;
        const town = towns.get(townId);
        if (!town) continue;
        if (
          town.ids[town.recordCount] !== row.properties.OBJECTID ||
          !geometrySchema.safeParse(row.geometry).success
        )
          throw new Error(
            `Could not verify MassGIS parcel ${row.properties.OBJECTID} for town ${townId}.`,
          );
        town.recordCount++;
        const fy = row.properties.FY;
        if (Number.isInteger(fy) && fy >= 1900 && fy <= 2200) {
          town.fiscalYearMin = Math.min(town.fiscalYearMin ?? fy, fy);
          town.fiscalYearMax = Math.max(town.fiscalYearMax ?? fy, fy);
        }
        town.features.push(storedFeature(row));
        if (town.features.length === pageSize) writes.push(flush(townId, town));
      }
    }
    await Promise.all(writes);
    if ((from - 1) % (waveSize * 10) === 0)
      console.log(
        `Downloaded MassGIS geometry through record ${Math.min(from + waveSize - 1, lastId)} of ${lastId}.`,
      );
  }
  if ((await readSourceRevision(fetchSource)) !== sourceRevision)
    throw new Error(
      "MassGIS changed during the statewide download. Existing town maps remain active.",
    );
  for (const [townId, town] of towns) {
    if (town.recordCount !== town.ids.length || !town.recordCount)
      throw new Error(`MassGIS returned incomplete geometry for town ${townId}.`);
    if (town.features.length) await flush(townId, town);
    town.version = town.hash.digest("hex");
  }
  return towns;
}

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  const ids = townsForImport(process.env.PARCEL_SNAPSHOT_TOWNS || "all");
  const { SUPABASE_URL: url, SUPABASE_SERVICE_ROLE_KEY: key } = process.env;
  if (!dryRun && (!url || !key))
    throw new Error("Configure SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY or run with --dry-run.");
  const admin = dryRun
    ? null
    : createClient(url, key, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
  const sourceRevision = await readSourceRevision(fetch);
  let pending = ids;
  if (admin) {
    const { data, error } = await admin
      .from("town_parcel_snapshots")
      .select("town_id,source_revision");
    if (error)
      throw new Error("Could not read the snapshot index. Verify migration 0046 was applied.");
    const current = new Set(
      data.filter((row) => row.source_revision >= sourceRevision).map((row) => row.town_id),
    );
    pending = ids.filter((id) => !current.has(id));
    console.log(
      `${ids.length - pending.length} of ${ids.length} towns already have this MassGIS revision.`,
    );
    if (!pending.length) return;
  }
  console.log(`Reading the MassGIS parcel index for ${pending.length} towns.`);
  const index = await readStatewideParcelIndex(sourceRevision, pending);
  console.log("Verified the statewide parcel index. Downloading parcel geometry.");
  const stagingRoot = resolve(tmpdir());
  const directory = await mkdtemp(join(stagingRoot, "zerogrid-parcels-"));
  try {
    const snapshots = await stageStatewideSnapshots(
      index,
      sourceRevision,
      directory,
      fetch,
      process.env.PARCEL_SNAPSHOT_CACHE_DIR,
    );
    await publishSnapshots(snapshots);
  } finally {
    if (dirname(resolve(directory)) === stagingRoot)
      await rm(directory, { recursive: true, force: true });
  }

  async function publishSnapshots(snapshots) {
    const ordered = pending.toSorted((a, b) => Number(b === 347) - Number(a === 347));
    let next = 0;
    async function importTowns() {
      while (next < ordered.length) {
        const townId = ordered[next++];
        try {
          console.log(
            `Town ${townId}: ${await refreshTown(admin, townId, fetch, sourceRevision, snapshots.get(townId))}`,
          );
        } catch (error) {
          console.error(`Town ${townId}: ${error.message}`);
          process.exitCode = 1;
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(2, pending.length) }, importTowns));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
