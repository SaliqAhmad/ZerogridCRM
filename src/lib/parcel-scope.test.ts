import { expect, it } from "vitest";
import { booleanPointInPolygon } from "@turf/boolean-point-in-polygon";
import {
  catalogStreetName,
  makeParcelScope,
  matchedAddressFootprints,
  normalizeStreet,
  scopeContains,
  scopeNavigationBounds,
  streetVariants,
} from "./parcel-scope";
import { normalizeParcelResponse } from "./parcels";

function parcel(id: number, address: string, loc = String(id), holes = false) {
  const rings = [
    [
      [-71.36, 42.6],
      [-71.35, 42.6],
      [-71.35, 42.61],
      [-71.36, 42.61],
      [-71.36, 42.6],
    ],
  ];
  if (holes)
    rings.push([
      [-71.357, 42.603],
      [-71.357, 42.607],
      [-71.353, 42.607],
      [-71.353, 42.603],
      [-71.357, 42.603],
    ]);
  return {
    type: "Feature",
    geometry: { type: "Polygon", coordinates: rings },
    properties: {
      OBJECTID: id,
      TOWN_ID: 56,
      LOC_ID: loc,
      PROP_ID: `unit-${id}`,
      SITE_ADDR: address,
    },
  };
}
it("matches an exact house and street without admitting adjacent house numbers or similarly named roads", () => {
  const collection = normalizeParcelResponse({
    type: "FeatureCollection",
    features: [
      parcel(1, "41 MAIN ST #A", "same"),
      parcel(2, "41 MAIN STREET #B", "same"),
      parcel(3, "410 MAIN ST"),
      parcel(4, "41 OLD MAIN ST"),
    ],
  }).collection;
  expect(matchedAddressFootprints(collection, "41 Main Street, Chelmsford, MA")).toEqual([
    collection.features[0]!.properties.footprint,
  ]);
  expect(normalizeStreet("OLD MAIN RD")).not.toEqual(normalizeStreet("MAIN RD"));
});
it("recognizes directional and street suffix abbreviations without changing the street name", () => {
  expect(normalizeStreet("N Main St")).toBe("NORTH MAIN STREET");
  expect(normalizeStreet("Main St NE")).toBe("MAIN STREET NORTHEAST");
  expect(streetVariants("Main St NE")).toContain("MAIN ST NE");
  expect(streetVariants("N Main St")).not.toContain("OLD MAIN STREET");
});
it("masks unrelated geography and parcel holes while retaining all condo assessments", () => {
  const collection = normalizeParcelResponse({
    type: "FeatureCollection",
    features: [parcel(1, "41 MAIN ST #A", "same", true), parcel(2, "41 MAIN ST #B", "same", true)],
  }).collection;
  const scope = makeParcelScope("address", "41 Main St", collection);
  expect(scope.footprints).toHaveLength(1);
  expect(collection.features).toHaveLength(2);
  expect(scopeContains(scope, -71.359, 42.601)).toBe(true);
  expect(scopeContains(scope, -71.355, 42.605)).toBe(false);
  expect(scopeContains(scope, -71.37, 42.6)).toBe(false);
  expect(booleanPointInPolygon([-71.355, 42.605], scope.mask)).toBe(true);
  expect(booleanPointInPolygon([-71.359, 42.601], scope.mask)).toBe(false);
});
it.each([
  [1200, 650],
  [390, 420],
])(
  "keeps the complete area inside navigation bounds at desktop and mobile sizes",
  (width, height) => {
    const bounds: [number, number, number, number] = [-71.4, 42.6, -71.3, 42.61];
    const camera = scopeNavigationBounds(bounds, width, height);
    expect(camera[0]).toBeLessThan(bounds[0]);
    expect(camera[1]).toBeLessThan(bounds[1]);
    expect(camera[2]).toBeGreaterThan(bounds[2]);
    expect(camera[3]).toBeGreaterThan(bounds[3]);
    expect(camera.every(Number.isFinite)).toBe(true);
  },
);

it("recognizes range and unit fragments only for corroborated catalog streets", () => {
  const names = new Set(["ELLIS COURT", "NEPONSET AVENUE", "ROUTE", "MAIN STREET"]);
  expect(catalogStreetName("1-3-5  ELLIS CT", names)).toBe("ELLIS COURT");
  expect(catalogStreetName("34 NEPONSET AV 32", names)).toBe("NEPONSET AVENUE");
  expect(catalogStreetName("ROUTE 2", names)).toBe("ROUTE 2");
  expect(catalogStreetName("1ST ST", names)).toBe("1ST STREET");
  expect(catalogStreetName("N MAIN ST", names)).toBe("NORTH MAIN STREET");
  expect(catalogStreetName("45 OTHER ST", names)).toBe("45 OTHER STREET");
});
