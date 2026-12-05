import { booleanPointInPolygon } from "@turf/boolean-point-in-polygon";
import type { Polygon } from "geojson";
import { expect, it } from "vitest";
import { parcelMarkerPosition } from "./parcel-map-marker";

it("places the marker inside a parcel when the middle is a hole", () => {
  const geometry: Polygon = {
    type: "Polygon",
    coordinates: [
      [
        [0, 0],
        [8, 0],
        [8, 8],
        [0, 8],
        [0, 0],
      ],
      [
        [1, 1],
        [1, 7],
        [7, 7],
        [7, 1],
        [1, 1],
      ],
    ],
  };

  expect(
    booleanPointInPolygon(parcelMarkerPosition(geometry)!, geometry, { ignoreBoundary: true }),
  ).toBe(true);
});

it("places a multipart parcel marker on a land segment", () => {
  const point = parcelMarkerPosition({
    type: "MultiPolygon",
    coordinates: [
      [
        [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 1],
          [0, 0],
        ],
      ],
      [
        [
          [10, 10],
          [14, 10],
          [14, 12],
          [10, 12],
          [10, 10],
        ],
      ],
    ],
  });

  expect(point).toEqual([12, 11]);
});
