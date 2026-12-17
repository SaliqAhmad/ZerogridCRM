import { expect, it } from "vitest";
import { normalizeParcelResponse, PARCEL_COLORS, PARCEL_ESTIMATE_STYLES } from "@/lib/parcels";
import type { Feature, Polygon } from "geojson";
import {
  createBuildingMarkerMatcher,
  mapboxParcelOverlay,
  mapboxHoverParcel,
} from "./mapbox-property-map-data";

const lowellProperty = normalizeParcelResponse({
  type: "FeatureCollection",
  features: [
    {
      type: "Feature",
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [-71.31, 42.63],
            [-71.3, 42.63],
            [-71.3, 42.64],
            [-71.31, 42.63],
          ],
        ],
      },
      properties: {
        OBJECTID: 1,
        TOWN_ID: 160,
        LOC_ID: "lowell-lot",
        PROP_ID: "condo-2",
        USE_CODE: "102",
        CITY: "LOWELL",
        SITE_ADDR: "10 Test Street",
        OWNER1: "Example Owner",
      },
    },
  ],
}).collection;

it("preserves the stable footprint and geometry without attaching assessment or owner details", () => {
  const property = lowellProperty.features[0]!;
  const footprint = property.properties.footprint;
  const overlay = mapboxParcelOverlay(lowellProperty, {});

  expect(overlay.features).toEqual([
    {
      type: "Feature",
      id: footprint,
      geometry: property.geometry,
      properties: {
        footprint,
        fill: PARCEL_COLORS.residential,
        estimateColor: "",
        outreachColor: "",
      },
    },
  ]);
});

it("carries outreach, filter and estimate colors independently in the parcel overlay", () => {
  const { footprint } = lowellProperty.features[0]!.properties;
  const overlay = mapboxParcelOverlay(
    lowellProperty,
    { [footprint]: "updated" },
    { [footprint]: "#556677" },
    { [footprint]: "#087b53" },
  );

  expect(overlay.features[0]?.properties).toEqual({
    footprint,
    fill: "#556677",
    estimateColor: PARCEL_ESTIMATE_STYLES.updated.color,
    outreachColor: "#087b53",
  });
});

it("uses the marker's footprint or a unique property for hover details", () => {
  const property = lowellProperty.features[0]!;
  const unit = { ...property, properties: { ...property.properties, key: "unit-3" } };
  const neighbor = { ...property, properties: { ...property.properties, footprint: "neighbor" } };
  const building = [property, unit];
  const nearby = [neighbor, ...building];

  expect(mapboxHoverParcel(building)).toBe(property.properties);
  expect(mapboxHoverParcel(nearby, property.properties.footprint)).toBe(property.properties);
  expect(mapboxHoverParcel(nearby)).toBeUndefined();
  expect(mapboxHoverParcel(nearby, "missing")).toBeUndefined();
});

function building(id: number, x: number, y: number): Feature<Polygon> {
  return {
    id,
    type: "Feature",
    properties: {},
    geometry: {
      type: "Polygon",
      coordinates: [
        [
          [x, y],
          [x + 0.0001, y],
          [x + 0.0001, y + 0.0001],
          [x, y + 0.0001],
          [x, y],
        ],
      ],
    },
  };
}

it("keeps Mapbox buildings on matching parcels and gives them the matching filter and status colors", () => {
  const { footprint } = lowellProperty.features[0]!.properties;
  const inside = building(1, -71.302, 42.631);
  const outside = building(2, -71.311, 42.631);
  const overlay = mapboxParcelOverlay(
    lowellProperty,
    { [footprint]: "updated" },
    { [footprint]: "#556677" },
  );
  const matchBuildings = createBuildingMarkerMatcher(overlay, "#123456");
  const result = matchBuildings([inside, outside, inside]);
  expect(result.features).toHaveLength(1);
  expect(result.features[0]?.properties).toEqual({
    footprint,
    fill: "#556677",
    outline: PARCEL_ESTIMATE_STYLES.updated.color,
  });
  expect(matchBuildings([outside]).features).toEqual([]);
  expect(matchBuildings([inside])).toEqual(result);
  expect(createBuildingMarkerMatcher({ ...overlay, features: [] })([inside]).features).toEqual([]);
  expect(
    createBuildingMarkerMatcher(mapboxParcelOverlay(lowellProperty, {}), "#123456")([inside])
      .features[0]?.properties.outline,
  ).toBe("#123456");
});
