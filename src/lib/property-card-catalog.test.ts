import { gzipSync } from "node:zlib";
import { expect, it, vi } from "vitest";
import { getSupabaseAdmin } from "@/integrations/supabase/client.server";
import {
  readStoredPropertyCardPage,
  readStoredCardParcel,
  readStoredExactProperty,
  readStoredAssessmentByKey,
} from "./parcel-town-snapshot.server";
import { exactPropertyAddress } from "./exact-property-address";
import {
  catalogPreviewPath,
  readCatalogPreview,
  propertyCatalogPage,
  catalogStreet,
  propertyCatalogPath,
  searchPropertyCatalog,
  sortPropertyCatalog,
  type PropertyCatalogRow,
} from "./property-card-catalog";
import { townParcelChunkPath } from "./parcel-town-snapshot";

it("matches the Boston parcel shorthand TE against Terrace and TER", () => {
  const row: PropertyCatalogRow = [2, null, "2 BROWNSON TE", "BROWNSON TE", "", "residential", 0];
  const rows = [
    row,
    [3, null, "3 BROWNSON TE", "BROWNSON TE", "", "residential", 0] satisfies PropertyCatalogRow,
  ];
  expect(exactPropertyAddress(rows, "2 BROWNSON TER")).toBe(row);
  expect(exactPropertyAddress(rows, "2 Brownson Terrace")).toBe(row);
  expect(searchPropertyCatalog(rows, "Brownson Terrace")).toEqual(rows);
  expect(searchPropertyCatalog(rows, "2 Brownson TER")).toEqual([row]);
});
vi.mock("@/integrations/supabase/client.server", () => ({ getSupabaseAdmin: vi.fn() }));
const blob = (value: unknown) => new Blob([new Uint8Array(gzipSync(JSON.stringify(value)))]);

it("pages a saved catalog in numeric street order without reading geometry until opening a card", async () => {
  const townId = 160;
  const version = "a".repeat(64);
  const key = '[160,"lot","25"]';
  const ambiguousKey = '[160,"lot","duplicate"]';
  const catalog = sortPropertyCatalog(
    Array.from({ length: 26 }, (_, index): PropertyCatalogRow => {
      const id = 26 - index;
      const address = `${id} CENTRAL ST`;
      return [
        id,
        id === 25 ? key : null,
        address,
        catalogStreet("", address),
        "Single Family",
        "residential",
        0,
      ];
    }),
  );
  catalog.splice(
    2,
    0,
    [100, ambiguousKey, "2A CENTRAL ST", "CENTRAL ST", "General Office Buildings", "commercial", 0],
    [101, ambiguousKey, "2B CENTRAL ST", "CENTRAL ST", "Industrial Warehouse", "industrial", 0],
    [102, null, "2C CENTRAL ST", "CENTRAL ST", "Undevelopable Residential Land", "residential", 0],
    [103, null, "2D CENTRAL ST", "CENTRAL ST", "Mixed Use Primarily Residential", "other", 0],
  );
  const parcel = {
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        properties: {
          TOWN_ID: 160,
          OBJECTID: 25,
          SITE_ADDR: "25 CENTRAL ST",
          LOC_ID: "lot",
          PROP_ID: "25",
        },
        geometry: {
          type: "Polygon",
          coordinates: [
            [
              [-71.3, 42.6],
              [-71.2, 42.6],
              [-71.2, 42.7],
              [-71.3, 42.6],
            ],
          ],
        },
      },
    ],
  };
  const download = vi.fn(async (path: string) => {
    if (path === propertyCatalogPath(townId, version)) return { data: blob(catalog), error: null };
    if (path === townParcelChunkPath(townId, version, 0))
      return { data: blob(parcel), error: null };
    return { data: null, error: { statusCode: "404", message: "Object not found" } };
  });
  const maybeSingle = vi.fn().mockResolvedValue({ data: { version, chunk_count: 1 }, error: null });
  vi.mocked(getSupabaseAdmin).mockReturnValue({
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle }) }) }),
    storage: { from: () => ({ download }) },
  } as unknown as ReturnType<typeof getSupabaseAdmin>);

  const first = await readStoredPropertyCardPage(townId, "", 0, true);
  expect(first?.cards.map(({ properties }) => properties.objectId)).toEqual(
    Array.from({ length: 24 }, (_, index) => index + 1),
  );
  expect(first?.next).toBe(24);
  const second = await readStoredPropertyCardPage(townId, "Central Street", 24, true);
  expect(second?.cards.map(({ properties }) => properties.objectId)).toEqual([25, 26]);
  expect(second?.next).toBeNull();
  const unfiltered = await readStoredPropertyCardPage(townId, "2A Central St", 0);
  expect(unfiltered?.cards[0]?.properties.category).toBe("commercial");
  expect(download).toHaveBeenNthCalledWith(1, catalogPreviewPath(townId, version, 24));
  expect(download).toHaveBeenCalledTimes(2);
  expect(maybeSingle).toHaveBeenCalledTimes(1);
  expect((await readStoredCardParcel(townId, version, 0, 25))?.properties.objectId).toBe(25);
  expect(download).toHaveBeenLastCalledWith(townParcelChunkPath(townId, version, 0));
  expect((await readStoredExactProperty(townId, "25 Central Street"))?.properties.objectId).toBe(
    25,
  );
  expect(await readStoredExactProperty(townId, "25 Central")).toBeNull();
  expect((await readStoredAssessmentByKey(townId, key))?.feature.properties.key).toBe(key);
  expect(await readStoredAssessmentByKey(townId, ambiguousKey)).toBeNull();
});

it("opens only a complete unique address and preserves ambiguity across units", () => {
  const rows: PropertyCatalogRow[] = [
    [1, null, "9 MAIN ST", "MAIN ST", "", "residential", 0],
    [2, null, "10 MAIN ST", "MAIN ST", "", "residential", 0],
    [3, null, "10 MAIN ST #2", "MAIN ST", "", "residential", 0],
    [4, null, "11 MAIN ST #2", "MAIN ST", "", "residential", 0],
  ];
  expect(exactPropertyAddress(rows, "9 Main Street")?.[0]).toBe(1);
  expect(exactPropertyAddress(rows, "Main Street")).toBeNull();
  expect(exactPropertyAddress(rows, "9 Main")).toBeNull();
  expect(exactPropertyAddress(rows, "9 Main St #")).toBeNull();
  expect(exactPropertyAddress(rows, "10 Main St")).toBeNull();
  expect(exactPropertyAddress(rows, "10 Main Street Apt 2")?.[0]).toBe(3);
  expect(exactPropertyAddress(rows, "11 Main St")).toBeNull();
  expect(exactPropertyAddress([...rows, rows[0]!], "9 Main St")).toBeNull();
});

it("pages qualified addresses without scanning past the next eligible match", () => {
  const rows: PropertyCatalogRow[] = Array.from({ length: 8 }, (_, i) => [
    i + 1,
    null,
    i + 1 + " MAIN ST",
    "MAIN ST",
    i === 1 ? "Vacant" : "House",
    "residential",
    0,
  ]);
  const guarded = [...rows];
  Object.defineProperty(guarded, 5, {
    get() {
      throw new Error("unnecessary scan");
    },
  });
  expect(propertyCatalogPage(guarded, "Main Street", 0, 3, true)).toEqual({
    page: [rows[0], rows[2], rows[3]],
    next: 3,
  });
  expect(propertyCatalogPage(rows, "Main", 3, 4, true)).toEqual({
    page: rows.slice(4),
    next: null,
  });
  expect(propertyCatalogPage(rows, "2 Main", 0, 3, false)).toEqual({ page: [rows[1]], next: null });
  expect(propertyCatalogPage(rows, "", 10, 3, true)).toEqual({ page: [], next: null });
});

it("uses a versioned first page without downloading the town catalog", async () => {
  const townId = 35,
    version = "current";
  const rows = Array.from({ length: 25 }, (_, i) => [
    i + 1,
    null,
    "House " + i,
    "Street",
    "House",
    "residential",
    0,
  ]);
  const payload = { townId, version, rows, complete: false };
  const download = vi.fn(async () => ({ data: blob(payload), error: null }));
  vi.mocked(getSupabaseAdmin).mockReturnValue({
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data: { version, chunk_count: 1 }, error: null }),
        }),
      }),
    }),
    storage: { from: () => ({ download }) },
  } as unknown as ReturnType<typeof getSupabaseAdmin>);
  const first = await readStoredPropertyCardPage(townId, "", 0, true);
  expect(first?.cards).toHaveLength(24);
  expect(first?.next).toBe(24);
  expect(await readStoredPropertyCardPage(townId, "", 0, true)).toEqual(first);
  expect(download).toHaveBeenCalledTimes(1);
  expect(download).toHaveBeenCalledWith(catalogPreviewPath(townId, version, 24));
  expect(readCatalogPreview(payload, townId, "other", 24)).toBeNull();
  expect(readCatalogPreview({ ...payload, complete: true }, townId, version, 24)).toBeNull();
  expect(
    readCatalogPreview({ ...payload, rows: rows.slice(0, 24) }, townId, version, 24),
  ).toBeNull();
});
