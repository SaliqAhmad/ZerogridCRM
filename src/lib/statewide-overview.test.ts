import { expect, it } from "vitest";
import { gridMarkers, residentialGrid, statewidePath } from "./statewide-overview";

it("stores only aggregate residential counts and counts a shared footprint once", () => {
  const point = {
    key: "private",
    footprint: "house",
    category: "residential" as const,
    location: [-71.31, 42.61] as [number, number],
  };
  const grid = residentialGrid([
    point,
    { ...point, key: "unit" },
    { ...point, footprint: "other" },
    { ...point, category: "commercial", footprint: "shop" },
  ]);
  expect(grid).toEqual([[-3566, 2130, 2]]);
  expect(gridMarkers(grid)[0]).toMatchObject({ count: 2, footprint: "grid:-3566,2130" });
});

it("rejects missing towns and rotates the private overview path on a snapshot change", async () => {
  const rows = Array.from({ length: 351 }, (_, i) => ({
    town_id: i + 1,
    version: "a",
    record_count: 1,
  }));
  const path = await statewidePath(rows);
  expect(await statewidePath([...rows].reverse())).toBe(path);
  rows[1]!.version = "b";
  expect(await statewidePath(rows)).not.toBe(path);
  await expect(statewidePath(rows.slice(1))).rejects.toThrow();
});
