import { expect, it } from "vitest";
import { outlineTiles } from "./parcel-vector";
import { decodeOutlines } from "./parcel-vector-decode";
// @ts-expect-error The monthly publisher runs as a standalone Node script.
import { buildOutlineTiles } from "../../scripts/parcel-vector.mjs";
it("bounds tile fanout and ignores invalid coordinates", () => {
  expect(outlineTiles([-71.315, 42.63, -71.304, 42.637])).toHaveLength(4);
  expect(outlineTiles([-73, 41, -70, 43])).toEqual([]);
  expect(outlineTiles([NaN, 41, -70, 43])).toEqual([]);
});
it("round trips residential outlines without labels, owners, duplicate units or false tile borders", () => {
  const geometry = {
    type: "Polygon",
    coordinates: [
      [
        [-71.315, 42.63],
        [-71.304, 42.63],
        [-71.304, 42.637],
        [-71.315, 42.637],
        [-71.315, 42.63],
      ],
    ],
  };
  const row = {
    properties: { USE_CODE: "101", OWNER1: "Private", SITE_ADDR: "Private" },
    geometry,
  };
  const files = buildOutlineTiles([row]);
  expect(files.length).toBeGreaterThan(1);
  expect(buildOutlineTiles([row, row])).toEqual(files);
  expect(buildOutlineTiles([{ geometry, properties: { USE_CODE: "300" } }])).toEqual([]);
  const decoded = decodeOutlines(
    files.map(([name, pbf]: [string, string]) => {
      const [, x, y] = name.split("-");
      return { x: Number(x), y: Number(y), pbf };
    }),
  );
  expect(decoded.features.length).toBeGreaterThan(1);
  for (const feature of decoded.features) {
    expect(feature.properties).toEqual({});
    expect(feature.geometry.type).toMatch(/LineString$/);
  }
});
