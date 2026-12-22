import { statewidePath, type GridCell } from "./statewide-overview";
import { catalogStreetName, normalizeStreet, makeParcelScope } from "./parcel-scope";
import { getSupabaseAdmin } from "@/integrations/supabase/client.server";
import { promisify } from "node:util";
import { gunzip } from "node:zlib";
import { exactPropertyAddress } from "./exact-property-address";
import {
  normalizeParcelResponse,
  PROPERTY_CARD_PAGE_SIZE,
  type PropertyCardPage,
  type ParcelFeature,
} from "./parcels";
import { townMapOverviewPath, townMapParcel, type TownMapParcel } from "./town-map-overview";
import {
  catalogPreviewPath,
  readCatalogPreview,
  propertyCatalogPage,
  propertyCatalogPath,
  propertyCatalogRows,
  type PropertyCatalogRow,
} from "./property-card-catalog";
import {
  TOWN_PARCEL_BUCKET,
  townParcelChunkPath,
  type TownParcelSnapshot,
} from "./parcel-town-snapshot";

const unzip = promisify(gunzip);
type TownVersion = { version: string; chunk_count: number; record_count: number };
const townVersions = new Map<number, { expires: number; value: Promise<TownVersion | null> }>();
const catalogs = new Map<string, Promise<ReturnType<typeof propertyCatalogRows.parse> | null>>();
// Key by the cached snapshot itself so refreshes and eviction also retire the index.
const assessmentIndexes = new WeakMap<
  PropertyCatalogRow[],
  Map<string, PropertyCatalogRow | null>
>();
const mapOverviews = new Map<string, Promise<TownMapParcel[]>>();
const parcelChunks = new Map<string, Promise<ReturnType<typeof normalizeParcelResponse> | null>>();

function storedTownVersion(townId: number) {
  const cached = townVersions.get(townId);
  if (cached && cached.expires > Date.now()) return cached.value;
  const value = (async () => {
    const { data, error } = await getSupabaseAdmin()
      .from("town_parcel_snapshots")
      .select("version,chunk_count,record_count")
      .eq("town_id", townId)
      .maybeSingle();
    if (error?.code === "42P01" || error?.code === "PGRST205") return null;
    if (error) throw new Error("Could not read the saved parcel catalog.");
    return data as TownVersion | null;
  })();
  townVersions.set(townId, { expires: Date.now() + 60_000, value });
  void value.catch(() => {
    if (townVersions.get(townId)?.value === value) townVersions.delete(townId);
  });
  return value;
}

async function storedJson(path: string) {
  const { data, error } = await getSupabaseAdmin().storage.from(TOWN_PARCEL_BUCKET).download(path);
  if (error) {
    const status =
      ("statusCode" in error ? error.statusCode : null) ??
      ("status" in error ? error.status : null);
    if (String(status) === "404" || /object not found|not_found/i.test(error.message)) return null;
    throw new Error("Could not read the saved parcel files.");
  }
  if (!data) return null;
  const raw = await unzip(Buffer.from(await data.arrayBuffer()));
  return JSON.parse(raw.toString("utf8")) as unknown;
}

let regional: { expires: number; value: Promise<GridCell[] | null> } | undefined;

export function readStatewideOverview() {
  if (regional && regional.expires > Date.now()) return regional.value;
  const value = (async () => {
    const { data, error } = await getSupabaseAdmin()
      .from("town_parcel_snapshots")
      .select("town_id,version,record_count");
    if (error || !data || data.length !== 351) return null;
    const cells = await storedJson(await statewidePath(data));
    if (
      !Array.isArray(cells) ||
      !cells.length ||
      !cells.every(
        (c) => Array.isArray(c) && c.length === 3 && c.every(Number.isSafeInteger) && c[2] > 0,
      )
    )
      return null;
    return cells as GridCell[];
  })();
  regional = { expires: Date.now() + 60_000, value };
  return value;
}

class MissingCompactOverview extends Error {}

export async function readTownMapOverview(townId: number, compactOnly = false) {
  const town = await storedTownVersion(townId);
  if (!town) return null;
  const path = townMapOverviewPath(townId, town.version);
  const cacheKey = compactOnly ? "compact:" + path : path;
  let overview = mapOverviews.get(cacheKey) ?? mapOverviews.get(path);
  if (!overview) {
    overview = (async () => {
      const compact = await storedJson(path);
      if (Array.isArray(compact)) return compact as TownMapParcel[];
      // Background pans must never fan out into a full town download.
      if (compactOnly) throw new MissingCompactOverview();
      const points: TownMapParcel[] = [];
      for (let start = 0; start < town.chunk_count; start += 8) {
        const pages = await Promise.all(
          Array.from({ length: Math.min(8, town.chunk_count - start) }, (_, i) =>
            storedJson(townParcelChunkPath(townId, town.version, start + i)),
          ),
        );
        if (pages.some((page) => !page)) throw new Error("The saved town map is incomplete.");
        for (const page of pages)
          for (const feature of normalizeParcelResponse(page).collection.features) {
            const point = townMapParcel(feature);
            if (point) points.push(point);
          }
      }
      return points;
    })();
    if (mapOverviews.size >= 4) mapOverviews.delete(mapOverviews.keys().next().value!);
    mapOverviews.set(cacheKey, overview);
    void overview.catch(() => {
      if (mapOverviews.get(cacheKey) === overview) mapOverviews.delete(cacheKey);
    });
  }
  const points = await overview.catch((error) => {
    if (error instanceof MissingCompactOverview) return null;
    throw error;
  });
  if (!points) return null;
  return { points, complete: points.length === town.record_count };
}

export async function readStoredPropertyCatalog(townId: number) {
  const town = await storedTownVersion(townId);
  if (!town) return null;
  const path = propertyCatalogPath(townId, town.version);
  let pending = catalogs.get(path);
  if (!pending) {
    if (catalogs.size >= 5) catalogs.delete(catalogs.keys().next().value!);
    pending = storedJson(path).then((raw) =>
      raw === null ? null : propertyCatalogRows.parse(raw),
    );
    catalogs.set(path, pending);
    const lookup = pending;
    const forget = () => {
      if (catalogs.get(path) === lookup) catalogs.delete(path);
    };
    void pending.then((rows) => {
      if (!rows) forget();
    }, forget);
  }
  const rows = await pending;
  if (!rows) return null;
  return { version: town.version, rows };
}

export async function readStoredExactProperty(townId: number, text: string) {
  return (await readStoredExactPropertyMatch(townId, text))?.feature ?? null;
}

export async function readStoredExactPropertyMatch(townId: number, text: string) {
  const catalog = await readStoredPropertyCatalog(townId);
  if (!catalog) return null;
  const match = exactPropertyAddress(catalog.rows, text);
  if (!match) return null;
  return readCatalogAssessmentMatch(townId, catalog.version, match);
}

export async function readStoredAssessmentByKey(townId: number, key: string, objectId?: number) {
  const catalog = await readStoredPropertyCatalog(townId);
  if (!catalog) return null;
  let index = assessmentIndexes.get(catalog.rows);
  if (!index) {
    index = new Map();
    for (const row of catalog.rows) {
      const parcelKey = row[1];
      if (parcelKey) index.set(parcelKey, index.has(parcelKey) ? null : row);
    }
    assessmentIndexes.set(catalog.rows, index);
  }
  const unique = index.get(key);
  // An ambiguous assessment still requires the exact source object ID.
  const match =
    unique === null && objectId !== undefined
      ? catalog.rows.find((row) => row[1] === key && row[0] === objectId)
      : unique;
  return match ? readCatalogAssessmentMatch(townId, catalog.version, match) : null;
}

async function readCatalogAssessmentMatch(
  townId: number,
  version: string,
  [objectId, expectedKey, , , , , chunk]: ReturnType<typeof propertyCatalogRows.parse>[number],
) {
  const feature = await readStoredCardParcel(townId, version, chunk, objectId);
  return feature && feature.properties.key === expectedKey ? { feature, version, chunk } : null;
}

// Versioned first pages contain only public property catalog rows. Never cache CRM data.
const previews = new Map<string, Promise<PropertyCatalogRow[] | null>>();
async function firstResidentialPage(townId: number) {
  const town = await storedTownVersion(townId);
  if (!town || catalogs.has(propertyCatalogPath(townId, town.version))) return null;
  const path = catalogPreviewPath(townId, town.version, PROPERTY_CARD_PAGE_SIZE);
  let pending = previews.get(path);
  if (!pending) {
    pending = storedJson(path)
      .then((raw) => readCatalogPreview(raw, townId, town.version, PROPERTY_CARD_PAGE_SIZE))
      .catch(() => null);
    if (previews.size >= 64) previews.delete(previews.keys().next().value!);
    previews.set(path, pending);
  }
  const rows = await pending;
  if (!rows || rows.some((row) => row[6] >= town.chunk_count)) {
    if (previews.get(path) === pending) previews.delete(path);
    return null;
  }
  return { rows, version: town.version };
}

export async function readStoredPropertyCardPage(
  townId: number,
  text: string,
  offset: number,
  residentialOnly = false,
): Promise<PropertyCardPage | null> {
  const preview =
    residentialOnly && offset === 0 && !text.trim() ? await firstResidentialPage(townId) : null;
  const catalog = preview ?? (await readStoredPropertyCatalog(townId));
  if (!catalog) return null;
  const { version, rows } = catalog;
  const { page, next } = propertyCatalogPage(
    rows,
    text,
    offset,
    PROPERTY_CARD_PAGE_SIZE,
    residentialOnly,
  );
  const cards = page.map(([objectId, key, address, , useDescription, category, chunk]) => ({
    properties: { objectId, key, address, useDescription, category },
    snapshot: { version, chunk },
  }));
  return { cards, next };
}

export async function readStoredCardParcel(
  townId: number,
  version: string,
  chunk: number,
  objectId: number,
) {
  const path = townParcelChunkPath(townId, version, chunk);
  let pending = parcelChunks.get(path);
  if (!pending) {
    if (parcelChunks.size >= 8) parcelChunks.delete(parcelChunks.keys().next().value!);
    pending = storedJson(path).then((raw) => (raw === null ? null : normalizeParcelResponse(raw)));
    parcelChunks.set(path, pending);
    const lookup = pending;
    const forget = () => {
      if (parcelChunks.get(path) === lookup) parcelChunks.delete(path);
    };
    void pending.then((page) => {
      if (!page) forget();
    }, forget);
  }
  const page = await pending;
  return (
    page?.collection.features.find(
      ({ properties }) => properties.townId === townId && properties.objectId === objectId,
    ) ?? null
  );
}

export async function readTownParcelSnapshot(townId: number): Promise<TownParcelSnapshot | null> {
  const admin = getSupabaseAdmin();
  const { data, error } = await admin
    .from("town_parcel_snapshots")
    .select(
      "version,chunk_count,record_count,published_at,checked_at,fiscal_year_min,fiscal_year_max",
    )
    .eq("town_id", townId)
    .maybeSingle();
  if (error?.code === "42P01" || error?.code === "PGRST205") return null;
  if (error) throw new Error("Could not read the stored town map.");
  if (!data) return null;

  const paths = Array.from({ length: data.chunk_count }, (_, index) =>
    townParcelChunkPath(townId, data.version, index),
  );
  const { data: signed, error: signingError } = await admin.storage
    .from(TOWN_PARCEL_BUCKET)
    .createSignedUrls(paths, 6 * 60 * 60);
  if (signingError || !signed) throw new Error("Could not open the stored town map.");
  const urlsByPath = new Map(signed.map(({ path, signedUrl }) => [path, signedUrl]));
  const urls = paths.map((path) => urlsByPath.get(path));
  if (urls.some((url) => !url)) throw new Error("The stored town map is incomplete.");
  return {
    version: data.version,
    urls: urls as string[],
    recordCount: data.record_count,
    publishedAt: data.published_at,
    checkedAt: data.checked_at,
    fiscalYearMin: data.fiscal_year_min,
    fiscalYearMax: data.fiscal_year_max,
  };
}

// Cache only public assessments for the lifetime of this catalog version.
// Assignment ownership and eligibility are checked again on every request.
const streetNames = new WeakMap<PropertyCatalogRow[], Set<string>>();
const streets = new WeakMap<PropertyCatalogRow[], Map<string, PropertyCatalogRow[]>>();

async function loadStreetRows(townId: number, version: string, rows: PropertyCatalogRow[]) {
  // One download per chunk even when neighboring addresses span many files.
  const chunks = new Map<number, PropertyCatalogRow[]>();
  for (const row of rows) {
    const group = chunks.get(row[6]) ?? [];
    group.push(row);
    chunks.set(row[6], group);
  }
  const groups = [...chunks.values()];
  const found = new Map<number, ParcelFeature>();
  let next = 0;
  async function worker() {
    while (next < groups.length) {
      const group = groups[next++]!;
      const read = () =>
        Promise.all(group.map((row) => readCatalogAssessmentMatch(townId, version, row)));
      const matches = await read().catch(read);
      for (const match of matches) {
        if (!match) throw new Error("Saved street data is incomplete. Retry loading the street.");
        found.set(match.feature.properties.objectId, match.feature);
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(10, groups.length) }, worker));
  return rows.map((row) => found.get(row[0])!);
}

async function streetRows(townId: number, source: string | number) {
  const catalog = await readStoredPropertyCatalog(townId);
  if (!catalog) return null;
  const text =
    typeof source === "number" ? catalog.rows.find((row) => row[0] === source)?.[3] : source;
  if (!text) return null;
  let recorded = streetNames.get(catalog.rows);
  if (!recorded) {
    recorded = new Set(catalog.rows.map((row) => normalizeStreet(row[3])));
    streetNames.set(catalog.rows, recorded);
  }
  const street =
    typeof source === "number" ? catalogStreetName(text, recorded) : normalizeStreet(text);
  if (!street) return null;
  let cache = streets.get(catalog.rows);
  if (!cache) {
    cache = new Map();
    streets.set(catalog.rows, cache);
  }
  let rows = cache.get(street);
  if (!rows) {
    rows = catalog.rows.filter((row) => catalogStreetName(row[3], recorded) === street);
    if (!rows.length) return null;
    if (cache.size >= 8) cache.delete(cache.keys().next().value!);
    cache.set(street, rows);
  }
  return { street, rows, version: catalog.version };
}

// The published catalog contains the same uses and keys as the town chunks.
// Verify the selected parcel now, then hydrate only new prospects on confirmation.
export async function readStoredStreetAssessments(townId: number, source: string | number) {
  const match = await streetRows(townId, source);
  if (!match) return null;
  const { street, rows, version } = match;
  const anchor = typeof source === "number" ? rows.find((row) => row[0] === source) : undefined;
  const selected = anchor
    ? (await readCatalogAssessmentMatch(townId, version, anchor))?.feature.properties
    : undefined;
  if (typeof source === "number" && !selected) return null;
  const features = rows.map(([objectId, key, address, , useDescription, category]) => ({
    properties: {
      objectId,
      key,
      address,
      useDescription,
      category,
      units: null as number | null,
    },
  }));
  return {
    street,
    selected,
    collection: { features },
    truncated: false,
    async snapshots(ids: Set<number>) {
      const parcels = await loadStreetRows(
        townId,
        version,
        rows.filter((row) => ids.has(row[0])),
      );
      return new Map(parcels.map((p) => [p.properties.objectId, p]));
    },
  };
}

export async function readStoredStreet(townId: number, text: string) {
  const result = await streetRows(townId, text);
  if (!result) return null;
  const { street, rows, version } = result;
  const features = await loadStreetRows(townId, version, rows);
  const collection = { type: "FeatureCollection" as const, features };
  return {
    collection,
    townId,
    truncated: false,
    retrievedAt: new Date().toISOString(),
    scope: makeParcelScope(
      "street",
      `${street}, ${collection.features[0]!.properties.town}`,
      collection,
    ),
    notice:
      "Showing properties from the saved street catalog. Select markers or use the lasso to assign them.",
  };
}
