import { groupTownMapPoints, type TownMapPoint } from "./town-map-overview";
import { expect, it, vi } from "vitest";
import {
  indexTowns,
  townSearchCoverage,
  visibleTowns,
  withinTown,
  backgroundQueue,
} from "./visible-towns";
import type { MunicipalityFeature } from "./parcels";

function town(id: number, left: number, right: number): MunicipalityFeature {
  return {
    type: "Feature",
    properties: { id, name: String(id) },
    geometry: {
      type: "Polygon",
      coordinates: [
        [
          [left, 0],
          [right, 0],
          [right, 2],
          [left, 2],
          [left, 0],
        ],
      ],
    },
  };
}

it("keeps town searches local through border pans and wide zooms until cleared", () => {
  const towns = indexTowns([town(1, 0, 1), town(2, 1, 2)]);
  for (const bounds of [
    [0.9, 0.5, 1.5, 0.8],
    [1.3, 1, 1.5, 1.1],
    [-1, -1, 4, 4],
  ] as [number, number, number, number][]) {
    expect(townSearchCoverage(bounds, 1)).toBeNull();
    expect(visibleTowns(towns, townSearchCoverage(bounds, null)!).map((t) => t.id)).toContain(2);
  }
});

it("changes primary town and keeps border reads clipped", () => {
  const towns = indexTowns([town(1, 0, 1), town(2, 1, 2), town(3, 2, 3)]);
  expect(visibleTowns(towns, [0.2, 0.2, 0.4, 0.4]).map((t) => t.id)).toEqual([1]);
  expect(visibleTowns(towns, [0.9, 0.5, 1.5, 0.8]).map((t) => [t.id, t.area])).toEqual([
    [2, [1, 0.5, 1.5, 0.8]],
    [1, [0.9, 0.5, 1, 0.8]],
  ]);
  expect(visibleTowns(towns, [0.9, 0.5, 1.5, 0.8]).map((t) => t.containsCenter)).toEqual([
    true,
    false,
  ]);
  expect(visibleTowns(towns, [2.1, 1, 2.3, 1.1]).map((t) => t.id)).toEqual([3]);
  expect(visibleTowns(towns, [4, 4, 5, 5])).toEqual([]);
});

it("rejects a bounding box hit outside the municipal polygon", () => {
  const t = town(1, 0, 2);
  t.geometry = {
    type: "Polygon",
    coordinates: [
      [
        [0, 0],
        [2, 0],
        [0, 2],
        [0, 0],
      ],
    ],
  };
  expect(visibleTowns(indexTowns([t]), [1.6, 1.6, 1.8, 1.8])).toEqual([]);
});

it("caps parallel requests and skips stale queued reads even on failure", async () => {
  const schedule = backgroundQueue(),
    stale = new AbortController(),
    active = new AbortController();
  const read = vi.fn(async () => 5);
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const first = schedule(active.signal, () => gate);
  const second = schedule(active.signal, async () => {
    await gate;
    throw Error("unavailable");
  });
  const skipped = schedule(stale.signal, read);
  const next = schedule(active.signal, read);
  stale.abort();
  await expect(skipped).rejects.toBeDefined();
  expect(read).not.toHaveBeenCalled();
  release();
  await expect(second).rejects.toThrow("unavailable");
  await first;
  await expect(next).resolves.toBe(5);
  expect(read).toHaveBeenCalledTimes(1);
});

it("preserves household counts when combining clusters across towns", () => {
  const point: TownMapPoint = {
    location: [-71.31, 42.61],
    category: "residential",
    fuel: "unknown",
    count: 3,
    footprint: "a",
  };
  const groups = groupTownMapPoints([point, { ...point, footprint: "b", count: 7 }], false, 0.02);
  expect(groups.map((g) => g.count)).toEqual([10]);
  expect(point.count).toBe(3);
});

it("skips the statewide index for interior views but detects a crossing", () => {
  const selected = town(1, 0, 1);
  expect(withinTown(selected, [0.2, 0.1, 0.3, 0.4])).toBe(true);
  expect(withinTown(selected, [0.6, 0.1, 1.1, 0.4])).toBe(false);
  expect(withinTown(selected, [1.2, 0.1, 1.4, 0.4])).toBe(false);
});
