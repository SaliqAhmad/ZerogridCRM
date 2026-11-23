import { gzipSync } from "node:zlib";
import { afterEach, expect, it, vi } from "vitest";
import {
  mergeTownViewportParcels,
  readTownSnapshotPages,
  townSnapshotNetworkOptions,
} from "./parcel-town-snapshot-download";
import type { TownParcelSnapshot } from "./parcel-town-snapshot";
import { normalizeParcelResponse } from "./parcels";

afterEach(() => vi.unstubAllGlobals());

const snapshot: TownParcelSnapshot = {
  version: "version",
  urls: Array.from({ length: 5 }, (_, index) => `https://storage.example/${index}`),
  recordCount: 5,
  publishedAt: "2026-11-01",
  checkedAt: "2026-11-01",
  fiscalYearMin: 2026,
  fiscalYearMax: 2026,
};

function storedPage(id: number) {
  return {
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        geometry: {
          type: "Polygon",
          coordinates: [
            [
              [-71.16, 42.49],
              [-71.15, 42.49],
              [-71.15, 42.5],
              [-71.16, 42.49],
            ],
          ],
        },
        properties: { OBJECTID: id, TOWN_ID: 347, LOC_ID: "loc", PROP_ID: String(id) },
      },
    ],
  };
}

it("returns the first file before requesting the rest of the town", async () => {
  const mockFetch = vi.fn((url: string) => {
    const id = Number(url.split("/").at(-1)) + 1;
    return Promise.resolve(new Response(Uint8Array.from(gzipSync(JSON.stringify(storedPage(id))))));
  });
  vi.stubGlobal("fetch", mockFetch);
  const signal = new AbortController().signal;
  const first = await readTownSnapshotPages(snapshot, 0, signal);
  expect(first.features.map(({ properties }) => properties.objectId)).toEqual([1]);
  expect(first.next).toBe(1);
  expect(mockFetch.mock.calls.map(([url]) => url)).toEqual(snapshot.urls.slice(0, 1));
  const last = await readTownSnapshotPages(snapshot, first.next!, signal);
  expect(last.features.map(({ properties }) => properties.objectId)).toEqual([2, 3, 4, 5]);
  expect(last.next).toBeNull();
  expect(mockFetch.mock.calls.map(([url]) => url)).toEqual(snapshot.urls);
});

it("keeps a constrained follow-up to two files and passes through cancellation", async () => {
  const mockFetch = vi.fn(() =>
    Promise.resolve(new Response(Uint8Array.from(gzipSync(JSON.stringify(storedPage(1)))))),
  );
  vi.stubGlobal("fetch", mockFetch);
  const signal = new AbortController().signal;
  const next = await readTownSnapshotPages(snapshot, 1, signal, 2);
  expect(next.next).toBe(3);
  expect(mockFetch.mock.calls).toEqual(
    snapshot.urls.slice(1, 3).map((url) => [url, { signal, referrerPolicy: "no-referrer" }]),
  );
});

it("avoids speculative fetches and uses smaller follow-up batches on constrained connections", async () => {
  expect(townSnapshotNetworkOptions({ saveData: true, effectiveType: "4g" })).toEqual({
    prefetch: false,
    batchSize: 2,
  });
  expect(townSnapshotNetworkOptions({ effectiveType: "3g" }).prefetch).toBe(false);
  expect(townSnapshotNetworkOptions({ effectiveType: "4g" })).toEqual({
    prefetch: true,
    batchSize: 6,
  });
});

it("rejects a group that contains an unavailable snapshot file", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 404 })));
  await expect(readTownSnapshotPages(snapshot, 4, new AbortController().signal)).rejects.toThrow(
    "stored town map",
  );
});

it("uses viewport parcels while retaining stored footprints and excluding other towns and categories", () => {
  const stored = normalizeParcelResponse(storedPage(1)).collection;
  const footprint = stored.features[0]!.properties.footprint;
  const nearby = normalizeParcelResponse(storedPage(2)).collection.features[0]!;
  const otherTown = normalizeParcelResponse(storedPage(3)).collection.features[0]!;
  const otherCategory = normalizeParcelResponse(storedPage(4)).collection.features[0]!;
  const preview = [
    { ...nearby, properties: { ...nearby.properties, footprint } },
    { ...nearby, properties: { ...nearby.properties, footprint: "nearby" } },
    { ...otherTown, properties: { ...otherTown.properties, townId: 12, footprint: "outside" } },
    {
      ...otherCategory,
      properties: {
        ...otherCategory.properties,
        category: "commercial" as const,
        footprint: "commercial",
      },
    },
  ];
  const merged = mergeTownViewportParcels(stored, preview, 347, "other");
  expect(merged.features.map(({ properties }) => properties.footprint)).toEqual([
    footprint,
    "nearby",
  ]);
  expect(merged.features[0]).toBe(stored.features[0]);
});
