import { afterEach, expect, it, vi } from "vitest";
import {
  readCompleteParcels,
  resolvePropertyScope,
  resolveStreetScope,
} from "./parcel-scope.server";
import { normalizeParcelResponse } from "./parcels";
import { scopeContains } from "./parcel-scope";

afterEach(() => vi.unstubAllGlobals());
const rectangle = (w: number, s: number, e: number, n: number) => ({
  type: "Polygon",
  coordinates: [
    [
      [w, s],
      [e, s],
      [e, n],
      [w, n],
      [w, s],
    ],
  ],
});
const rawParcel = (id: number, loc = "same", town = 56, street = "MAIN ST") => ({
  type: "Feature",
  geometry: rectangle(-71.355, 42.6, -71.354, 42.601),
  properties: {
    OBJECTID: id,
    TOWN_ID: town,
    LOC_ID: loc,
    PROP_ID: String(id),
    SITE_ADDR: `41 ${street}`,
    FULL_STR: street,
  },
});
const collection = (features: unknown[], truncated = false) => ({
  type: "FeatureCollection",
  features,
  properties: { exceededTransferLimit: truncated },
});
const response = (value: unknown) => new Response(JSON.stringify(value));
const signal = () => AbortSignal.timeout(5000);
it("loads every page before establishing a complete result", async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(response(collection([rawParcel(1)], true)))
    .mockResolvedValueOnce(response(collection([rawParcel(2)])));
  vi.stubGlobal("fetch", fetch);
  const result = await readCompleteParcels(new URLSearchParams({ f: "geojson" }), signal());
  expect(result.collection.features.map((f) => f.properties.objectId)).toEqual([1, 2]);
  expect(result.truncated).toBe(false);
});
it("fails instead of silently accepting a truncated source that stops returning records", async () => {
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValueOnce(response(collection([rawParcel(1)], true)))
      .mockResolvedValueOnce(response(collection([], true))),
  );
  await expect(readCompleteParcels(new URLSearchParams(), signal())).rejects.toThrow(
    "previous search area",
  );
});
it("locks a full shared property footprint while excluding neighboring and other-town assessments", async () => {
  const f = normalizeParcelResponse(collection([rawParcel(1)])).collection.features[0]!;
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValue(
        response(
          collection([
            rawParcel(1),
            rawParcel(2),
            rawParcel(3, "neighbor"),
            rawParcel(4, "same", 57),
          ]),
        ),
      ),
  );
  const result = await resolvePropertyScope(f, signal());
  expect(result.collection.features.map((f) => f.properties.objectId)).toEqual([1, 2]);
  expect(result.scope?.kind).toBe("address");
});
it("uses complete municipal street geometry and exact street records, not a center-point radius", async () => {
  const roads = collection([
    {
      type: "Feature",
      properties: { OBJECTID: 1 },
      geometry: {
        type: "LineString",
        coordinates: [
          [-71.36, 42.6],
          [-71.35, 42.6],
        ],
      },
    },
  ]);
  const town = collection([
    {
      type: "Feature",
      properties: { TOWN_ID: 56 },
      geometry: rectangle(-71.359, 42.59, -71.349, 42.62),
    },
  ]);
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(response(roads))
    .mockResolvedValueOnce(response(town))
    .mockResolvedValueOnce(
      response(
        collection([
          rawParcel(1),
          rawParcel(2, "other", 56, "OLD MAIN ST"),
          rawParcel(3, "other", 57),
        ]),
      ),
    );
  vi.stubGlobal("fetch", fetch);
  const result = await resolveStreetScope(
    "MAIN ST",
    "Chelmsford",
    { townId: 56, bounds: [-71.4, 42.5, -71.3, 42.7] },
    signal(),
  );
  expect(result.scope?.kind).toBe("street");
  expect(result.collection.features.map((f) => f.properties.objectId)).toEqual([1]);
  expect(scopeContains(result.scope!, -71.3595, 42.6)).toBe(false); // Road corridor clipped at town edge.
  const request = fetch.mock.calls[2]![1] as RequestInit;
  const where = (request.body as URLSearchParams).get("where");
  expect(where).toContain("TOWN_ID=56");
  expect(where).toContain("FULL_STR IN");
});
it("does not fall back to a guessed neighborhood if the exact street is missing", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response(collection([]))));
  await expect(
    resolveStreetScope(
      "MAIN ST",
      "Chelmsford",
      { townId: 56, bounds: [-71.4, 42.5, -71.3, 42.7] },
      signal(),
    ),
  ).rejects.toThrow("No exact street boundary");
});
