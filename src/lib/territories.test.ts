import { expect, it } from "vitest";
import { boundarySchema, overlaps, territoryParcels } from "./territories";
import type { Position } from "./canvassing";
import type { TownMapParcel } from "./town-map-overview";
const box = (x: number, y: number, size: number): Position[] => [
  [x, y],
  [x + size, y],
  [x + size, y + size],
  [x, y + size],
];
const bounds = box(-71.5, 42, 0.2);
const home = (key: string, location: Position = [-71.4, 42.1]): TownMapParcel => ({
  key,
  location,
  footprint: "shared",
  category: "residential",
});
it("validates simple Massachusetts boundaries and rejects self-intersections", () => {
  expect(boundarySchema.safeParse(bounds).success).toBe(true);
  for (const bad of [
    [],
    bounds.slice(0, 2),
    box(10, 10, 0.1),
    [...bounds, bounds[0]],
    [bounds[0], bounds[2], bounds[1], bounds[3]],
    [
      [-71, 42],
      [-71, 42.1],
      [-71, 42.2],
    ],
  ])
    expect(boundarySchema.safeParse(bad).success).toBe(false);
});
it("detects nested, crossing and touching territories but allows separate neighborhoods", () => {
  expect(overlaps(bounds, box(-71.45, 42.05, 0.05))).toBe(true);
  expect(overlaps(bounds, box(-71.35, 42.12, 0.2))).toBe(true);
  expect(overlaps(bounds, box(-71.3, 42, 0.1))).toBe(true);
  expect(overlaps(bounds, box(-71.2, 42, 0.1))).toBe(false);
});
it("counts a boundary point once per assessment, keeps distinct units and skips nonresidential records", () => {
  const result = territoryParcels(bounds, [
    home("1"),
    home("1"),
    home("2", bounds[0]),
    home("outside", [-71, 42]),
    { ...home("3"), category: "industrial" },
  ]);
  expect([...result.keys()]).toEqual(["1", "2"]);
});
it("refuses missing keys and oversized selections instead of assigning a partial list", () => {
  expect(() => territoryParcels(bounds, [{ ...home(""), key: null }])).toThrow("identifier");
  expect(() =>
    territoryParcels(
      bounds,
      Array.from({ length: 101 }, (_, i) => home(String(i))),
    ),
  ).toThrow("100");
  expect(() => territoryParcels(bounds, [])).toThrow("No residential");
});
