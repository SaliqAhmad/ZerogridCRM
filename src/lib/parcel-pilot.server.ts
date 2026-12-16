import { decodeStartup } from "./parcel-startup";
import { outlineTiles, type OutlineTile } from "./parcel-vector";
import { parcelCells, overlaps } from "./parcel-cells";
import { gunzipSync } from "node:zlib";
import { booleanPointInPolygon } from "@turf/boolean-point-in-polygon";
import { getSupabaseAdmin } from "@/integrations/supabase/client.server";
import {
  normalizeParcelResponse,
  parcelBounds,
  type AddressSuggestion,
  type ParcelFeature,
  type ParcelQuery,
  type ParcelResult,
} from "./parcels";
import { makeParcelScope, normalizeStreet, propertyAddress } from "./parcel-scope";
import {
  STARTUP_FILE,
  startupCoverage,
  PARCEL_PILOT_TOWNS,
  PARCEL_POINT_CELL_DENSITY,
  TOWN_PARCEL_BUCKET,
  parcelPilotCells,
  parcelPilotPath,
  parcelPilotTownId,
  type ParcelPilotManifest,
  type ParcelPilotSearchEntry,
} from "./parcel-town-snapshot";

const bucket = () => getSupabaseAdmin().storage.from(TOWN_PARCEL_BUCKET);
const downloadPilotObject = (path: string) =>
  bucket().download(path, {}, { signal: AbortSignal.timeout(8_000) });
const manifests = new Map<
  number,
  { expires: number; result: Promise<ParcelPilotManifest | null> }
>();

export async function readParcelPilot(townId: number) {
  if (!Object.hasOwn(PARCEL_PILOT_TOWNS, townId)) return null;
  const cached = manifests.get(townId);
  if (cached && cached.expires > Date.now()) return cached.result;
  const result = (async () => {
    const [{ data, error }, snapshot] = await Promise.all([
      downloadPilotObject(parcelPilotPath(townId)),
      townId === 35
        ? getSupabaseAdmin()
            .from("town_parcel_snapshots")
            .select("published_at,version")
            .eq("town_id", townId)
            .maybeSingle()
        : null,
    ]);
    if (error || !data) return null;
    const manifest = JSON.parse(await data.text()) as ParcelPilotManifest;
    if (townId === 35) {
      if (snapshot?.error || !snapshot?.data) return null;
      if (manifest.baseVersion && snapshot.data.version !== manifest.baseVersion) return null;
      if (!(Date.parse(snapshot.data.published_at) <= Date.parse(manifest.publishedAt)))
        return null;
    }
    return /^[a-f0-9]{64}$/.test(manifest.version) && manifest.cells ? manifest : null;
  })().catch(() => null);
  manifests.set(townId, { expires: Date.now() + 60_000, result });
  return result;
}

const files = new Map<string, Promise<unknown>>();
async function readFile<T>(path: string, decode: (raw: unknown) => T): Promise<T> {
  let result = files.get(path);
  if (result) files.delete(path);
  else {
    result = (async () => {
      const { data, error } = await downloadPilotObject(path);
      if (error || !data) throw new Error("A stored property map file could not be loaded.");
      return decode(JSON.parse(gunzipSync(Buffer.from(await data.arrayBuffer())).toString()));
    })();
    void result.catch(() => {
      if (files.get(path) === result) files.delete(path);
    });
  }
  files.set(path, result);
  if (files.size > 48) files.delete(files.keys().next().value!);
  return result as Promise<T>;
}

export async function readParcelOutlines(townId: number, bounds: number[]): Promise<OutlineTile[]> {
  const manifest = await readParcelPilot(townId);
  if (!manifest?.outlineTiles) return [];
  const available = new Set(manifest.outlineTiles);
  const tiles = outlineTiles(bounds).filter((t) => available.has(t.key));
  return Promise.all(
    tiles.map(async ({ x, y, key }) => {
      const inline = manifest.startupOutlines?.[key];
      if (typeof inline === "string" && inline.length) return { x, y, pbf: inline };
      const pbf = await readFile(
        parcelPilotPath(townId, manifest.version, "outline-" + key),
        (raw) => {
          if (typeof raw !== "string" || raw.length > 512000)
            throw new Error("Invalid parcel tile.");
          return raw;
        },
      );
      return { x, y, pbf };
    }),
  );
}

async function readCells(
  townId: number,
  manifest: ParcelPilotManifest,
  cells: string[],
  point = false,
) {
  const counts = point && manifest.pointCells ? manifest.pointCells : manifest.cells;
  const prefix = point && manifest.pointCells ? "point-" : "";
  const paths = cells.flatMap((cell) =>
    Array.from({ length: counts[cell] ?? 0 }, (_, i) =>
      parcelPilotPath(townId, manifest.version, `${prefix}${cell}-${i}`),
    ),
  );
  // Dense Boston blocks span dozens of files. Refill each slot independently
  // while retaining source order for duplicate assessments across cell borders.
  const parts: ParcelFeature[][] = [];
  let next = 0;
  async function worker() {
    while (next < paths.length) {
      const index = next++;
      try {
        parts[index] = await readFile(
          paths[index]!,
          (raw) => normalizeParcelResponse(raw).collection.features,
        );
      } catch (error) {
        next = paths.length;
        throw error;
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(townId === 35 ? 12 : 8, paths.length) }, worker));
  const features = new Map<number, ParcelFeature>();
  for (const part of parts)
    for (const feature of part) features.set(feature.properties.objectId, feature);
  return [...features.values()];
}

const readSearch = (townId: number, manifest: ParcelPilotManifest) =>
  readFile(parcelPilotPath(townId, manifest.version, "search"), (raw) =>
    (raw as ParcelPilotSearchEntry[]).map(([address, street, cell, id]) => {
      const parsed = propertyAddress(address);
      return {
        address,
        street,
        cell,
        id,
        number: parsed?.number,
        addressStreet: parsed?.street,
        streetKey: normalizeStreet(street),
        addressKey: normalizeStreet(address),
      };
    }),
  );

function parcelResult(manifest: ParcelPilotManifest, features: ParcelFeature[]): ParcelResult {
  return {
    collection: { type: "FeatureCollection", features },
    retrievedAt: manifest.publishedAt,
    truncated: false,
  };
}

export async function snapshotPointWithFallback(
  readSnapshot: () => Promise<ParcelResult | null>,
  readLive: () => Promise<ParcelResult>,
): Promise<ParcelResult> {
  const snapshot = readSnapshot().then(
    (result) => (result?.collection.features.length ? result : null),
    () => null,
  );
  let timer: ReturnType<typeof setTimeout> | undefined;
  const early = await Promise.race([
    snapshot,
    new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), 25);
    }),
  ]).finally(() => clearTimeout(timer));
  if (early) return early;
  // Give a warm snapshot priority and avoid a long wait on a cold storage request.
  const live = readLive();
  return Promise.any([
    snapshot.then((result) => {
      if (!result) throw new Error("No snapshot match");
      return result;
    }),
    live,
  ]).catch(() => live);
}

export async function queryParcelPilot(
  townId: number,
  query: ParcelQuery,
  fullAssessments = false,
  snapshotVersion?: string,
  reuse?: { knownVersion?: string | undefined; cached?: number[] | undefined },
) {
  const manifest = await readParcelPilot(townId);
  if (!manifest || (snapshotVersion && manifest.version !== snapshotVersion)) return null;
  if (query.mode === "viewport") {
    // Only trust coverage against the currently published manifest. A new version
    // returns the whole grid in this same response so the client never mixes revisions.
    const grid = reuse && fullAssessments ? parcelCells(query.bounds) : [];
    const cached = new Set(reuse?.knownVersion === manifest.version ? reuse.cached : []);
    const areas = grid.length ? grid.filter((_, i) => !cached.has(i)) : [query.bounds];
    const available =
      manifest.displayCells && !fullAssessments ? new Set(manifest.displayCells) : null;
    const coverage = fullAssessments && reuse && areas.length ? startupCoverage(townId) : null;
    const startup =
      coverage &&
      areas.every(
        ([w, s, e, n]) =>
          w >= coverage[0] && s >= coverage[1] && e <= coverage[2] && n <= coverage[3],
      )
        ? await readFile(parcelPilotPath(townId, manifest.version, STARTUP_FILE), (raw) =>
            decodeStartup(raw, townId, manifest.version),
          ).catch(() => null)
        : null;
    const rows =
      startup ??
      (available
        ? (
            await Promise.all(
              parcelPilotCells(query.bounds, 400)
                .filter((cell) => available.has(cell))
                .map((cell) =>
                  readFile(parcelPilotPath(townId, manifest.version, `display-${cell}`), (raw) =>
                    (raw as unknown[]).flatMap(
                      (part) => normalizeParcelResponse(part).collection.features,
                    ),
                  ),
                ),
            )
          ).flat()
        : await readCells(townId, manifest, [
            ...new Set(areas.flatMap((area) => parcelPilotCells(area))),
          ]));
    const seen = new Set<number>();
    const visible = rows.filter((feature) => {
      if (query.category !== "all" && feature.properties.category !== query.category) return false;
      const id = feature.properties.objectId;
      if (seen.has(id)) return false;
      seen.add(id);
      const box = parcelBounds(feature);
      return areas.some((area) => overlaps(box, area));
    });
    const result = parcelResult(manifest, visible);
    return grid.length ? { ...result, snapshotVersion: manifest.version } : result;
  }
  if (query.mode === "point") {
    const { longitude, latitude } = query;
    const rows = await readCells(
      townId,
      manifest,
      parcelPilotCells(
        [longitude, latitude, longitude, latitude],
        manifest.pointCells ? PARCEL_POINT_CELL_DENSITY : undefined,
      ),
      true,
    );
    return parcelResult(
      manifest,
      rows.filter((feature) => booleanPointInPolygon([longitude, latitude], feature)),
    );
  }
  if (query.mode === "detail" || query.mode === "property") {
    const entry = (await readSearch(townId, manifest)).find(({ id }) => id === query.objectId);
    if (!entry) return null;
    const rows = await readCells(townId, manifest, [entry.cell]);
    const matched = rows.find(
      ({ properties }) =>
        properties.objectId === query.objectId &&
        (query.mode === "detail" || properties.footprint === query.expectedFootprint),
    );
    if (!matched) return null;
    if (query.mode === "detail") return parcelResult(manifest, [matched]);
    const result = parcelResult(
      manifest,
      rows.filter(({ properties }) => properties.footprint === query.expectedFootprint),
    );
    return {
      ...result,
      scope: makeParcelScope(
        "address",
        matched.properties.address || matched.properties.mapId,
        result.collection,
      ),
    };
  }
  if (query.mode !== "search" || query.field !== "address") return null;
  const index = await readSearch(townId, manifest);
  const address = propertyAddress(query.term);
  const street = address?.street ?? normalizeStreet(query.term);
  const matches = index.filter(({ number, addressStreet, streetKey }) =>
    address
      ? number === address.number && addressStreet === street
      : streetKey === street || addressStreet === street,
  );
  if (!matches.length)
    return { ...parcelResult(manifest, []), notice: "No matching property in the monthly map." };
  const ids = new Set(matches.map(({ id }) => id));
  const rows = await readCells(townId, manifest, [...new Set(matches.map(({ cell }) => cell))]);
  const matched = rows.filter((feature) => ids.has(feature.properties.objectId));
  const footprints = new Set(matched.map(({ properties }) => properties.footprint));
  const result = parcelResult(
    manifest,
    address ? rows.filter((f) => footprints.has(f.properties.footprint)) : matched,
  );
  if (address && footprints.size > 1) return { ...result, requiresParcelChoice: true };
  if (!matched.length) return result;
  const label = `${query.term.split(",")[0]!.trim()}, ${PARCEL_PILOT_TOWNS[townId as keyof typeof PARCEL_PILOT_TOWNS]}`;
  return {
    ...result,
    scope: makeParcelScope(address ? "address" : "street", label, result.collection),
  };
}

export async function suggestParcelPilot(
  town: string,
  text: string,
): Promise<AddressSuggestion[] | null> {
  const parts = text.split(",");
  const townId = parcelPilotTownId(parts[1]?.trim() || town);
  if (!townId) return null;
  const manifest = await readParcelPilot(townId);
  if (!manifest) return null;
  const index = await readSearch(townId, manifest);
  const term = normalizeStreet(parts[0]!);
  const numeric = /^\d/.test(term);
  const found = new Map<string, string>();
  for (const entry of index) {
    const label = numeric ? entry.address : entry.street || entry.addressStreet || "";
    const normalized = numeric ? entry.addressKey : entry.streetKey || entry.addressStreet || "";
    if (!normalized.startsWith(term) || found.has(normalized)) continue;
    found.set(normalized, label);
    if (found.size === 6) break;
  }
  return [...found.values()].map((label) => ({
    text: `${label}, ${PARCEL_PILOT_TOWNS[townId]}, MA`,
    magicKey: `monthly-parcels:${label}`,
  }));
}
