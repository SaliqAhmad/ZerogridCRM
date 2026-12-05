import { QueryClient } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";
import type { queryParcels } from "@/lib/parcels.functions";
import { DEFAULT_TOWN_ID, INITIAL_PARCEL_BOUNDS, nearbyParcelOptions, parcelSearchOptions } from "./startup";

it("shares the in-flight startup parcel request with the explorer", async () => {
  const result = {
    collection: { type: "FeatureCollection" as const, features: [] },
    truncated: false,
    retrievedAt: "2026-01-01T00:00:00Z",
    townId: DEFAULT_TOWN_ID,
  };
  const read = vi.fn<typeof queryParcels>().mockResolvedValue(result);
  const client = new QueryClient();
  const options = () =>
    nearbyParcelOptions(read, "workspace-1", DEFAULT_TOWN_ID, INITIAL_PARCEL_BOUNDS);

  const prefetch = client.prefetchQuery(options());
  await expect(client.fetchQuery(options())).resolves.toEqual(result);
  await prefetch;

  expect(read).toHaveBeenCalledExactlyOnceWith({
    signal: expect.any(AbortSignal),
    data: {
      orgId: "workspace-1",
      townId: DEFAULT_TOWN_ID,
      fullAssessments: true,
      query: { mode: "viewport", bounds: INITIAL_PARCEL_BOUNDS, category: "all" },
    },
  });
  client.clear();
});

it("shares hover and selection point requests without crossing workspaces or lookup scopes", async () => {
  const result = {
    collection: { type: "FeatureCollection" as const, features: [] },
    truncated: false,
    retrievedAt: "2026-01-01T00:00:00Z",
  };
  const point = { mode: "point" as const, longitude: -71.31, latitude: 42.63 };
  const read = vi.fn<typeof queryParcels>().mockResolvedValue(result);
  const client = new QueryClient();
  const hover = client.prefetchQuery(parcelSearchOptions(read, "workspace-1", point, null, DEFAULT_TOWN_ID));
  await expect(client.fetchQuery(parcelSearchOptions(read, "workspace-1", { ...point }, null, DEFAULT_TOWN_ID))).resolves.toEqual(result);
  await hover;
  expect(read).toHaveBeenCalledTimes(1);

  await client.fetchQuery(parcelSearchOptions(read, "workspace-2", point, null, DEFAULT_TOWN_ID));
  await client.fetchQuery(parcelSearchOptions(read, "workspace-1", point, DEFAULT_TOWN_ID));
  expect(read).toHaveBeenCalledTimes(3);
  client.clear();
});
