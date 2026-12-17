import { afterEach, expect, it, vi } from "vitest";
import {
  readCompleteParcels,
  readMapRoads,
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
it("loads road context within the viewport and pages through named streets", async () => {
  const road = (roadClass: number, name: string) => ({
    type: "Feature",
    geometry: {
      type: "LineString",
      coordinates: [
        [-71.355, 42.6],
        [-71.354, 42.601],
      ],
    },
    properties: { ROAD_CLASS: roadClass, ST_NAME_STD: name },
  });
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(response(collection([road(3, "MAIN ST")], true)))
    .mockResolvedValueOnce(response(collection([road(5, "OAK ST"), road(7, "DRIVEWAY")])));
  vi.stubGlobal("fetch", fetch);
  const bounds: [number, number, number, number] = [-71.36, 42.59, -71.34, 42.61];
  expect((await readMapRoads(bounds, true)).map(({ properties }) => properties)).toEqual([
    { roadClass: 3, name: "MAIN ST" },
    { roadClass: 5, name: "OAK ST" },
  ]);
  const body = fetch.mock.calls[1]![1]!.body as URLSearchParams;
  expect(body.get("geometry")).toBe(bounds.join(","));
  expect(body.get("geometryType")).toBe("esriGeometryEnvelope");
  expect(body.get("resultOffset")).toBe("1000");
});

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
    .mockResolvedValueOnce(
      response(
        collection([
          rawParcel(1),
          rawParcel(2, "other", 56, "OLD MAIN ST"),
          rawParcel(3, "other", 57),
        ]),
      ),
    )
    .mockResolvedValueOnce(response(town));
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
  const where = new URL(fetch.mock.calls[1]![0] as string).searchParams.get("where");
  expect(where).toContain("TOWN_ID=56");
  expect(where).toContain("FULL_STR IN");
});
it("does not fall back to a guessed neighborhood if the exact street is missing", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockImplementation(async () => response(collection([]))),
  );
  await expect(
    resolveStreetScope(
      "MAIN ST",
      "Chelmsford",
      { townId: 56, bounds: [-71.4, 42.5, -71.3, 42.7] },
      signal(),
    ),
  ).rejects.toThrow("No exact street boundary");
});

it("keeps exact street parcels selectable when the road service fails", async () => {
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockRejectedValueOnce(new Error("Road service unavailable"))
      .mockResolvedValueOnce(
        response(collection([rawParcel(1), rawParcel(2, "other", 56, "OLD MAIN ST")])),
      ),
  );
  const result = await resolveStreetScope(
    "MAIN ST",
    "Chelmsford",
    { townId: 56, bounds: [-71.4, 42.5, -71.3, 42.7] },
    signal(),
  );
  expect(result.scope?.kind).toBe("street");
  expect(result.collection.features.map((f) => f.properties.objectId)).toEqual([1]);
});
