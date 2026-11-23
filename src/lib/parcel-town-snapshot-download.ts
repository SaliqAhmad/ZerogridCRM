import {
  normalizeParcelResponse,
  parcelDisplayCollection,
  type ParcelCategory,
  type ParcelCollection,
  type ParcelFeature,
} from "./parcels";
import type { TownParcelSnapshot } from "./parcel-town-snapshot";

export function townSnapshotNetworkOptions(
  connection = typeof navigator === "undefined"
    ? undefined
    : (
        navigator as Navigator & {
          connection?: { saveData?: boolean; effectiveType?: string };
        }
      ).connection,
) {
  const fast = connection?.effectiveType === "4g";
  const constrained = connection?.saveData || (connection?.effectiveType !== undefined && !fast);
  return {
    prefetch: !constrained && (fast || !connection),
    batchSize: constrained ? 2 : 6,
  };
}

export function mergeTownViewportParcels(
  stored: ParcelCollection,
  viewport: ParcelFeature[],
  townId: number,
  category: ParcelCategory,
): ParcelCollection {
  const nearby = parcelDisplayCollection({
    type: "FeatureCollection",
    features: viewport.filter(
      ({ properties }) =>
        properties.townId === townId && (category === "all" || properties.category === category),
    ),
  });
  if (!nearby.features.length) return stored;
  const storedFootprints = new Set(stored.features.map(({ properties }) => properties.footprint));
  const additional = nearby.features.filter(
    ({ properties }) => !storedFootprints.has(properties.footprint),
  );
  return additional.length
    ? { type: "FeatureCollection", features: [...stored.features, ...additional] }
    : stored;
}

export async function readTownSnapshotPages(
  snapshot: TownParcelSnapshot,
  offset: number,
  signal: AbortSignal,
  batchSize = 4,
  firstPageOnly = true,
) {
  // Draw the first file on its own, then use the available parallelism for the rest.
  const urls = snapshot.urls.slice(
    offset,
    offset + (offset === 0 && firstPageOnly ? 1 : batchSize),
  );
  const pages = await Promise.all(
    urls.map(async (url) => {
      const response = await fetch(url, { signal, referrerPolicy: "no-referrer" });
      if (!response.ok || !response.body) throw new Error("Could not load the stored town map.");
      const stream = response.body.pipeThrough(new DecompressionStream("gzip"));
      const result = normalizeParcelResponse(await new Response(stream).json());
      if (result.truncated || !result.collection.features.length)
        throw new Error("A stored town map file is incomplete.");
      return result.collection.features;
    }),
  );
  const end = offset + urls.length;
  return { features: pages.flat(), next: end < snapshot.urls.length ? end : null };
}
