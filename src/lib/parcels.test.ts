import { describe, expect, it } from "vitest";
import {
  boundsSchema,
  searchLocation,
  addressSuggestSchema,
  buildParcelParams,
  normalizeParcelResponse,
  parcelBounds,
  parcelQuerySchema,
  parcelDisplayCollection,
  addressSearchText,
  normalizeAddressSuggestions,
  parcelCollectionBounds,
  singleParcelSelection,
  mergeParcelAssessment,
} from "./parcels";
import { makeParcelScope } from "./parcel-scope";

it("retains map assessment facts when a saved catalog has blank details", () => {
  const selected = normalizeParcelResponse(response()).collection.features[0]!.properties;
  Object.assign(selected, {
    owner: "Recorded owner",
    yearBuilt: 1900,
    residentialArea: 1500,
    mailingAddress: "12 Main St",
    savedAssessment: { heatingType: "Forced air" },
  });
  const saved = {
    ...selected,
    owner: "  ",
    yearBuilt: null,
    residentialArea: null,
    mailingAddress: "",
    assessedValue: 0,
    savedAssessment: { fuel: "gas" as const },
  };
  expect(mergeParcelAssessment(selected, saved)).toMatchObject({
    owner: "Recorded owner",
    yearBuilt: 1900,
    residentialArea: 1500,
    mailingAddress: "12 Main St",
    assessedValue: 0,
    savedAssessment: { heatingType: "Forced air", fuel: "gas" },
  });
  expect(mergeParcelAssessment(selected, { ...saved, owner: "Updated owner" })?.owner).toBe(
    "Updated owner",
  );
  expect(mergeParcelAssessment(selected, { ...saved, key: "another-household" })).toBe(selected);
  expect(mergeParcelAssessment(selected, undefined)).toBe(selected);
});

const polygon = {
  type: "Polygon",
  coordinates: [
    [
      [-71.36, 42.6],
      [-71.35, 42.6],
      [-71.35, 42.61],
      [-71.36, 42.6],
    ],
  ],
};
function response(
  properties: Record<string, unknown>[] = [
    {
      OBJECTID: 1,
      TOWN_ID: 56,
      LOC_ID: "M_1_2",
      PROP_ID: "unit-A",
      USE_CODE: "101",
      TOTAL_VAL: 0,
      LOT_SIZE: 1,
      LOT_UNITS: "A",
    },
  ],
) {
  return {
    type: "FeatureCollection",
    features: properties.map((a) => ({ type: "Feature", geometry: polygon, properties: a })),
  };
}
describe("parcel query boundaries", () => {
  it("opens a unique clicked assessment or exact address and keeps ambiguous results for selection", () => {
    const result = normalizeParcelResponse(response());
    const { collection } = result;
    const [property] = collection.features;
    const exact = { ...result, scope: makeParcelScope("address", "Test address", collection) };
    const street = { ...result, scope: makeParcelScope("street", "Test street", collection) };
    expect(singleParcelSelection(result, [property!], "point", "all")).toBe(property);
    expect(singleParcelSelection(exact, [property!], "search", "all")).toBe(property);
    expect(singleParcelSelection(street, [property!], "search", "all")).toBeNull();
    expect(
      singleParcelSelection(
        exact,
        [property!, { ...property!, properties: { ...property!.properties, objectId: 2 } }],
        "search",
        "all",
      ),
    ).toBeNull();
    expect(
      singleParcelSelection({ ...result, truncated: true }, [property!], "point", "all"),
    ).toBeNull();
    expect(
      singleParcelSelection({ ...exact, requiresParcelChoice: true }, [property!], "search", "all"),
    ).toBeNull();
    expect(singleParcelSelection(exact, [property!], "search", "industrial")).toBeNull();
  });
  it("normalizes suggestions without neighboring towns, collection placeholders or duplicate labels", () => {
    const suggestions = normalizeAddressSuggestions(
      {
        suggestions: [
          { text: "41 WESTFORD ST, CHELMSFORD, MA", magicKey: "a" },
          { text: "41 Westford St, Chelmsford, MA", magicKey: "duplicate" },
          { text: "41 SOUTH CHELMSFORD RD, WESTFORD, MA", magicKey: "outside" },
          { text: "WESTFORD ST, CHELMSFORD, MA", magicKey: "street" },
          { text: "WESTFORD ST, CHELMSFORD, MA", magicKey: "collection", isCollection: true },
        ],
      },
      "Chelmsford",
    );
    expect(suggestions.map((s) => s.magicKey)).toEqual(["a", "street"]);
  });
  it("keeps complete addresses intact while scoping partial input to town and state", () => {
    expect(addressSearchText("41 Westford St", "Chelmsford")).toBe(
      "41 Westford St, Chelmsford, MA",
    );
    expect(addressSearchText("41 WESTFORD ST, CHELMSFORD, MA, 01824", "Chelmsford")).toBe(
      "41 WESTFORD ST, CHELMSFORD, MA, 01824",
    );
  });
  it("returns no search bounds for no results and includes every result for map navigation", () => {
    expect(parcelCollectionBounds({ type: "FeatureCollection", features: [] })).toBeNull();
    expect(parcelCollectionBounds(normalizeParcelResponse(response()).collection)).toEqual([
      -71.36, 42.6, -71.35, 42.61,
    ]);
  });
  it.each([
    [-74, 42, -71, 42.1],
    [-71.4, 42, -71, 42.1],
    [-71.3, 42, -71.4, 42.01],
    [-71.4, 42, -71.39, 42],
    [NaN, 42, -71.39, 42.01],
  ])("rejects unsafe or oversized viewports %j", (...bounds) => {
    expect(boundsSchema.safeParse(bounds).success).toBe(false);
  });
  it("bounds geometry and requests WGS84 instead of treating Web Mercator as lat/lon", () => {
    const p = buildParcelParams({
      mode: "viewport",
      bounds: [-71.36, 42.6, -71.35, 42.61],
      category: "residential",
    });
    expect(p.get("inSR")).toBe("4326");
    expect(p.get("outSR")).toBe("4326");
    expect(p.get("geometryType")).toBe("esriGeometryEnvelope");
    expect(p.get("resultRecordCount")).toBe("500");
    expect(p.get("where")).toContain("USE_CODE LIKE '1%'");
  });
  it("preserves underscores in exact LOC_ID searches and escapes apostrophes", () => {
    const p = buildParcelParams({
      mode: "search",
      town: "O'Brien",
      term: "M_100_200",
      field: "parcel",
      category: "all",
    });
    expect(p.get("where")).toContain("'O''BRIEN'");
    expect(p.get("where")).toContain("LOC_ID='M_100_200'");
  });
  it("does not let wildcard input turn an address query into all town records", () => {
    const p = buildParcelParams({
      mode: "search",
      town: "Chelmsford",
      term: "2 %_SHANDEL",
      field: "address",
      category: "all",
    });
    expect(p.get("where")).toContain("LIKE '2 SHANDEL%'");
  });
  it("rejects unbounded searches and invalid object IDs", () => {
    expect(parcelQuerySchema.safeParse({ mode: "search", town: "", term: "street" }).success).toBe(
      false,
    );
    expect(parcelQuerySchema.safeParse({ mode: "detail", objectId: -1 }).success).toBe(false);
  });
});
describe("public assessor normalization", () => {
  it("distinguishes zero from missing values and keeps lot units", () => {
    const result = normalizeParcelResponse(response());
    expect(result.collection.features[0]?.properties).toMatchObject({
      assessedValue: 0,
      buildingArea: null,
      lotSize: 1,
      lotUnits: "A",
      category: "residential",
    });
    expect(parcelBounds(result.collection.features[0]!)).toEqual([-71.36, 42.6, -71.35, 42.61]);
  });
  it("preserves multiple condominium assessments on the same footprint", () => {
    const features = normalizeParcelResponse(
      response([
        { OBJECTID: 1, TOWN_ID: 56, LOC_ID: "same", PROP_ID: "unit-A" },
        { OBJECTID: 2, TOWN_ID: 56, LOC_ID: "same", PROP_ID: "unit-B" },
      ]),
    ).collection.features;
    expect(features).toHaveLength(2);
    expect(features[0]?.properties.footprint).toEqual(features[1]?.properties.footprint);
    expect(features[0]?.properties.key).not.toEqual(features[1]?.properties.key);
    expect(parcelDisplayCollection({ type: "FeatureCollection", features }).features).toHaveLength(
      1,
    );
  });
  it("does not manufacture save identity or contact details for incomplete records", () => {
    const result = normalizeParcelResponse(
      response([{ OBJECTID: 3, LOC_ID: "fragment", TOTAL_VAL: null }]),
    );
    expect(result.collection.features[0]?.properties.key).toBeNull();
    expect(result.collection.features[0]?.properties).not.toHaveProperty("email");
    expect(result.collection.features[0]?.properties).not.toHaveProperty("phone");
  });
  it("surfaces transfer limits and does not convert ArcGIS error objects into empty results", () => {
    expect(
      normalizeParcelResponse({ ...response(), properties: { exceededTransferLimit: true } })
        .truncated,
    ).toBe(true);
    expect(() => normalizeParcelResponse({ error: { code: 400 } })).toThrow();
  });
  it("handles MultiPolygon bounds and skips null geometry without crashing", () => {
    const raw = response();
    const multi = {
      ...raw,
      features: [
        {
          ...raw.features[0],
          geometry: { type: "MultiPolygon", coordinates: [polygon.coordinates] },
        },
      ],
    };
    expect(parcelBounds(normalizeParcelResponse(multi).collection.features[0]!)).toEqual([
      -71.36, 42.6, -71.35, 42.61,
    ]);
    expect(
      normalizeParcelResponse({ ...raw, features: [{ ...raw.features[0], geometry: null }] })
        .collection.features,
    ).toEqual([]);
  });
});

it("extracts explicit towns for the single search field without guessing a default", () => {
  expect(searchLocation("HERITAGE DR, WOBURN, MA, 01801")).toEqual({
    town: "WOBURN",
    query: "HERITAGE DR",
  });
  expect(searchLocation("41 Westford St, Chelmsford")).toEqual({
    town: "Chelmsford",
    query: "41 Westford St",
  });
  expect(searchLocation("72-308-6, Chelmsford")).toEqual({ town: "Chelmsford", query: "72-308-6" });
  expect(searchLocation("Heritage Dr")).toBeNull();
  expect(searchLocation("Heritage Dr, MA")).toBeNull();
  expect(searchLocation("Main St, Boston, NY")).toBeNull();
  expect(addressSearchText("Heritage Dr, Woburn", "Woburn")).toBe("Heritage Dr, Woburn, MA");
});
it("supports statewide autocomplete while excluding other states and collection results", () => {
  expect(addressSuggestSchema.parse({ text: "Main St" }).town).toBe("");
  expect(
    normalizeAddressSuggestions({
      suggestions: [
        { text: "MAIN ST, WOBURN, MA, 01801", magicKey: "w" },
        { text: "MAIN ST, BOSTON, MA", magicKey: "b" },
        { text: "MAIN ST, ALBANY, NY", magicKey: "n" },
        { text: "MAIN ST, WOBURN, MA", magicKey: "collection", isCollection: true },
      ],
    }).map((s) => s.magicKey),
  ).toEqual(["w", "b"]);
});

it("searches Boston for Jamaica Plain address labels without changing the address", () => {
  const text = "2 BROWNSON TER, JAMAICA PLAIN, MA, 02130";
  expect(searchLocation(text)).toEqual({ town: "Boston", query: "2 BROWNSON TER" });
  expect(searchLocation("10 Main St, Dorchester, MA")).toEqual({
    town: "Boston",
    query: "10 Main St",
  });
  expect(searchLocation("10 Main St, Chestnut Hill, MA")?.town).toBe("Chestnut Hill");
  expect(searchLocation("10 Main St, Jamaica Plain, NY")).toBeNull();
  expect(
    normalizeAddressSuggestions({ suggestions: [{ text, magicKey: "jp" }] }, "Boston"),
  ).toEqual([{ text, magicKey: "jp" }]);
});
