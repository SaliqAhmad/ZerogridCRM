import { describe, expect, it } from "vitest";
import { propertyHighlights } from "./property-highlights";
import { normalizeParcelResponse } from "./parcels";
import type { AssessorResult, AssessorSection } from "./assessor";

const property = normalizeParcelResponse({
  type: "FeatureCollection",
  features: [
    {
      type: "Feature",
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [-71, 42],
            [-70.99, 42],
            [-70.99, 42.01],
            [-71, 42],
          ],
        ],
      },
      properties: { OBJECTID: 1, BLD_AREA: 4000, RES_AREA: 2400 },
    },
  ],
}).collection.features[0]!.properties;
const source = (sections: AssessorSection[]): AssessorResult => ({
  status: "found",
  record: {
    url: "https://gis.vgsi.com/",
    retrievedAt: "2026-11-16",
    heating: [],
    media: [],
    sections,
  },
});
describe("property summary source facts", () => {
  it("uses assessor living area and total rooms without treating bedrooms as total rooms", () => {
    const facts = propertyHighlights(
      property,
      source([
        {
          title: "Building 1",
          headers: [],
          rows: [
            ["Living Area", "2,426 sq. ft."],
            ["Total Rooms", "8"],
            ["Bedrooms", "3"],
          ],
        },
      ]),
    );
    expect(facts).toMatchObject({
      livingArea: 2426,
      rooms: 8,
      bedrooms: 3,
      multipleBuildings: false,
    });
  });
  it("supports column tables and rejects conflicting room counts", () => {
    expect(
      propertyHighlights(
        property,
        source([{ title: "Building 1", headers: ["Total Rooms", "Bedrooms"], rows: [["7", "3"]] }]),
      ).rooms,
    ).toBe(7);
    expect(
      propertyHighlights(
        property,
        source([
          {
            title: "Building 1",
            headers: [],
            rows: [
              ["Rooms", "7"],
              ["Total Rooms", "8"],
            ],
          },
        ]),
      ).rooms,
    ).toBeNull();
  });
  it("does not add independent building counts or substitute gross building area", () => {
    const facts = propertyHighlights(
      { ...property, residentialArea: null },
      source(
        [1, 2].map((n) => ({
          title: `Building ${n}`,
          headers: [],
          rows: [
            ["Total Rooms", "8"],
            ["Living Area", "2000"],
          ],
        })),
      ),
    );
    expect(facts).toMatchObject({ livingArea: null, rooms: null, multipleBuildings: true });
    expect(propertyHighlights(property, { status: "unavailable" }).rooms).toBeNull();
  });
});
