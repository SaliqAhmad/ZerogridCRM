import { beforeEach, expect, it, vi } from "vitest";
import {
  generateHouseholdEstimate,
  getEstimateMapStatus,
  getEstimateHistory,
  listEvaluatedHouseholds,
} from "./household-estimates.functions";
import { requireEstimateAccess, prepareEstimate } from "./household-estimates.server";
import { crmReadClientForMember } from "./record-access.server";
import { requireParcelAccess } from "./parcels.server";
import { getSupabaseAdmin } from "@/integrations/supabase/client.server";

vi.mock("@/lib/prelead-estimates", () => ({ requirePreLeadEstimateGeneration: vi.fn() }));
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
  crmReadClientForMember: vi.fn(async () =>
    (await import("@/integrations/supabase/client.server")).getSupabaseAdmin(),
  ),
  crmReadClient: async () =>
    (await import("@/integrations/supabase/client.server")).getSupabaseAdmin(),
  requireEstimateRecord: vi.fn(),
  requireLeadRecord: vi.fn(),
  requireParcelAssignment: vi.fn(),
}));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
vi.mock("@/integrations/supabase/client.server", () => ({ getSupabaseAdmin: vi.fn() }));
vi.mock("./financial-access.server", () => ({ canViewFinances: vi.fn(async () => true) }));
vi.mock("./parcels.server", () => ({ requireParcelAccess: vi.fn() }));
vi.mock("./activity-actors.server", () => ({
  loadActivityProfiles: vi.fn(
    async () => new Map([["actor", { name: "Saved author", avatarPath: null }]]),
  ),
  activityActorProfile: (
    actors: Map<string, { name: string; avatarPath: string | null }>,
    id: string | null,
  ) => actors.get(id ?? "") ?? { name: "Former member", avatarPath: null },
}));
vi.mock("./household-estimates.server", async (original) => ({
  ...(await original<typeof import("./household-estimates.server")>()),
  requireEstimateAccess: vi.fn(),
  prepareEstimate: vi.fn(),
}));
const orgId = "11111111-1111-4111-8111-111111111111";
const householdId = "22222222-2222-4222-8222-222222222222";
const inputs = {
  householdType: "unit",
  unit: "A",
  householdSize: 2,
  currentAnnualCost: 3000,
  proposedAnnualCost: 2000,
  currentCostSource: "Annual bills",
  proposedCostSource: "Installer model",
  incentiveMode: "none",
  incentiveAmount: 0,
  incentiveEvidence: "",
  scope: "Heating replacement",
  items: [{ kind: "equipment", refId: "model", qty: 1, laborHours: 5 }],
};
const input = {
  orgId,
  objectId: 1,
  expectedKey: "parcel",
  requestId: "33333333-3333-4333-8333-333333333333",
  expectedVersion: 2,
  inputs,
};
type Handler = (args: { data: unknown; context: unknown }) => Promise<unknown>;
const call = (fn: unknown, data: unknown) =>
  (fn as Handler)({ data, context: { userId: "actor", supabase: {} } });
const rpc = vi.fn();
const from = vi.fn();
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getSupabaseAdmin).mockReturnValue({ rpc, from } as unknown as ReturnType<
    typeof getSupabaseAdmin
  >);
  vi.mocked(prepareEstimate).mockResolvedValue({
    unit: "unit:A",
    property: { properties: { footprint: "footprint" } },
    payload: { method: "server-result" },
  } as unknown as Awaited<ReturnType<typeof prepareEstimate>>);
  rpc.mockResolvedValue({ data: { household_id: householdId, version: 3 }, error: null });
});
it("denies unauthorized generation before source lookup or writes", async () => {
  vi.mocked(requireEstimateAccess).mockRejectedValue(new Error("denied"));
  await expect(call(generateHouseholdEstimate, input)).rejects.toThrow("denied");
  expect(prepareEstimate).not.toHaveBeenCalled();
  expect(rpc).not.toHaveBeenCalled();
});
it("writes only server-calculated data with actor, unit, optimistic version and stable retry identifier", async () => {
  expect(
    await call(generateHouseholdEstimate, { ...input, results: { installedPrice: 1 } }),
  ).toEqual({ householdId, version: 3 });
  const args = rpc.mock.calls[0]![1];
  expect(args).toMatchObject({
    p_org_id: orgId,
    p_unit_key: "unit:A",
    p_payload: { method: "server-result" },
    p_actor: "actor",
    p_expected_version: 2,
    p_request_id: input.requestId,
  });
  await call(generateHouseholdEstimate, input);
  expect(rpc.mock.calls[1]![1].p_request_id).toBe(args.p_request_id);
});
it("does not write when validation/calculation fails", async () => {
  vi.mocked(prepareEstimate).mockRejectedValue(new Error("source changed"));
  await expect(call(generateHouseholdEstimate, input)).rejects.toThrow("source changed");
  expect(rpc).not.toHaveBeenCalled();
});
it("saves a dedicated-page estimate and its intake link through one transaction", async () => {
  const intakeId = "44444444-4444-4444-8444-444444444444";
  await expect(call(generateHouseholdEstimate, { ...input, intakeId })).resolves.toEqual({
    householdId,
    version: 3,
  });
  expect(rpc).toHaveBeenCalledExactlyOnceWith(
    "finish_property_evaluation",
    expect.objectContaining({ p_intake_id: intakeId, p_org_id: orgId, p_unit_key: "unit:A" }),
  );
});
it("reports stale versions and missing migration without claiming a save", async () => {
  rpc.mockResolvedValueOnce({
    data: null,
    error: { message: "Estimate changed. Refresh history" },
  });
  await expect(call(generateHouseholdEstimate, input)).rejects.toThrow("Another estimate");
  rpc.mockResolvedValueOnce({ data: null, error: { code: "PGRST202" } });
  await expect(call(generateHouseholdEstimate, input)).rejects.toThrow("migration 0010");
});
it("rejects denied map reads before resolving a CRM client", async () => {
  vi.mocked(requireParcelAccess).mockRejectedValueOnce(new Error("denied"));
  await expect(call(getEstimateMapStatus, { orgId, footprints: ["footprint"] })).rejects.toThrow(
    "denied",
  );
  expect(crmReadClientForMember).not.toHaveBeenCalled();
  expect(rpc).not.toHaveBeenCalled();
});
it("preserves unavailable map tracking until the migration is applied", async () => {
  const access = { orgId, userId: "actor", role: "sales" };
  vi.mocked(requireParcelAccess).mockResolvedValueOnce({ access } as Awaited<
    ReturnType<typeof requireParcelAccess>
  >);
  rpc.mockResolvedValue({ data: null, error: { code: "42P01" } });
  expect(await call(getEstimateMapStatus, { orgId, footprints: ["footprint"] })).toEqual({
    statuses: [],
    unavailable: true,
  });
  expect(crmReadClientForMember).toHaveBeenCalledExactlyOnceWith({}, access);
  expect(rpc).toHaveBeenCalledWith("crm_estimate_map_status", {
    p_org: orgId,
    p_footprints: ["footprint"],
  });
});
it("scopes tracking and history reads to the authorized organization", async () => {
  const q = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    gt: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    range: vi.fn().mockResolvedValue({ data: [], count: 0, error: null }),
    maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
  };
  from.mockReturnValue(q);
  expect(await call(listEvaluatedHouseholds, { orgId, parcelKey: "parcel" })).toMatchObject({
    households: [],
    unavailable: false,
  });
  expect(q.eq).toHaveBeenCalledWith("org_id", orgId);
  expect(q.eq).toHaveBeenCalledWith("parcel_key", "parcel");
  await expect(call(getEstimateHistory, { orgId, householdId })).rejects.toThrow(
    "unavailable in this workspace",
  );
});
it("denies unauthenticated tracking permission before database reads", async () => {
  vi.mocked(requireParcelAccess).mockRejectedValue(new Error("membership denied"));
  await expect(call(listEvaluatedHouseholds, { orgId })).rejects.toThrow("membership denied");
  expect(from).not.toHaveBeenCalled();
});
it("loads preserved versions and separately labels the latest version with its author", async () => {
  const latest = {
    id: "new",
    household_id: householdId,
    version: 2,
    created_at: "2026-11-10T10:00:00Z",
    created_by: "actor",
    payload: { results: { annualSavings: 1000 } },
  };
  const old = { ...latest, id: "old", version: 1, payload: { results: { annualSavings: 1200 } } };
  const q = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    maybeSingle: vi
      .fn()
      .mockResolvedValue({ data: { id: householdId, latest_version: 2 }, error: null }),
    range: vi.fn().mockResolvedValue({ data: [latest, old], count: 2, error: null }),
    single: vi.fn().mockResolvedValue({ data: latest, error: null }),
  };
  from.mockReturnValue(q);
  const result = (await call(getEstimateHistory, { orgId, householdId })) as {
    latest: { version: number; author: string };
    versions: { payload: { results: { annualSavings: number } } }[];
  };
  expect(result.latest).toMatchObject({ version: 2, author: "Saved author" });
  expect(result.versions.map((v) => v.payload.results.annualSavings)).toEqual([1000, 1200]);
  expect(q.eq).toHaveBeenCalledWith("org_id", orgId);
  expect(q.eq).toHaveBeenCalledWith("household_id", householdId);
});
it("keeps property exploration usable when estimate tables are not installed", async () => {
  const q = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    gt: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    range: vi.fn().mockResolvedValue({ data: null, count: null, error: { code: "PGRST205" } }),
  };
  from.mockReturnValue(q);
  expect(await call(listEvaluatedHouseholds, { orgId })).toEqual({
    households: [],
    total: 0,
    unavailable: true,
  });
});
