import { gzipSync } from "node:zlib";
import { expect, it, vi } from "vitest";
import { getSupabaseAdmin } from "@/integrations/supabase/client.server";
import { readStoredPropertyCardPage, readStoredCardParcel } from "./parcel-town-snapshot.server";
import {
  catalogStreet,
  propertyCatalogPath,
  sortPropertyCatalog,
  type PropertyCatalogRow,
} from "./property-card-catalog";
import { townParcelChunkPath } from "./parcel-town-snapshot";

vi.mock("@/integrations/supabase/client.server", () => ({ getSupabaseAdmin: vi.fn() }));
const blob = (value: unknown) => new Blob([new Uint8Array(gzipSync(JSON.stringify(value)))]);

it("pages a saved catalog in numeric street order without reading geometry until opening a card", async () => {
  const townId = 160;
  const version = "a".repeat(64);
  const catalog = sortPropertyCatalog(
    Array.from({ length: 26 }, (_, index): PropertyCatalogRow => {
      const id = 26 - index;
      const address = `${id} CENTRAL ST`;
      return [id, null, address, catalogStreet("", address), "Single Family", "residential", 0];
    }),
  );
  const parcel = {
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        properties: { TOWN_ID: 160, OBJECTID: 25, SITE_ADDR: "25 CENTRAL ST" },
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

  const first = await readStoredPropertyCardPage(townId, "Central Street", 0);
  expect(first?.cards.map(({ properties }) => properties.objectId)).toEqual(
    Array.from({ length: 24 }, (_, index) => index + 1),
  );
  expect(first?.next).toBe(24);
  const second = await readStoredPropertyCardPage(townId, "Central St", 24);
  expect(second?.cards.map(({ properties }) => properties.objectId)).toEqual([25, 26]);
  expect(second?.next).toBeNull();
  expect(download).toHaveBeenCalledTimes(1);
  expect(maybeSingle).toHaveBeenCalledTimes(1);
  expect((await readStoredCardParcel(townId, version, 0, 25))?.properties.objectId).toBe(25);
  expect(download).toHaveBeenLastCalledWith(townParcelChunkPath(townId, version, 0));
});
