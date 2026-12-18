import {
  readStoredPropertyCardPage,
  readStoredAssessmentByKey,
  readStoredStreet,
  readStoredPropertyCatalog,
} from "./parcel-town-snapshot.server";
import { suggestParcelPilot } from "./parcel-pilot.server";
import { beforeEach, expect, it, vi } from "vitest";
import {
  getPropertyCards,
  linkPropertyLead,
  getPropertyProspect,
  listPropertyProspects,
  removePropertyProspect,
  savePropertyProspect,
  suggestParcelAddresses,
  getParcelAssessorRecord,
  getNearbyParcels,
  getSavedAssessmentParcel,
  queryParcels,
} from "./parcels.functions";
import { queryParcelPilot, readParcelOutlines } from "./parcel-pilot.server";
import { fetchAssessorRecord } from "./assessor.server";
import {
  fetchAddressSuggestions,
  fetchParcels,
  fetchUniqueParcelsByKeys,
  findMunicipalityByPoint,
  requireParcelAccess,
} from "./parcels.server";
import { requireAssignedCrmAccessReady } from "./record-access.server";
import { unpackViewport } from "./parcel-viewport";
import { requireOrgMembership } from "./org.server";
import { getSupabaseAdmin } from "@/integrations/supabase/client.server";

vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    let validate = (input: unknown): unknown => input;
    const chain = {
      middleware: () => chain,
      validator: (fn: typeof validate) => {
        validate = fn;
        return chain;
      },
      handler:
        (fn: (args: { data: unknown; context: unknown }) => unknown) =>
        (args: { data: unknown; context: unknown }) =>
          fn({ ...args, data: validate(args.data) }),
    };
    return chain;
  },
}));
// Record-level authorization is exercised independently in record-access.server.test.ts and SQL integration checks.
vi.mock("./record-access.server", () => ({
  requireAssignedCrmAccessReady: vi.fn(),
  crmReadClientForMember: async () =>
    (await import("@/integrations/supabase/client.server")).getSupabaseAdmin(),
  crmReadClient: async () =>
    (await import("@/integrations/supabase/client.server")).getSupabaseAdmin(),
  requireEstimateRecord: vi.fn(),
  requireLeadRecord: vi.fn(),
  requireParcelAssignment: vi.fn(),
}));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
vi.mock("@/integrations/supabase/client.server", () => ({ getSupabaseAdmin: vi.fn() }));
vi.mock("./org.server", () => ({ requireOrgMembership: vi.fn() }));
vi.mock("./assessor.server", () => ({ fetchAssessorRecord: vi.fn() }));
vi.mock("./parcel-pilot.server", async (original) => ({
  ...(await original<typeof import("./parcel-pilot.server")>()),
  suggestParcelPilot: vi.fn().mockResolvedValue(null),
  queryParcelPilot: vi.fn(),
  readParcelOutlines: vi.fn(),
}));
vi.mock("./parcels.server", async (original) => ({
  ...(await original<typeof import("./parcels.server")>()),
  suggestParcelTowns: vi.fn().mockResolvedValue([]),
  requireParcelAccess: vi.fn(),
  fetchParcels: vi.fn(),
  findMunicipalityByPoint: vi.fn().mockResolvedValue(null),
  fetchUniqueParcelsByKeys: vi.fn().mockResolvedValue(new Map()),
  fetchAddressSuggestions: vi.fn(),
}));
const orgId = "11111111-1111-4111-8111-111111111111";
const id = "22222222-2222-4222-8222-222222222222";
type Handler = (args: { data: unknown; context: unknown }) => Promise<unknown>;
const call = (fn: unknown, data: unknown, context = { userId: "actor", supabase: {} }) =>
  (fn as Handler)({ data, context });
it("checks organization access before querying autocomplete", async () => {
  vi.mocked(requireParcelAccess).mockRejectedValueOnce(new Error("denied"));
  await expect(
    call(suggestParcelAddresses, { orgId, search: { town: "Chelmsford", text: "41 Wes" } }),
  ).rejects.toThrow("denied");
  expect(fetchAddressSuggestions).not.toHaveBeenCalled();
});
function query(result: unknown) {
  const q = {
    select: vi.fn(),
    eq: vi.fn(),
    order: vi.fn(),
    range: vi.fn(),
    upsert: vi.fn(),
    delete: vi.fn(),
    update: vi.fn(),
    is: vi.fn(),
    maybeSingle: vi.fn().mockResolvedValue(result),
  };
  for (const fn of [q.select, q.eq, q.order, q.delete, q.update, q.is]) fn.mockReturnValue(q);
  q.range.mockResolvedValue(result);
  q.upsert.mockReturnValue(q);
  const client = { from: vi.fn().mockReturnValue(q) };
  return { q, client };
}
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireParcelAccess).mockResolvedValue({ access: {} } as Awaited<
    ReturnType<typeof requireParcelAccess>
  >);
});

it("distinguishes an unsaved property from a workspace without saved prospects", async () => {
  const missingTable = query({ error: { code: "42P01" }, data: null });
  const emptyTable = query({ error: null, data: null });
  vi.mocked(getSupabaseAdmin)
    .mockReturnValueOnce(missingTable.client as unknown as ReturnType<typeof getSupabaseAdmin>)
    .mockReturnValueOnce(emptyTable.client as unknown as ReturnType<typeof getSupabaseAdmin>);
  const data = { orgId, key: "160:assessment" };
  await expect(call(getPropertyProspect, data)).resolves.toEqual({
    prospect: null,
    unavailable: true,
  });
  await expect(call(getPropertyProspect, data)).resolves.toEqual({
    prospect: null,
    unavailable: false,
  });
});

const lowellPoint = { mode: "point", longitude: -71.31, latitude: 42.63 } as const;
const lowellInput = { orgId, query: lowellPoint, pointTownHint: 160 };
const emptySnapshot = {
  collection: { type: "FeatureCollection" as const, features: [] },
  retrievedAt: "2026-11-20",
  truncated: false,
};

it("returns a Lowell assessment from the snapshot without requesting live MassGIS", async () => {
  const result = {
    ...emptySnapshot,
    collection: {
      ...emptySnapshot.collection,
      features: [{ properties: { townId: 160, objectId: 1 } }],
    },
  } as Awaited<ReturnType<typeof fetchParcels>>;
  vi.mocked(queryParcelPilot).mockResolvedValueOnce(result);
  await expect(call(queryParcels, lowellInput)).resolves.toEqual(result);
  expect(queryParcelPilot).toHaveBeenCalledWith(160, lowellPoint);
  expect(fetchParcels).not.toHaveBeenCalled();
});

it.each(["missing", "empty", "error"])(
  "uses statewide MassGIS when Lowell's snapshot is %s",
  async (scenario) => {
    if (scenario === "error")
      vi.mocked(queryParcelPilot).mockRejectedValueOnce(new Error("storage unavailable"));
    else
      vi.mocked(queryParcelPilot).mockResolvedValueOnce(
        scenario === "empty" ? emptySnapshot : null,
      );
    vi.mocked(fetchParcels).mockResolvedValueOnce(emptySnapshot);
    await expect(call(queryParcels, lowellInput)).resolves.toEqual(emptySnapshot);
    expect(fetchParcels).toHaveBeenCalledExactlyOnceWith(lowellPoint, undefined);
  },
);

it("authorizes the workspace before attempting a Lowell snapshot read", async () => {
  vi.mocked(requireParcelAccess).mockRejectedValueOnce(new Error("denied"));
  await expect(call(queryParcels, lowellInput)).rejects.toThrow("denied");
  expect(queryParcelPilot).not.toHaveBeenCalled();
  expect(fetchParcels).not.toHaveBeenCalled();
});

it("falls back when a Lowell snapshot read stalls", async () => {
  vi.useFakeTimers();
  try {
    vi.mocked(queryParcelPilot).mockImplementationOnce(() => new Promise(() => {}));
    vi.mocked(fetchParcels).mockResolvedValueOnce(emptySnapshot);
    const pending = call(queryParcels, lowellInput);
    await vi.advanceTimersByTimeAsync(24);
    expect(fetchParcels).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await expect(pending).resolves.toEqual(emptySnapshot);
    expect(fetchParcels).toHaveBeenCalledExactlyOnceWith(lowellPoint, undefined);
  } finally {
    vi.useRealTimers();
  }
});

it("checks access and rejects stale parcel IDs before consulting the assessor", async () => {
  const input = { orgId, objectId: 17, expectedKey: "selected" };
  vi.mocked(requireParcelAccess).mockRejectedValueOnce(new Error("denied"));
  await expect(call(getParcelAssessorRecord, input)).rejects.toThrow("denied");
  expect(fetchParcels).not.toHaveBeenCalled();
  vi.mocked(fetchParcels).mockResolvedValueOnce({
    collection: {
      type: "FeatureCollection",
      features: [{ properties: { key: "different", townId: 160 } }],
    },
  } as Awaited<ReturnType<typeof fetchParcels>>);
  await expect(call(getParcelAssessorRecord, input)).resolves.toEqual({ status: "unmatched" });
  expect(fetchAssessorRecord).not.toHaveBeenCalled();
});
it("never creates a privileged client for a denied write", async () => {
  vi.mocked(requireParcelAccess).mockRejectedValueOnce(new Error("denied"));
  await expect(call(removePropertyProspect, { orgId, id })).rejects.toThrow("denied");
  expect(getSupabaseAdmin).not.toHaveBeenCalled();
});
it("degrades gracefully for unapplied schema and scopes paginated reads", async () => {
  const f = query({ data: null, error: { code: "PGRST205" } });
  vi.mocked(getSupabaseAdmin).mockReturnValue(
    f.client as unknown as ReturnType<typeof getSupabaseAdmin>,
  );
  await expect(
    call(listPropertyProspects, { orgId, page: 2, residentialOnly: true }),
  ).resolves.toEqual({
    prospects: [],
    unavailable: true,
    total: 0,
  });
  expect(f.q.eq).toHaveBeenCalledWith("org_id", orgId);
  expect(f.q.eq).toHaveBeenCalledWith("snapshot->properties->>category", "residential");
  expect(f.q.range).toHaveBeenCalledWith(50, 99);
});
it("uses a count-only request for the Saved badge without fetching snapshot rows", async () => {
  const f = query({ data: null, count: 75, error: null });
  vi.mocked(getSupabaseAdmin).mockReturnValue(f.client as never);
  await expect(
    call(listPropertyProspects, { orgId, residentialOnly: true, countOnly: true }),
  ).resolves.toEqual({ prospects: [], unavailable: false, total: 75 });
  expect(f.q.select).toHaveBeenCalledWith(expect.any(String), { count: "exact", head: true });
  expect(f.q.eq).toHaveBeenCalledWith("org_id", orgId);
  expect(f.q.eq).toHaveBeenCalledWith("snapshot->properties->>category", "residential");
});
it("does not suppress real storage errors", async () => {
  const f = query({ data: null, error: { code: "42501" } });
  vi.mocked(getSupabaseAdmin).mockReturnValue(
    f.client as unknown as ReturnType<typeof getSupabaseAdmin>,
  );
  await expect(call(listPropertyProspects, { orgId })).rejects.toThrow("Could not load");
});
it("rejects republished object IDs before writing a different assessment", async () => {
  await expect(
    call(savePropertyProspect, { orgId, objectId: 1, expectedKey: "original" }),
  ).rejects.toThrow("source record changed");
  expect(getSupabaseAdmin).not.toHaveBeenCalled();
});
it("saves the current assessment when MassGIS has reassigned the object ID", async () => {
  const expectedKey = '[160,"location","assessment"]';
  const current = { properties: { key: expectedKey, objectId: 2 } } as Awaited<
    ReturnType<typeof fetchParcels>
  >["collection"]["features"][number];
  const prospect = { id, parcel_key: expectedKey, snapshot: current };
  const storage = query({ error: null, data: prospect });
  vi.mocked(getSupabaseAdmin).mockReturnValue(
    storage.client as unknown as ReturnType<typeof getSupabaseAdmin>,
  );
  vi.mocked(fetchUniqueParcelsByKeys).mockResolvedValueOnce(new Map([[expectedKey, current]]));

  await expect(call(savePropertyProspect, { orgId, objectId: 1, expectedKey })).resolves.toEqual({
    ok: true,
    prospect,
  });

  expect(fetchUniqueParcelsByKeys).toHaveBeenCalledWith([expectedKey]);
  expect(fetchParcels).not.toHaveBeenCalled();
  expect(storage.q.upsert).toHaveBeenCalledWith(
    expect.objectContaining({ parcel_key: expectedKey, snapshot: current }),
    expect.anything(),
  );
});
it("saves only fresh upstream data and does not overwrite a prior CRM link on repeated saves", async () => {
  const f = query({ error: null });
  vi.mocked(getSupabaseAdmin).mockReturnValue(
    f.client as unknown as ReturnType<typeof getSupabaseAdmin>,
  );
  const feature = { properties: { key: "original" } } as Awaited<
    ReturnType<typeof fetchParcels>
  >["collection"]["features"][number];
  const existing = { id, parcel_key: "original", lead_id: id };
  vi.mocked(fetchUniqueParcelsByKeys).mockResolvedValueOnce(new Map([["original", feature]]));
  f.q.maybeSingle
    .mockResolvedValueOnce({ error: null, data: null })
    .mockResolvedValueOnce({ error: null, data: existing });
  await expect(
    call(savePropertyProspect, {
      orgId,
      objectId: 1,
      expectedKey: "original",
      snapshot: "forged",
    }),
  ).resolves.toEqual({ ok: true, prospect: existing });
  expect(f.q.upsert).toHaveBeenCalledWith(
    {
      org_id: orgId,
      parcel_key: "original",
      snapshot: feature,
      retrieved_at: expect.any(String),
      created_by: "actor",
    },
    { onConflict: "org_id,parcel_key", ignoreDuplicates: true },
  );
  expect(f.q.eq).toHaveBeenCalledWith("org_id", orgId);
  expect(f.q.eq).toHaveBeenCalledWith("parcel_key", "original");
});
it("verifies actual removal with both organization and record scopes", async () => {
  const f = query({ data: null, error: null });
  vi.mocked(getSupabaseAdmin).mockReturnValue(
    f.client as unknown as ReturnType<typeof getSupabaseAdmin>,
  );
  await expect(call(removePropertyProspect, { orgId, id })).rejects.toThrow(
    "Saved property unavailable",
  );
  expect(f.q.eq).toHaveBeenCalledWith("org_id", orgId);
  expect(f.q.eq).toHaveBeenCalledWith("id", id);
  expect(f.client.from).toHaveBeenCalledExactlyOnceWith("property_prospects");
});
it("rejects a lead from another organization without updating prospects", async () => {
  const f = query({ data: null, error: null });
  await expect(
    call(linkPropertyLead, { orgId, id, leadId: id }, { userId: "actor", supabase: f.client }),
  ).rejects.toThrow("active lead");
  expect(requireOrgMembership).toHaveBeenCalledWith(f.client, "actor", orgId, "leads.edit");
  expect(f.q.eq).toHaveBeenCalledWith("org_id", orgId);
  // No storage mutation is issued.
});

vi.mock("./parcel-town-snapshot.server", async (original) => ({
  ...(await original<typeof import("./parcel-town-snapshot.server")>()),
  readStoredAssessmentByKey: vi.fn(),
  readStoredStreet: vi.fn().mockResolvedValue(null),
  readStoredPropertyCardPage: vi.fn(),
  readStoredPropertyCatalog: vi.fn().mockResolvedValue(null),
}));
it("serves a saved Lowell street without querying MassGIS", async () => {
  const result = {
    townId: 160,
    collection: { type: "FeatureCollection", features: [] },
    scope: { kind: "street" },
  };
  vi.mocked(readStoredStreet).mockResolvedValueOnce(result as never);
  expect(
    await call(queryParcels, {
      orgId,
      query: {
        mode: "search",
        town: "Lowell",
        term: "Gorham Street, Lowell",
        field: "address",
        category: "all",
      },
    }),
  ).toEqual(result);
  expect(readStoredStreet).toHaveBeenCalledWith(160, "Gorham Street, Lowell");
  expect(fetchParcels).not.toHaveBeenCalled();
});
it("keeps street autocomplete from the saved catalog", async () => {
  vi.mocked(readStoredPropertyCatalog).mockResolvedValueOnce({
    version: "test",
    rows: [
      [1, "key1", "10 GORHAM ST", "GORHAM ST", "Residential", "residential", 0],
      [2, "key2", "12 GORHAM ST", "GORHAM ST", "Residential", "residential", 0],
    ],
  });
  const result = await call(suggestParcelAddresses, {
    orgId,
    search: { town: "Lowell", text: "Gor", includeTowns: true },
  });
  expect(result).toEqual([
    { text: "Gorham Street, Lowell, MA", magicKey: "monthly-parcels:street:GORHAM STREET" },
  ]);
  expect(fetchAddressSuggestions).not.toHaveBeenCalled();
});
it("resolves the viewport town from map center when searching streets after panning", async () => {
  vi.mocked(findMunicipalityByPoint).mockResolvedValueOnce({ id: 56, name: "CHELMSFORD" });
  vi.mocked(fetchAddressSuggestions).mockResolvedValueOnce([
    { text: "BOSTON RD, CHELMSFORD, MA, 01824", magicKey: "k1" },
  ]);
  const result = await call(suggestParcelAddresses, {
    orgId,
    search: { town: "", text: "Boston", includeTowns: true, center: [-71.367, 42.6] },
  });
  expect(findMunicipalityByPoint).toHaveBeenCalledWith([-71.367, 42.6], expect.any(AbortSignal));
  expect(fetchAddressSuggestions).toHaveBeenCalledWith({ town: "CHELMSFORD", text: "Boston" });
  expect(result).toEqual([{ text: "BOSTON RD, CHELMSFORD, MA, 01824", magicKey: "k1" }]);
});
it("falls back to statewide suggestions when the current town has no street match", async () => {
  vi.mocked(findMunicipalityByPoint).mockResolvedValueOnce({ id: 347, name: "WOBURN" });
  vi.mocked(suggestParcelPilot).mockResolvedValueOnce([]);
  vi.mocked(fetchAddressSuggestions)
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([{ text: "CIDALIA DR, LOWELL, MA, 01854", magicKey: "k2" }]);
  const result = await call(suggestParcelAddresses, {
    orgId,
    search: { town: "", text: "cidalia", includeTowns: true, center: [-71.152, 42.479] },
  });
  expect(fetchAddressSuggestions).toHaveBeenNthCalledWith(1, { town: "WOBURN", text: "cidalia" });
  expect(fetchAddressSuggestions).toHaveBeenNthCalledWith(2, { town: "", text: "cidalia" });
  expect(result).toEqual([{ text: "CIDALIA DR, LOWELL, MA, 01854", magicKey: "k2" }]);
});

it("counts and paginates Saved only after filtering to the current user's assigned properties", async () => {
  const saved = query({ data: [], error: null, count: 3 });
  const key = '[160,"182_2675","598"]';
  const assigned = query({ data: [{ property_key: key }], error: null });
  const leadQuery = Object.assign(assigned.q, {
    not: vi.fn().mockReturnThis(),
    in: vi.fn().mockReturnThis(),
  });
  const savedQuery = Object.assign(saved.q, { filter: vi.fn().mockReturnThis() });
  vi.mocked(getSupabaseAdmin).mockReturnValue({
    from: vi.fn().mockReturnValue(savedQuery),
  } as never);
  await expect(
    call(listPropertyProspects, { orgId, mine: true }, {
      userId: "actor",
      supabase: { from: vi.fn().mockReturnValue(leadQuery) },
    } as never),
  ).resolves.toEqual({ prospects: [], unavailable: false, total: 3 });
  expect(assigned.q.eq).toHaveBeenCalledWith("assigned_to", "actor");
  expect(savedQuery.filter).toHaveBeenCalledWith(
    "parcel_key",
    "in",
    String.raw`("[160,\"182_2675\",\"598\"]")`,
  );
  expect(saved.q.range).toHaveBeenCalledWith(0, 49);
});

it("checks CRM access before fetching any viewport and falls back on a failed storage read", async () => {
  const data = {
    orgId,
    townId: 160,
    bounds: [-71.315, 42.63, -71.304, 42.637],
  };
  vi.mocked(requireAssignedCrmAccessReady).mockRejectedValueOnce(new Error("unavailable"));
  await expect(call(getNearbyParcels, data)).rejects.toThrow("unavailable");
  expect(queryParcelPilot).not.toHaveBeenCalled();
  expect(fetchParcels).not.toHaveBeenCalled();
  vi.mocked(queryParcelPilot).mockRejectedValueOnce(new Error("storage"));
  vi.mocked(fetchParcels).mockResolvedValueOnce(emptySnapshot);
  expect(unpackViewport((await call(getNearbyParcels, data)) as string)).toEqual(emptySnapshot);
  const query = {
    mode: "viewport",
    bounds: data.bounds,
    category: "residential",
  };
  expect(queryParcelPilot).toHaveBeenCalledWith(160, query, true, undefined, {
    knownVersion: undefined,
    cached: undefined,
  });
  expect(fetchParcels).toHaveBeenCalledWith(query, 160);
});

it("restores detail facts from an exact pilot match when the saved catalog misses", async () => {
  vi.mocked(readStoredAssessmentByKey).mockResolvedValue(null);
  const data = { orgId, townId: 160, key: "unit2", objectId: 17 };
  const feature = {
    properties: { objectId: 17, key: "unit2", owner: "Fixture owner", townId: 160 },
  };
  vi.mocked(queryParcelPilot).mockResolvedValue({
    ...emptySnapshot,
    collection: { type: "FeatureCollection", features: [feature] },
  } as Awaited<ReturnType<typeof queryParcelPilot>>);
  expect(await call(getSavedAssessmentParcel, data)).toEqual(feature);
  expect(await call(getSavedAssessmentParcel, { ...data, key: "unit1" })).toBeNull();
});
it("never calls live MassGIS for a speculative preload", async () => {
  vi.mocked(queryParcelPilot).mockResolvedValueOnce(null);
  await expect(
    call(getNearbyParcels, {
      orgId,
      townId: 160,
      bounds: [-71.31, 42.63, -71.308, 42.632],
      preload: true,
    }),
  ).rejects.toThrow("preloading");
  expect(fetchParcels).not.toHaveBeenCalled();
});

it("streams preview and assessment data after access checks, tolerating tile failures", async () => {
  vi.stubEnv("PARCEL_VECTOR_TILES", "1");
  try {
    const data = { orgId, townId: 160, bounds: [-71.315, 42.63, -71.304, 42.637], outlines: true };
    vi.mocked(requireAssignedCrmAccessReady).mockRejectedValueOnce(new Error("unavailable"));
    await expect(call(getNearbyParcels, data)).rejects.toThrow("unavailable");
    expect(readParcelOutlines).not.toHaveBeenCalled();
    vi.mocked(readParcelOutlines).mockRejectedValueOnce(new Error("storage"));
    let finish!: () => void;
    vi.mocked(queryParcelPilot).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = () => resolve(emptySnapshot);
        }),
    );
    const result = (await call(getNearbyParcels, data)) as {
      outlines: Promise<unknown[]>;
      viewport: Promise<string>;
    };
    expect(await result.outlines).toEqual([]);
    finish();
    expect(unpackViewport(await result.viewport)).toEqual(emptySnapshot);
    vi.mocked(queryParcelPilot).mockResolvedValueOnce(emptySnapshot);
    expect(
      typeof (await call(getNearbyParcels, { ...data, cached: [0], knownVersion: "a".repeat(64) })),
    ).toBe("string");
    expect(readParcelOutlines).toHaveBeenCalledTimes(1);
  } finally {
    vi.unstubAllEnvs();
  }
});

it.each([35, 347])("keeps the Lowell preview disabled for town %i", async (townId) => {
  vi.stubEnv("PARCEL_VECTOR_TILES", "1");
  try {
    vi.mocked(queryParcelPilot).mockResolvedValueOnce(emptySnapshot);
    const result = await call(getNearbyParcels, {
      orgId,
      townId,
      bounds: [-71.315, 42.63, -71.304, 42.637],
      outlines: true,
    });
    expect(typeof result).toBe("string");
    expect(readParcelOutlines).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllEnvs();
  }
});

it("limits household discovery summaries to admins and skips all enrichment", async () => {
  const input = { orgId, townId: 160, text: " Main ", offset: 24, summaryOnly: true };
  const authorize = (role: string) =>
    vi
      .mocked(requireParcelAccess)
      .mockResolvedValueOnce({ access: { role } } as Awaited<
        ReturnType<typeof requireParcelAccess>
      >);
  authorize("sales");
  await expect(call(getPropertyCards, input)).rejects.toThrow("Administrator");
  expect(readStoredPropertyCardPage).not.toHaveBeenCalled();
  authorize("admin");
  const page = { cards: [], next: null };
  vi.mocked(readStoredPropertyCardPage).mockResolvedValueOnce(page);
  await expect(call(getPropertyCards, input)).resolves.toBe(page);
  expect(readStoredPropertyCardPage).toHaveBeenCalledWith(160, "Main", 24, true);
  expect(getSupabaseAdmin).not.toHaveBeenCalled();
  authorize("admin");
  vi.mocked(readStoredPropertyCardPage).mockResolvedValueOnce(null);
  await expect(call(getPropertyCards, input)).rejects.toThrow("catalog is unavailable");
});
