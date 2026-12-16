import type { OutlineTile } from "@/lib/parcel-vector";
import type { getNearbyParcels } from "@/lib/parcels.functions";
import type { MapBounds } from "@/lib/parcel-map-view";
import { parcelBounds, type ParcelFeature, type ParcelResult } from "@/lib/parcels";
import { PARCEL_PILOT_TOWNS } from "@/lib/parcel-town-snapshot";
import { parcelCells, overlaps, wholeCell } from "@/lib/parcel-cells";
import { packViewport, unpackViewport } from "@/lib/parcel-viewport";
import { parcelStorage, validDiskCell, type CellStorage, type DiskCell } from "./parcel-storage";

type Scope = { orgId: string; userId: string; townId: number };
type Read = (...args: Parameters<typeof getNearbyParcels>) => ReturnType<typeof getNearbyParcels>;
type Cell = { version: string; features: ParcelFeature[]; checked: number; retrievedAt: string };
const TTL = 5 * 60_000;
const space = ({ orgId, userId, townId }: Scope) => JSON.stringify([orgId, userId, townId]);

function restore(row: unknown, key: string): Cell | undefined {
  if (!validDiskCell(row, key)) return;
  try {
    const result = unpackViewport(row.payload);
    if (!result.snapshotVersion?.match(/^[0-9a-f]{64}$/) || result.truncated) return;
    const features = result.collection.features;
    for (const feature of features)
      if (
        !Number.isSafeInteger(feature.properties.objectId) ||
        !parcelBounds(feature).every(Number.isFinite)
      )
        return;
    // Disk entries must pass the current server membership and version check.
    return {
      version: result.snapshotVersion,
      features,
      checked: 0,
      retrievedAt: result.retrievedAt,
    };
  } catch {
    return;
  }
}

function persist(key: string, cell: Cell): DiskCell {
  const features = cell.features.map(({ properties, geometry, id, type }) => {
    const facts = { ...properties, owner: "", mailingAddress: "" };
    delete facts.savedAssessment;
    return { id, type, geometry, properties: facts };
  });
  return {
    key,
    saved: Date.now(),
    payload: packViewport({
      collection: { type: "FeatureCollection", features },
      snapshotVersion: cell.version,
      retrievedAt: cell.retrievedAt,
      truncated: false,
    }),
  };
}

export function createParcelCache(disk: CellStorage = parcelStorage) {
  const memory = new Map<string, Cell>();
  const versions = new Map<string, string>();
  function remember(key: string, cell: Cell) {
    memory.delete(key);
    memory.set(key, cell);
    if (memory.size > 160) memory.delete(memory.keys().next().value!);
  }
  async function load(
    scope: Scope,
    bounds: MapBounds,
    read: Read,
    signal: AbortSignal,
    preload = false,
    onOutlines?: (tiles: OutlineTile[]) => void,
  ): Promise<ParcelResult> {
    const { orgId, townId } = scope;
    const grid = Object.hasOwn(PARCEL_PILOT_TOWNS, townId) ? parcelCells(bounds) : [];
    const base = { orgId, townId, bounds, ...(preload ? { preload: true } : {}) };
    if (!grid.length) {
      const raw = await read({ data: base, signal });
      return unpackViewport(typeof raw === "string" ? raw : await raw.viewport);
    }
    const prefix = space(scope);
    const keys = grid.map((cell) => prefix + ":" + cell.join(","));
    const cells = keys.map(
      (key, i) => memory.get(key) ?? memory.get(prefix + ":" + wholeCell(grid[i]!).join(",")),
    );
    const missing = keys.filter((_, i) => !cells[i]);
    if (missing.length && (typeof indexedDB !== "undefined" || disk !== parcelStorage)) {
      const rows = await Promise.race([
        disk.read(missing).catch(() => []),
        new Promise<never[]>((resolve) => setTimeout(() => resolve([]), 80)),
      ]);
      let cursor = 0;
      for (const [i, key] of keys.entries()) if (!cells[i]) cells[i] = restore(rows[cursor++], key);
    }
    signal.throwIfAborted();
    const knownVersion = versions.get(prefix) ?? cells.find(Boolean)?.version;
    const cached = cells.flatMap((cell, i) => (cell && cell.version === knownVersion ? [i] : []));
    const fresh =
      cached.length === grid.length &&
      cells.every((cell) => cell && cell.checked > 0 && Date.now() - cell.checked < TTL);
    if (!fresh) {
      const response = await read({
        data: {
          ...base,
          ...(cached.length
            ? { knownVersion: knownVersion!, cached }
            : onOutlines && !preload
              ? { outlines: true }
              : {}),
        },
        signal,
      });
      let done = false;
      if (typeof response !== "string") {
        void response.outlines
          .then((tiles) => {
            if (!signal.aborted && !done && tiles.length) onOutlines?.(tiles);
          })
          .catch(() => {});
      }
      const payload =
        typeof response === "string"
          ? response
          : await response.viewport.finally(() => {
              done = true;
            });
      signal.throwIfAborted();
      const result = unpackViewport(payload);
      const version = result.snapshotVersion;
      if (!version || result.truncated) return result;
      versions.set(prefix, version);
      const rows = result.collection.features.map((feature) => ({
        feature,
        box: parcelBounds(feature),
      }));
      const writes: DiskCell[] = [];
      for (const [i, key] of keys.entries()) {
        const prior = cells[i];
        const reuse = prior?.version === version;
        const features = reuse
          ? prior.features
          : rows.filter((row) => overlaps(row.box, grid[i]!)).map((row) => row.feature);
        const cell = { features, version, retrievedAt: result.retrievedAt, checked: Date.now() };
        cells[i] = cell;
        remember(key, cell);
        if (!reuse) {
          const entry = persist(key, cell);
          if (entry.payload.length <= 96_000) writes.push(entry);
        }
      }
      void disk.write(writes).catch(() => {});
    }
    const unique = new Map<number, ParcelFeature>();
    for (const cell of cells)
      for (const feature of cell!.features) {
        if (!unique.has(feature.properties.objectId) && overlaps(bounds, parcelBounds(feature)))
          unique.set(feature.properties.objectId, feature);
      }
    return {
      collection: { type: "FeatureCollection", features: [...unique.values()] },
      truncated: false,
      snapshotVersion: cells[0]!.version,
      retrievedAt: cells[0]!.retrievedAt,
    };
  }
  return { load, version: (scope: Scope) => versions.get(space(scope)) };
}

export const parcelCache = createParcelCache();
