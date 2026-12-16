import { beforeEach, expect, it, vi } from "vitest";
import { normalizeParcelResponse, type ParcelResult } from "./parcels";
const mocks = vi.hoisted(() => ({ fetch: vi.fn(), map: vi.fn(), rpc: vi.fn() }));
vi.mock("./parcels.server", () => ({
  fetchStreetForAssignment: mocks.fetch,
  fetchStreetForParcel: mocks.map,
}));
vi.mock("@/integrations/supabase/client.server", () => ({
  getSupabaseAdmin: () => ({ rpc: () => ({ abortSignal: mocks.rpc }) }),
}));
import { loadStreetAssignment } from "./street-assignment.server";
function result(): ParcelResult & { label: string } {
  const parcels = normalizeParcelResponse({
    type: "FeatureCollection",
    features: [1, 2, 3, 4, 5].map((id) => ({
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
      properties: {
        OBJECTID: id,
        TOWN_ID: 56,
        PROP_ID: String(id),
        LOC_ID: `M_${id}`,
        USE_CODE: id === 3 ? "104" : "101",
        UNITS: id === 3 ? 4 : 1,
        SITE_ADDR: `${id} Pilot Street`,
      },
    })),
  });
  return { ...parcels, label: "Pilot Street" };
}
const request = { town: "Chelmsford", street: "Pilot Street" };
beforeEach(() => {
  mocks.fetch.mockReset();
  mocks.map.mockReset();
  mocks.rpc.mockReset();
});
it("excludes converted, archived and unconfirmed multifamily records and deduplicates parcel features", async () => {
  const data = result();
  const keys = data.collection.features.map((p) => p.properties.key!);
  data.collection.features.push(data.collection.features[0]!);
  mocks.fetch.mockResolvedValue(data);
  mocks.rpc.mockResolvedValue({
    data: [
      {
        key: keys[0],
        unit: "single",
        id: "existing",
        is_prelead: true,
        assigned_to: "sales",
        status: "new",
      },
      {
        key: keys[1],
        unit: "single",
        id: "lead",
        is_prelead: false,
        assigned_to: "sales",
        status: "qualified",
      },
      {
        key: keys[3],
        unit: "single",
        id: "archived",
        is_prelead: true,
        assigned_to: "sales",
        status: "lost",
      },
    ],
    error: null,
  });
  const preview = await loadStreetAssignment("org", request);
  expect(preview).toMatchObject({ unitReview: 1, converted: 1, archived: 1, assigned: 1 });
  expect(preview.targets).toHaveLength(2);
  expect(preview.targets[0]?.leadId).toBe("existing");
  expect(preview.targets[1]?.property?.key).toBe(keys[4]);
});
it("refuses incomplete street responses before any database assignment lookup", async () => {
  const data = result();
  mocks.fetch.mockResolvedValue({ ...data, truncated: true });
  await expect(loadStreetAssignment("org", request)).rejects.toThrow("incomplete");
  expect(mocks.rpc).not.toHaveBeenCalled();
});
it("reports missing setup explicitly and fingerprints ownership changes", async () => {
  const data = result();
  mocks.fetch.mockResolvedValue(data);
  mocks.rpc.mockResolvedValue({ data: null, error: { code: "PGRST202" } });
  await expect(loadStreetAssignment("org", request)).rejects.toThrow("0030");
  const row = {
    key: data.collection.features[0]!.properties.key!,
    unit: "single",
    id: "existing",
    is_prelead: true,
    status: "new",
    assigned_to: "a",
  };
  mocks.rpc.mockResolvedValue({ data: [row], error: null });
  const before = await loadStreetAssignment("org", request);
  mocks.rpc.mockResolvedValue({ data: [{ ...row, assigned_to: "b" }], error: null });
  expect((await loadStreetAssignment("org", request)).fingerprint).not.toBe(before.fingerprint);
});

it("routes a map selection through the same assignment and fingerprint checks", async () => {
  const data = result();
  mocks.map.mockResolvedValue(data);
  mocks.fetch.mockResolvedValue(data);
  mocks.rpc.mockResolvedValue({ data: [], error: null });
  const map = await loadStreetAssignment("org", { objectId: 1, expectedFootprint: "selected" });
  const typed = await loadStreetAssignment("org", request);
  expect(map).toEqual(typed);
  expect(mocks.map).toHaveBeenCalledWith(1, "selected", expect.any(AbortSignal));
});

it("keeps nonresidential assessments out of the residential street preview", async () => {
  const data = result();
  const mixedUse = data.collection.features[0]!.properties;
  mixedUse.category = "commercial";
  mixedUse.useDescription = "Mixed use";
  mixedUse.residentialArea = 1000;
  mocks.fetch.mockResolvedValue(data);
  mocks.rpc.mockResolvedValue({ data: [], error: null });

  const scoped = await loadStreetAssignment("org", { ...request, residentialOnly: true });
  const unscoped = await loadStreetAssignment("org", request);
  expect(scoped.unitReview).toBe(1);
  expect(unscoped.unitReview).toBe(2);
  expect(scoped.targets.map(({ address }) => address)).toEqual([
    "2 Pilot Street",
    "4 Pilot Street",
    "5 Pilot Street",
  ]);
});

it("loads full snapshots only for new households when confirming a catalog preview", async () => {
  const data = result();
  const snapshots = vi.fn(
    async (ids: Set<number>) =>
      new Map(
        data.collection.features
          .filter((f) => ids.has(f.properties.objectId))
          .map((f) => [f.properties.objectId, f]),
      ),
  );
  mocks.fetch.mockResolvedValue({
    ...data,
    snapshots,
    collection: { features: data.collection.features.map(({ properties }) => ({ properties })) },
  });
  mocks.rpc.mockResolvedValue({
    data: [
      {
        key: data.collection.features[0]!.properties.key,
        unit: "single",
        id: "existing",
        is_prelead: true,
        status: "new",
        assigned_to: null,
      },
    ],
    error: null,
  });
  const preview = await loadStreetAssignment("org", request);
  expect(snapshots).not.toHaveBeenCalled();
  const confirmed = await loadStreetAssignment("org", request, true);
  expect(confirmed.fingerprint).toBe(preview.fingerprint);
  expect(snapshots).toHaveBeenCalledWith(new Set([2, 4, 5]));
  expect(confirmed.targets[1]!.property!.snapshot).toEqual(data.collection.features[1]);
  snapshots.mockResolvedValueOnce(new Map());
  await expect(loadStreetAssignment("org", request, true)).rejects.toThrow(
    "Street records changed",
  );
});
