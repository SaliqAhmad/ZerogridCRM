import { expect, it } from "vitest";
import { collectTownMapMatches, pickTownMapMatch, type TownMapParcel } from "./town-map-overview";

const row = (
  key: string,
  x: number,
  category: TownMapParcel["category"] = "residential",
): TownMapParcel => ({
  key,
  footprint: key,
  location: [x, 42.64],
  category,
});

it("applies town filters together and counts multiple assessments on a lot once", () => {
  const first = row("first", -71.32);
  const second = row("second", -71.31);
  const records = [
    first,
    { ...first, key: "unit" },
    second,
    row("commercial", -71.33, "commercial"),
  ];
  const fuels = new Map([
    ["first", "gas"],
    ["unit", "gas"],
    ["second", "oil"],
    ["commercial", "gas"],
  ] as const);
  expect(
    collectTownMapMatches(records, "residential", ["gas"], fuels, (key) => key !== "second").points,
  ).toMatchObject([{ footprint: "first", fuel: "gas", count: 1 }]);
  expect(
    collectTownMapMatches(records, "all", ["oil"], fuels, (key) => key !== "second").points,
  ).toEqual([]);
});

it("preserves totals in a dense overview and finds a real location", () => {
  const { points, count } = collectTownMapMatches(
    Array.from({ length: 1500 }, (_, i) => row(String(i), -71.32 + i * 0.000005)),
    "all",
    [],
    new Map(),
    () => true,
  );
  expect(points.length).toBeLessThan(1500);
  expect(count).toBe(1500);
  expect(points.reduce((sum, point) => sum + point.count, 0)).toBe(1500);
  expect(pickTownMapMatch(points, [-71.33, 42.63, -71.3, 42.65])?.visible).toBe(true);
  expect(pickTownMapMatch(points, [-71.36, 42.63, -71.34, 42.65])).toMatchObject({
    visible: false,
    point: { location: [-71.32, 42.64] },
  });
});

it("counts the properties inside the view before grouping map markers", () => {
  const records = Array.from({ length: 1500 }, (_, i) => row(String(i), -71.32 + i * 0.000005));
  const result = collectTownMapMatches(
    records,
    "all",
    [],
    new Map(),
    () => true,
    false,
    [-71.32, 42.63, -71.319999, 42.65],
  );
  expect(result.count).toBe(1);
  expect(result.points[0]?.footprint).toBe("0");
});

it("distinguishes zero fuel matches from missing fuel records within the scope", () => {
  const records = [row("known", -71.32), row("unrecorded", -71.31)];
  const fuels = new Map([["known", "gas"]] as const);
  expect(collectTownMapMatches(records, "all", ["oil"], fuels, () => true)).toMatchObject({
    count: 0,
    fuelIncomplete: true,
  });
  expect(
    collectTownMapMatches(
      records,
      "all",
      ["oil"],
      fuels,
      () => true,
      true,
      [-71.33, 42.63, -71.315, 42.65],
    ),
  ).toMatchObject({ count: 0, fuelIncomplete: false });
  expect(collectTownMapMatches(records, "all", ["unknown"], fuels, () => true)).toMatchObject({
    count: 1,
    fuelIncomplete: false,
  });
});
