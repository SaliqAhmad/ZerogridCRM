import { expect, it, vi } from "vitest";
import { parcelCells, adjacentStrip, preloadBounds } from "./parcel-cells";
import { createParcelCache } from "@/components/app/property-explorer/parcel-cache";
import { normalizeParcelResponse } from "./parcels";
import { packViewport } from "./parcel-viewport";
import type { MapBounds } from "./parcel-map-view";

const bounds: MapBounds = [-71.31, 42.63, -71.306, 42.632];
const shifted: MapBounds = [-71.308, 42.63, -71.304, 42.632];
const version = "1".repeat(64);
const result = normalizeParcelResponse({
  type: "FeatureCollection",
  features: [1, 2].map((id) => ({
    properties: {
      OBJECTID: id,
      TOWN_ID: 160,
      LOC_ID: "shared",
      PROP_ID: String(id),
      USE_CODE: "101",
      OWNER1: "Private owner",
      OWN_ADDR: "Private mailing",
    },
    type: "Feature",
    geometry: {
      type: "Polygon",
      coordinates: [
        [
          [-71.309, 42.631],
          [-71.307, 42.631],
          [-71.307, 42.6305],
          [-71.309, 42.631],
        ],
      ],
    },
  })),
});
const payload = packViewport({ ...result, snapshotVersion: version });
const scope = { orgId: "org", userId: "alice", townId: 160 };
const signal = new AbortController().signal;
it("tiles boundaries consistently and preloads a single adjacent strip", () => {
  const cells = parcelCells(bounds);
  expect(cells).toHaveLength(2);
  expect(cells[1]).toEqual(parcelCells(shifted)[0]);
  expect(adjacentStrip(bounds, "east")).toEqual([-71.306, 42.63, -71.304, 42.632]);
  expect(parcelCells([-71.32, 42.61, -71.24, 42.69])).toEqual([]);
});
it("reuses overlapping cells, deduplicates shapes by object ID, isolates users, and rechecks version", async () => {
  const read = vi.fn().mockResolvedValue(payload);
  const cache = createParcelCache();
  const first = await cache.load(scope, bounds, read, signal);
  expect(first.collection.features).toHaveLength(2);
  await cache.load(scope, [-71.309, 42.6305, -71.307, 42.6315], read, signal);
  expect(read).toHaveBeenCalledTimes(1);
  await cache.load(scope, shifted, read, signal);
  expect(read.mock.calls[1]![0].data).toMatchObject({ knownVersion: version, cached: [0] });
  await cache.load({ ...scope, userId: "bob" }, bounds, read, signal);
  expect(read.mock.calls[2]![0].data.cached).toBeUndefined();
  read.mockResolvedValue(
    packViewport({
      ...result,
      snapshotVersion: "2".repeat(64),
      collection: { type: "FeatureCollection", features: [] },
    }),
  );
  expect(
    (await cache.load(scope, [-71.312, 42.63, -71.308, 42.632], read, signal)).collection.features,
  ).toHaveLength(0);
});
it("does not cache incomplete or live responses", async () => {
  const read = vi
    .fn()
    .mockResolvedValueOnce(packViewport({ ...result, truncated: true, snapshotVersion: version }))
    .mockResolvedValue(packViewport(result));
  const cache = createParcelCache();
  for (let i = 0; i < 3; i++) await cache.load(scope, bounds, read, signal);
  expect(read).toHaveBeenCalledTimes(3);
});

it("redacts persistent rows and requires an authorized version check after reload", async () => {
  const saved = new Map<string, unknown>();
  const disk = {
    read: async (keys: string[]) => keys.map((key) => saved.get(key)),
    write: async (rows: { key: string }[]) => {
      for (const row of rows) saved.set(row.key, row);
    },
  };
  const read = vi
    .fn()
    .mockResolvedValueOnce(payload)
    .mockResolvedValue(
      packViewport({
        ...result,
        snapshotVersion: version,
        collection: { type: "FeatureCollection", features: [] },
      }),
    );
  await createParcelCache(disk).load(scope, bounds, read, signal);
  expect(saved.size).toBe(2);
  expect(JSON.stringify([...saved.values()])).not.toContain("Private");
  const reloaded = await createParcelCache(disk).load(scope, bounds, read, signal);
  expect(read.mock.calls[1]![0].data).toMatchObject({ knownVersion: version, cached: [0, 1] });
  expect(reloaded.collection.features).toHaveLength(2);
  read.mockRejectedValueOnce(new Error("denied"));
  await expect(createParcelCache(disk).load(scope, bounds, read, signal)).rejects.toThrow("denied");
});
it("works when browser storage is unavailable and does not commit aborted reads", async () => {
  const disk = {
    read: async () => {
      throw Error("denied");
    },
    write: async () => {
      throw Error("full");
    },
  };
  const cache = createParcelCache(disk);
  const cancelled = new AbortController();
  const read = vi
    .fn()
    .mockImplementationOnce(async () => {
      cancelled.abort();
      return payload;
    })
    .mockResolvedValue(payload);
  await expect(cache.load(scope, bounds, read, cancelled.signal)).rejects.toThrow();
  expect((await cache.load(scope, bounds, read, signal)).collection.features).toHaveLength(2);
  expect(read).toHaveBeenCalledTimes(2);
});

it("preloads only a short strip in the direction of movement within town bounds", () => {
  expect(preloadBounds(bounds, shifted, [-71.32, 42.62, -71.3, 42.64])).toEqual([
    -71.304, 42.63, -71.302, 42.632,
  ]);
  expect(preloadBounds(bounds, shifted, shifted)).toBeNull();
  expect(preloadBounds(bounds, bounds, shifted)).toBeNull();
});

it("does not download outside the requested pan buffer or treat partial edge cells as complete", async () => {
  const edge: MapBounds = [-71.309, 42.6305, -71.307, 42.6315];
  const slices = parcelCells(edge);
  expect(slices[0]!.slice(0, 2)).toEqual(edge.slice(0, 2));
  expect(slices.at(-1)!.slice(2)).toEqual(edge.slice(2));
  const cache = createParcelCache();
  const read = vi.fn().mockResolvedValue(payload);
  await cache.load(scope, edge, read, signal);
  await cache.load(scope, bounds, read, signal);
  expect(read).toHaveBeenCalledTimes(2);
  expect(read.mock.calls[1]![0].data.cached).toBeUndefined();
});
