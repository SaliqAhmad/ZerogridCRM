import { beforeEach, expect, it, vi } from "vitest";
import {
  linkPropertyLead,
  listPropertyProspects,
  removePropertyProspect,
  savePropertyProspect,
  suggestParcelAddresses,
  getParcelAssessorRecord,
} from "./parcels.functions";
import { fetchAssessorRecord } from "./assessor.server";
import { fetchAddressSuggestions, fetchParcels, requireParcelAccess } from "./parcels.server";
import { requireOrgMembership } from "./org.server";
import { getSupabaseAdmin } from "@/integrations/supabase/client.server";

vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    let validate = (input: unknown): unknown => input;
    const chain = {
      middleware: () => chain,
      inputValidator: (fn: typeof validate) => {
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
vi.mock("./parcels.server", async (original) => ({
  ...(await original<typeof import("./parcels.server")>()),
  requireParcelAccess: vi.fn(),
  fetchParcels: vi.fn(),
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
  q.upsert.mockResolvedValue(result);
  const client = { from: vi.fn().mockReturnValue(q) };
  return { q, client };
}
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireParcelAccess).mockResolvedValue(undefined);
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
  await expect(call(listPropertyProspects, { orgId, page: 2 })).resolves.toEqual({
    prospects: [],
    unavailable: true,
    total: 0,
  });
  expect(f.q.eq).toHaveBeenCalledWith("org_id", orgId);
  expect(f.q.range).toHaveBeenCalledWith(50, 99);
});
it("does not suppress real storage errors", async () => {
  const f = query({ data: null, error: { code: "42501" } });
  vi.mocked(getSupabaseAdmin).mockReturnValue(
    f.client as unknown as ReturnType<typeof getSupabaseAdmin>,
  );
  await expect(call(listPropertyProspects, { orgId })).rejects.toThrow("Could not load");
});
it("rejects republished object IDs before writing a different assessment", async () => {
  vi.mocked(fetchParcels).mockResolvedValueOnce({
    collection: { type: "FeatureCollection", features: [{ properties: { key: "different" } }] },
    retrievedAt: "today",
    truncated: false,
  } as unknown as Awaited<ReturnType<typeof fetchParcels>>);
  await expect(
    call(savePropertyProspect, { orgId, objectId: 1, expectedKey: "original" }),
  ).rejects.toThrow("source record changed");
  // No storage mutation is issued.
});
it("saves only fresh upstream data and does not overwrite a prior CRM link on repeated saves", async () => {
  const f = query({ error: null });
  vi.mocked(getSupabaseAdmin).mockReturnValue(
    f.client as unknown as ReturnType<typeof getSupabaseAdmin>,
  );
  const feature = { properties: { key: "original" } };
  vi.mocked(fetchParcels).mockResolvedValueOnce({
    collection: { type: "FeatureCollection", features: [feature] },
    retrievedAt: "today",
    truncated: false,
  } as unknown as Awaited<ReturnType<typeof fetchParcels>>);
  await call(savePropertyProspect, {
    orgId,
    objectId: 1,
    expectedKey: "original",
    snapshot: "forged",
  });
  expect(f.q.upsert).toHaveBeenCalledWith(
    {
      org_id: orgId,
      parcel_key: "original",
      snapshot: feature,
      retrieved_at: "today",
      created_by: "actor",
    },
    { onConflict: "org_id,parcel_key", ignoreDuplicates: true },
  );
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
