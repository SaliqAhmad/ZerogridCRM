import { requirePreLeadEstimateGeneration } from "@/lib/prelead-estimates";
import { beforeEach, expect, it, vi } from "vitest";
import {
  generateAutomaticEvaluation,
  selectEstimateOption,
} from "./automatic-evaluation.functions";
import { requireEstimateAccess } from "./household-estimates.server";
import { fetchParcels } from "./parcels.server";
import { fetchAssessorRecord } from "./assessor.server";
import { getSupabaseAdmin } from "@/integrations/supabase/client.server";
import { getOrgProposalCatalog, getOrgProposalSettings } from "./proposals.server";
import { buildAutomaticEvaluation } from "./automatic-evaluation";

vi.mock("@/lib/prelead-estimates", () => ({ requirePreLeadEstimateGeneration: vi.fn() }));
vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    let validate = (v: unknown): unknown => v;
    const chain = {
      middleware: () => chain,
      validator: (fn: typeof validate) => {
        validate = fn;
        return chain;
      },
      handler: (fn: (args: unknown) => unknown) => (args: { data: unknown; context: unknown }) =>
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
vi.mock("./household-estimates.server", () => ({
  requireEstimateAccess: vi.fn(),
  estimateSchemaUnavailable: (e: { code?: string } | null) => e?.code === "42P01",
}));
vi.mock("./household-estimates.functions", () => ({ loadSavedEvaluationHistory: vi.fn() }));
vi.mock("./parcels.server", () => ({ fetchParcels: vi.fn() }));
vi.mock("./assessor.server", () => ({ fetchAssessorRecord: vi.fn() }));
vi.mock("./proposals.server", () => ({
  getOrgProposalCatalog: vi.fn(),
  getOrgProposalSettings: vi.fn(),
}));
vi.mock("./automatic-evaluation", async (original) => ({
  ...(await original<typeof import("./automatic-evaluation")>()),
  buildAutomaticEvaluation: vi.fn(),
}));

const orgId = "11111111-1111-4111-8111-111111111111";
const householdId = "22222222-2222-4222-8222-222222222222";
const requestId = "33333333-3333-4333-8333-333333333333";
const intakeId = "44444444-4444-4444-8444-444444444444";
const input = {
  orgId,
  objectId: 1,
  expectedKey: "parcel",
  expectedVersion: 0,
  requestId,
  recalculate: false,
};
const property = {
  properties: {
    objectId: 1,
    key: "parcel",
    zip: "01801",
    town: "Woburn",
    useCode: "101",
    useDescription: "Single Family",
    units: 1,
    address: "1 EXAMPLE ST",
    category: "residential",
    footprint: "footprint",
  },
};
type Row = {
  id: string;
  parcel_key: string;
  unit_key: string;
  latest_version: number;
  archived_at?: string;
  unit_label?: string;
};
let target: Row | null;
let replay: { household_id: string } | null;
let sourceError: { code: string } | null;
let savedPayload: Record<string, unknown>;
let assignedUnit: string | undefined;
const queries: { table: string; filters: [string, unknown][] }[] = [];
const rpc = vi.fn();
const from = vi.fn((table: string) => {
  const q = { table, filters: [] as [string, unknown][] };
  queries.push(q);
  const chain = {
    select: () => chain,
    eq: (key: string, value: unknown) => {
      q.filters.push([key, value]);
      return chain;
    },
    order: () => chain,
    limit: () => chain,
    gt: () => chain,
    maybeSingle: async () => ({
      data:
        table === "leads"
          ? { property_key: "parcel", property_unit: assignedUnit }
          : table === "estimate_households"
            ? target
            : table === "property_evaluation_intakes"
              ? {
                  parcel_key: "parcel",
                  household_id: target?.id ?? null,
                  ...(assignedUnit ? { lead_id: "lead" } : {}),
                }
              : replay,
      error: sourceError,
    }),
    single: async () => ({
      data:
        table === "estimate_households"
          ? target
          : { request_id: requestId, version: 2, payload: savedPayload },
      error: null,
    }),
  };
  return chain;
});
const call = (patch: Record<string, unknown> = {}) =>
  (generateAutomaticEvaluation as unknown as (args: unknown) => Promise<unknown>)({
    data: { ...input, ...patch },
    context: { userId: "actor", supabase: { from } },
  });
beforeEach(() => {
  vi.clearAllMocks();
  target = null;
  assignedUnit = undefined;
  replay = null;
  sourceError = null;
  savedPayload = { method: "saved" };
  queries.length = 0;
  vi.mocked(getSupabaseAdmin).mockReturnValue({ from, rpc } as unknown as ReturnType<
    typeof getSupabaseAdmin
  >);
  vi.mocked(fetchParcels).mockResolvedValue({
    collection: { features: [property] },
    retrievedAt: "today",
  } as unknown as Awaited<ReturnType<typeof fetchParcels>>);
  vi.mocked(fetchAssessorRecord).mockResolvedValue({ status: "unavailable" });
  vi.mocked(getOrgProposalCatalog).mockResolvedValue({
    equipment: [],
    addons: [],
    costOverrides: {},
  });
  vi.mocked(getOrgProposalSettings).mockResolvedValue(
    {} as Awaited<ReturnType<typeof getOrgProposalSettings>>,
  );
  vi.mocked(buildAutomaticEvaluation).mockReturnValue({
    assumptions: [],
    method: "automatic-heating-screen-v1",
    pricing: {},
    options: [],
    reference: { version: "test" },
    rates: {},
  } as unknown as ReturnType<typeof buildAutomaticEvaluation>);
  rpc.mockResolvedValue({ data: { household_id: householdId, version: 1 }, error: null });
});
it("stops estimate generation before any lookups or writes while it is paused", async () => {
  const actual =
    await vi.importActual<typeof import("@/lib/prelead-estimates")>("@/lib/prelead-estimates");
  vi.mocked(requirePreLeadEstimateGeneration).mockImplementationOnce(
    actual.requirePreLeadEstimateGeneration,
  );
  await expect(call()).rejects.toThrow(actual.preLeadEstimatePausedMessage);
  expect(buildAutomaticEvaluation).not.toHaveBeenCalled();
  expect(rpc).not.toHaveBeenCalled();
});

it("saves only server-stored option prices as a revision of the same household", async () => {
  target = { id: householdId, parcel_key: "parcel", unit_key: "single", latest_version: 2 };
  savedPayload = {
    method: "automatic-heating-screen-v1",
    inputs: { scope: "Old" },
    options: [{ id: "retain", name: "Retain heating", installedCost: { low: 100, high: 200 } }],
  };
  const args = {
    data: {
      orgId,
      householdId,
      optionId: "retain",
      expectedVersion: 2,
      requestId,
      payload: { installedCost: 1 },
    },
    context: { userId: "actor", supabase: {} },
  };
  const select = selectEstimateOption as unknown as (args: unknown) => Promise<unknown>;
  await select(args);
  expect(rpc).toHaveBeenCalledWith(
    "save_automatic_property_evaluation",
    expect.objectContaining({
      p_expected_version: 2,
      p_request_id: requestId,
      p_payload: expect.objectContaining({
        selectedOptionId: "retain",
        options: savedPayload["options"],
      }),
    }),
  );
  await expect(select({ ...args, data: { ...args.data, optionId: "invented" } })).rejects.toThrow(
    "unavailable",
  );
  target.archived_at = "today";
  await expect(select(args)).rejects.toThrow("Restore");
});
it("stores reviewer corrections with their source and retains the original property snapshot", async () => {
  const overrides = {
    area: 1800,
    fuel: "Gas",
    type: "Forced Air",
    source: "Confirmed during site visit",
  };
  await call({ overrides });
  const payload = rpc.mock.calls[0]![1].p_payload;
  expect(payload.corrections).toEqual(overrides);
  expect(payload.property).toEqual(property);
  expect(payload.assessor).toEqual({ status: "unavailable" });
  expect(payload.area).toEqual({
    value: 1800,
    source: "Reviewer correction / Confirmed during site visit",
  });
  expect(buildAutomaticEvaluation).toHaveBeenCalledWith(
    expect.objectContaining({ properties: expect.objectContaining({ residentialArea: 1800 }) }),
    expect.objectContaining({ status: "found" }),
    expect.anything(),
    expect.anything(),
    expect.anything(),
    "today",
    expect.anything(),
  );
});
it("saves household-size screening as a version using source ZIP, never a client eligibility claim", async () => {
  target = { id: householdId, parcel_key: "parcel", unit_key: "single", latest_version: 2 };
  savedPayload = {
    method: "automatic-heating-screen-v1",
    property,
    options: [],
    inputs: { scope: "Saved scope" },
  };
  const select = selectEstimateOption as unknown as (args: unknown) => Promise<unknown>;
  const args = {
    data: {
      orgId,
      householdId,
      expectedVersion: 2,
      requestId,
      householdSize: 2,
      qualification: "eligible",
      zip: "fake",
    },
    context: { userId: "actor", supabase: {} },
  };
  await select(args);
  expect(rpc.mock.calls[0]![1]).toMatchObject({
    p_expected_version: 2,
    p_unit_key: "single",
    p_payload: {
      inputs: { scope: "Saved scope" },
      incomeScreening: {
        householdSize: 2,
        qualification: "unconfirmed",
        reference: { zip: "01801", verification: "unverified", status: "matched" },
      },
    },
  });
  expect(fetchParcels).not.toHaveBeenCalled();
  expect(fetchAssessorRecord).not.toHaveBeenCalled();
  rpc.mockClear();
  await select({ ...args, data: { ...args.data, householdSize: null } });
  expect(rpc.mock.calls[0]![1].p_payload.incomeScreening.householdSize).toBeNull();
  await expect(async () =>
    select({ ...args, data: { ...args.data, householdSize: 0 } }),
  ).rejects.toThrow();
});
it("preserves prior corrections and package choice when a different property field is corrected", async () => {
  target = { id: householdId, parcel_key: "parcel", unit_key: "single", latest_version: 2 };
  savedPayload = {
    method: "automatic-heating-screen-v1",
    selectedOptionId: "retained",
    incomeScreening: { householdSize: 2 },
    corrections: { area: 1800, source: "Earlier site visit" },
  };
  vi.mocked(buildAutomaticEvaluation).mockReturnValueOnce({
    method: "automatic-heating-screen-v1",
    inputs: { scope: "Default" },
    assumptions: [],
    options: [{ id: "retained", name: "Chosen retained system" }],
    pricing: {},
    reference: { version: "test" },
    rates: {},
  } as unknown as ReturnType<typeof buildAutomaticEvaluation>);
  await call({
    householdId,
    recalculate: true,
    expectedVersion: 2,
    overrides: { fuel: "Oil", source: "Household confirmed fuel" },
  });
  expect(rpc.mock.calls[0]![1].p_payload).toMatchObject({
    selectedOptionId: "retained",
    inputs: { scope: "Chosen retained system" },
    corrections: { area: 1800, fuel: "Oil" },
    incomeScreening: { householdSize: 2, qualification: "unconfirmed" },
  });
});
it("authorizes automatic evaluation before any source read or database write", async () => {
  vi.mocked(requireEstimateAccess).mockRejectedValueOnce(new Error("denied"));
  await expect(call()).rejects.toThrow("denied");
  expect(fetchParcels).not.toHaveBeenCalled();
  expect(rpc).not.toHaveBeenCalled();
});
it("saves server-calculated results, exact identity and actor through the existing atomic append", async () => {
  await expect(call({ payload: { installedCost: 1 } })).resolves.toEqual({
    householdId,
    version: 1,
    reused: false,
  });
  expect(rpc).toHaveBeenCalledExactlyOnceWith(
    "save_automatic_property_evaluation",
    expect.objectContaining({
      p_org_id: orgId,
      p_unit_key: "single",
      p_expected_version: 0,
      p_actor: "actor",
      p_request_id: requestId,
      p_payload: expect.objectContaining({
        method: "automatic-heating-screen-v1",
        pricingVersion: expect.stringMatching(/^[a-f0-9]{64}$/),
      }),
    }),
  );
  expect(
    queries.every((q) => q.filters.some(([key, value]) => key === "org_id" && value === orgId)),
  ).toBe(true);
});
it("links an inquiry and appends its automatic result in the same transaction", async () => {
  await call({ intakeId });
  expect(rpc).toHaveBeenCalledWith(
    "save_automatic_property_evaluation",
    expect.objectContaining({ p_intake_id: intakeId, p_request_id: requestId }),
  );
});
it("reopens existing results without recalculating or adding a duplicate version", async () => {
  target = { id: householdId, parcel_key: "parcel", unit_key: "single", latest_version: 2 };
  await expect(call()).resolves.toEqual({ householdId, version: 2, reused: true });
  expect(buildAutomaticEvaluation).not.toHaveBeenCalled();
  expect(rpc).not.toHaveBeenCalled();
});
it("recognizes a successful retry before rejecting the request's older version", async () => {
  target = { id: householdId, parcel_key: "parcel", unit_key: "single", latest_version: 3 };
  replay = { household_id: householdId };
  await expect(call({ recalculate: true, expectedVersion: 1 })).resolves.toEqual({
    householdId,
    version: 2,
    reused: true,
  });
  expect(
    queries.some((q) =>
      q.filters.some(([key, value]) => key === "request_id" && value === requestId),
    ),
  ).toBe(true);
  expect(rpc).not.toHaveBeenCalled();
});
it("preserves a previously confirmed unit when recalculating an existing household", async () => {
  target = {
    id: householdId,
    parcel_key: "parcel",
    unit_key: "unit:A",
    unit_label: "A",
    latest_version: 2,
  };
  await call({ householdId, recalculate: true, expectedVersion: 2 });
  expect(rpc).toHaveBeenCalledWith(
    "save_automatic_property_evaluation",
    expect.objectContaining({ p_unit_key: "unit:A", p_unit_label: "A", p_expected_version: 2 }),
  );
});
it("rejects stale recalculation, archived households and changed parcel identity", async () => {
  target = { id: householdId, parcel_key: "parcel", unit_key: "single", latest_version: 3 };
  await expect(call({ recalculate: true, expectedVersion: 2 })).rejects.toThrow("Another estimate");
  target.archived_at = "today";
  await expect(call()).rejects.toThrow("Restore");
  await expect(call({ expectedKey: "another" })).rejects.toThrow("assessment changed");
  expect(rpc).not.toHaveBeenCalled();
});
it("reports missing schema and unconfirmed saves without claiming success", async () => {
  sourceError = { code: "42P01" };
  await expect(call()).rejects.toThrow("migrations");
  sourceError = null;
  rpc.mockResolvedValueOnce({ data: null, error: { message: "network failure" } });
  await expect(call()).rejects.toThrow("not confirmed");
});

it("uses the assigned unit for inquiry estimation instead of defaulting to the whole building", async () => {
  assignedUnit = "unit:2";
  await call({ intakeId });
  expect(rpc).toHaveBeenCalledWith(
    "save_automatic_property_evaluation",
    expect.objectContaining({ p_unit_key: "unit:2", p_unit_label: "2" }),
  );
});
