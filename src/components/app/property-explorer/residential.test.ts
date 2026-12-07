import { expect, it } from "vitest";
import type { ParcelFeature, ParcelResult } from "@/lib/parcels";
import { makeParcelScope } from "@/lib/parcel-scope";
import { residentialExplorerResult } from "./residential";

function parcel(id: number, category: ParcelFeature["properties"]["category"], footprint = "one") {
  const west = footprint === "one" ? -71.3 : -71.4;
  return {
    type: "Feature",
    properties: { objectId: id, category, footprint },
    geometry: {
      type: "Polygon",
      coordinates: [
        [
          [west, 42.6],
          [west + 0.001, 42.6],
          [west + 0.001, 42.601],
          [west, 42.6],
        ],
      ],
    },
  } as ParcelFeature;
}

function addressResult(features: ParcelFeature[]): ParcelResult {
  const collection = { type: "FeatureCollection" as const, features };
  return {
    collection,
    scope: makeParcelScope("address", "10 Test St", collection),
    truncated: false,
    retrievedAt: "2026-01-01",
  };
}

it("keeps the residential assessment on a mixed-use footprint", () => {
  const home = parcel(1, "residential");
  const result = residentialExplorerResult(addressResult([parcel(2, "commercial"), home]));
  expect(result.collection.features).toEqual([home]);
  expect(result.scope?.kind).toBe("address");
});

it("explains a confirmed commercial address without selecting its footprint", () => {
  const result = residentialExplorerResult(addressResult([parcel(2, "commercial")]));
  expect(result.collection.features).toEqual([]);
  expect(result.scope).toBeUndefined();
  expect(result.notice).toMatch(/classified as commercial.*residential properties only/i);
});

it("keeps point lookups within the clicked residential footprint", () => {
  const shop = parcel(2, "commercial");
  const neighbor = parcel(3, "residential", "other");
  const result = residentialExplorerResult(
    {
      collection: { type: "FeatureCollection", features: [shop, neighbor] },
      truncated: false,
      retrievedAt: "2026-01-01",
    },
    "one",
  );
  expect(result.collection.features).toEqual([]);
});
