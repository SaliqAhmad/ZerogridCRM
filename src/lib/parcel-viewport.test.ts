import { expect, it } from "vitest";
import { normalizeParcelResponse } from "./parcels";
import { packViewport, unpackViewport } from "./parcel-viewport";
import { mapFilterBatches, parcelKeyFilter } from "./parcel-crm-filter";

it("shares exact outlines without losing individual assessments or merging distinct shapes", () => {
  const result = normalizeParcelResponse({
    type: "FeatureCollection",
    exceededTransferLimit: true,
    features: [1, 2, 3].map((id) => ({
      type: "Feature",
      properties: {
        OBJECTID: id,
        TOWN_ID: 160,
        LOC_ID: "lot",
        PROP_ID: String(id),
        USE_CODE: "101",
        OWNER1: "Owner " + id,
      },
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [-71, 42],
            [-71.01, 42],
            [-71.01, id === 3 ? 42.02 : 42.01],
            [-71, 42],
          ],
        ],
      },
    })),
  });
  const packed = packViewport(result);
  expect(JSON.parse(packed).shapes).toHaveLength(2);
  expect(unpackViewport(packed)).toEqual(result);
});
it("bounds URL sizes for long escaped assessment keys without dropping any key", () => {
  const keys = Array.from({ length: 400 }, (_, i) =>
    JSON.stringify([160, "a".repeat(120), String(i)]),
  );
  const batches = mapFilterBatches(keys);
  expect(batches.flat()).toEqual(keys);
  for (const batch of batches)
    expect(new URLSearchParams({ key: parcelKeyFilter(batch) }).toString().length).toBeLessThan(
      5500,
    );
});
